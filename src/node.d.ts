// The few Node built-ins the worker uses; it runs in Node, but the plugin has no @types/node.
declare module 'node:fs/promises' {
  export const constants: { R_OK: number; W_OK: number; X_OK: number }
  export function access(path: string, mode: number): Promise<void>
  export function readFile(path: string | URL, encoding: 'utf8' | 'base64'): Promise<string>
  export function writeFile(path: string, data: string, options?: { encoding: 'base64'; flag: 'wx'; mode: number }): Promise<void>
  export function mkdir(path: string, options: { recursive: true; mode?: number }): Promise<string | undefined>
  export function truncate(path: string, length: number): Promise<void>
  export function utimes(path: string, atime: number, mtime: number): Promise<void>
  export function open(path: string, flags: 'r'): Promise<{ read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesRead: number }>; close(): Promise<void> }>
  export function mkdtemp(prefix: string): Promise<string>
  export function readdir(path: string): Promise<string[]>
  export type Dirent = { name: string; isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean }
  export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>
  export function symlink(target: string, path: string): Promise<void>
  export function rename(from: string, to: string): Promise<void>
  export function rm(path: string, options?: { force?: boolean; recursive?: boolean }): Promise<void>
  export function lstat(path: string): Promise<{ isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean; size: number; mtimeMs: number }>
  export function stat(path: string): Promise<{ isDirectory(): boolean; isFile(): boolean; size: number; mtimeMs: number }>
}

declare module 'node:buffer' {
  export const Buffer: {
    from(value: string, encoding: 'base64'): Uint8Array & { toString(encoding: 'base64'): string }
    from(value: Uint8Array): Uint8Array & { toString(encoding: 'base64'): string }
  }
}

declare module 'node:crypto' {
  export function randomBytes(size: number): { toString(encoding: 'hex'): string }
}

declare module 'node:os' {
  export function homedir(): string
  export function platform(): string
  export function tmpdir(): string
}

declare module 'node:path' {
  export function join(...parts: string[]): string
  export function normalize(path: string): string
}

declare module 'node:process' {
  export const env: Record<string, string | undefined>
  export const platform: string
  export const execPath: string
}

declare module 'node:child_process' {
  export function execFile(
    command: string,
    args: string[],
    options: { encoding: 'utf8'; timeout: number; maxBuffer: number; windowsHide: boolean },
    callback: (error: Error | null, stdout: string, stderr: string) => void
  ): { stdin: { on(event: 'error', handler: (error: Error) => void): void; end(body: string): void } | null }
}
