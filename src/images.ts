// Keep the base64 reply under Orca's 1 MiB result limit and each upload under 64 KiB.
export const IMAGE_MAX = 512 * 1024
export const IMAGE_CHUNK = 48 * 1024
export const IMAGE_LINE = /^!\[([^\]\r\n]*)\]\(~\/\.todo-kanso\/images\/([a-f0-9]{32}\.webp)\)$/
