import { assert, test } from 'orca/testing'
import { env, execPath } from 'node:process'
import { botCli, parseRoster } from './bots'
import { parseTodos } from './model'

test('CLI transports untrusted text literally and rejects invalid or refused envelopes', async () => {
  const original = env.ORCA_CLI_COMMAND
  env.ORCA_CLI_COMMAND = execPath
  try {
    const text = '$(touch should-not-exist) `echo injected` "quoted"\nnext line'
    const code = "let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',x=>s+=x);process.stdin.on('end',()=>console.log(JSON.stringify({result:{body:s,args:process.argv.slice(1)}})))"
    assert.deepEqual(await botCli(['-e', code, '--', text], text), { body: text, args: [text, '--json'] })
    await assert.rejects(botCli(['-e', "console.log('null')", '--']), /invalid JSON/)
    await assert.rejects(botCli(['-e', "console.log(JSON.stringify({ok:false,error:{message:'Refused'}}))", '--']), /Refused/)
    await assert.rejects(botCli(['-e', "console.log('{}')", '--']), /no result/)
  } finally {
    if (original === undefined) delete env.ORCA_CLI_COMMAND
    else env.ORCA_CLI_COMMAND = original
  }
})

test('roster retains host identity and persisted in-flight delivery prevents a fresh send after reload', () => {
  assert.deepEqual(parseRoster({ bots: [
    { id: 'a', name: 'Builder', paused: false },
    { id: 'a', name: 'Builder', server: { on: 'server-id' } },
    { id: 'paused', name: 'Paused', paused: true },
    { id: 'bad', name: 'Bad', server: {} }
  ] }), [{ id: 'a', name: 'Builder' }, { id: 'a', name: 'Builder', server: 'server-id' }])
  const [todo] = parseTodos([{ id: 'task', title: 'Task', bot: { id: 'a', name: 'Builder', delivery: 'sending' } }])
  assert.equal(todo.bot?.delivery, 'sending')
})

test('a handoff left in flight is refused before any CLI send after restart', async () => {
  const { mountWorker, mockHost } = await import('orca/testing')
  const module = await import('./worker')
  const worker = await mountWorker(module, { host: mockHost({ storage: {
    todos: [
      { id: 'task', title: 'Task', bot: { id: 'bot', name: 'Builder', delivery: 'sending' } },
      { id: 'changed', title: 'Reassigned', bot: { id: 'other', name: 'Reviewer' } }
    ]
  } }) })
  try {
    await assert.rejects(worker.request('todos.sendBot', { id: 'task' }), /already has a handoff/)
    await assert.rejects(worker.request('todos.sendBot', { id: 'changed', bot: '["","bot"]' }), /assignee changed/)
  } finally {
    await worker.deactivate()
  }
})
