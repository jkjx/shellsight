/**
 * Parses shell-integration markers out of a pty's output stream.
 *
 * Our zsh integration (see shell-integration.ts) emits:
 *   - `OSC 633;E;<command>`  before each command runs
 *   - `OSC 633;D;<exitcode>` before each new prompt
 *   - `OSC 7;file://host/<cwd>` is emitted by many shells/configs on `cd`
 *
 * where `OSC <code> ; <payload>` is `ESC ] <code> ; <payload> (BEL | ESC \)`.
 *
 * This parser only *observes* the stream — it never rewrites it. xterm.js
 * silently drops OSC codes it doesn't recognise, so the markers are invisible
 * in the rendered terminal and we can forward the original chunk untouched.
 *
 * Markers can be split across data chunks, so `push()` keeps a small tail
 * buffer of any trailing partial escape sequence.
 */

export type ShellMarker =
  | { type: 'command'; value: string }
  | { type: 'exit'; value: number }
  | { type: 'cwd'; value: string }

// One complete OSC sequence: ESC ] <digits> ; <payload> terminated by BEL or
// ST (ESC \). The payload stops at the next ESC/BEL so it can't swallow the
// terminator. The control characters here are exactly the bytes we're matching.
// eslint-disable-next-line no-control-regex
const OSC = /\x1b\](\d+);([^\x07\x1b]*)(?:\x07|\x1b\\)/g

// Cap the carry-over buffer so a malformed, never-terminated sequence can't
// grow without bound.
const MAX_BUFFER = 8192

export class ShellMarkerParser {
  private buf = ''

  push(chunk: string): ShellMarker[] {
    this.buf += chunk
    const markers: ShellMarker[] = []
    OSC.lastIndex = 0
    let lastEnd = 0
    let m: RegExpExecArray | null
    while ((m = OSC.exec(this.buf)) !== null) {
      lastEnd = OSC.lastIndex
      const marker = toMarker(m[1], m[2])
      if (marker) markers.push(marker)
    }

    // Retain only a possible incomplete sequence at the tail; everything up to
    // and including the last complete OSC is consumed, and ordinary terminal
    // output between markers doesn't need buffering.
    const rest = this.buf.slice(lastEnd)
    const lastEsc = rest.lastIndexOf('\x1b')
    this.buf = lastEsc >= 0 ? rest.slice(lastEsc) : ''
    if (this.buf.length > MAX_BUFFER) this.buf = ''

    return markers
  }
}

function toMarker(code: string, payload: string): ShellMarker | null {
  if (code === '633') {
    const sep = payload.indexOf(';')
    const subtype = sep === -1 ? payload : payload.slice(0, sep)
    const value = sep === -1 ? '' : payload.slice(sep + 1)
    if (subtype === 'E') return { type: 'command', value }
    if (subtype === 'D') {
      const exit = Number.parseInt(value, 10)
      if (Number.isFinite(exit)) return { type: 'exit', value: exit }
    }
    return null
  }
  if (code === '7') {
    // payload is typically file://host/abs/path
    const path = decodeCwd(payload)
    if (path) return { type: 'cwd', value: path }
  }
  return null
}

function decodeCwd(payload: string): string | null {
  const match = /^file:\/\/[^/]*(\/.*)$/.exec(payload)
  const raw = match ? match[1] : payload.startsWith('/') ? payload : null
  if (!raw) return null
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}
