import type { IBufferRange, ILink, ILinkProvider, Terminal } from '@xterm/xterm'

/**
 * A regex + what to do when a match is clicked. The regex is matched against the
 * rendered text of a (possibly wrapped) terminal line.
 */
export interface FilePathMatcher {
  regex: RegExp
  activate: (text: string) => void
}

interface CharCell {
  x: number
  y: number
  /** Rendered cell width (2 for CJK/emoji wide glyphs). */
  w: number
}

/**
 * Register a link provider for filesystem paths in terminal output.
 *
 * We can't reuse @xterm/addon-web-links for this: it validates every match with
 * `new URL(...)` and discards anything that isn't a real URL — which silently
 * drops every bare/relative/absolute file path. This provider runs the supplied
 * regexes directly (no URL check) and maps matches back to buffer coordinates,
 * handling wrapped lines and wide (double-width) characters the same way the web
 * links addon does, so underlines line up and clicks land on the right text.
 */
export function registerFilePathLinks(
  term: Terminal,
  matchers: FilePathMatcher[],
): { dispose(): void } {
  const provider: ILinkProvider = {
    provideLinks(bufferLineNumber, callback) {
      const links = computeFileLinks(term, bufferLineNumber - 1, matchers)
      callback(links.length > 0 ? links : undefined)
    },
  }
  return term.registerLinkProvider(provider)
}

export function computeFileLinks(
  term: Terminal,
  y0: number,
  matchers: FilePathMatcher[],
): ILink[] {
  const buffer = term.buffer.active

  // The hovered row may be a wrapped continuation of a logical line that started
  // earlier; walk back to that start so the whole line is matched as a unit.
  let start = y0
  while (start > 0) {
    const prev = buffer.getLine(start)
    if (prev?.isWrapped) start -= 1
    else break
  }

  // Flatten the logical line into a string plus a per-character coordinate map.
  // Width-0 cells (the trailing half of a wide glyph) are skipped; a cell whose
  // text is multiple JS chars (e.g. an emoji surrogate pair) maps every char to
  // the same cell so regex indices resolve correctly.
  let text = ''
  const charToCell: CharCell[] = []
  const maxRows = term.rows + 256
  for (let y = start, rows = 0; rows < maxRows; y += 1, rows += 1) {
    const line = buffer.getLine(y)
    if (!line) break
    if (y !== start && !line.isWrapped) break
    for (let x = 0; x < term.cols; x += 1) {
      const cell = line.getCell(x)
      if (!cell || cell.getWidth() === 0) continue
      const chars = cell.getChars() || ' '
      const w = cell.getWidth()
      for (let i = 0; i < chars.length; i += 1) charToCell.push({ x, y, w })
      text += chars
    }
  }
  if (!text) return []

  type Found = { from: number; to: number; text: string; activate: (t: string) => void }
  const found: Found[] = []
  for (const { regex, activate } of matchers) {
    const re = new RegExp(
      regex.source,
      regex.flags.includes('g') ? regex.flags : `${regex.flags}g`,
    )
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
      if (m[0].length === 0) {
        re.lastIndex += 1
        continue
      }
      found.push({
        from: m.index,
        to: m.index + m[0].length,
        text: m[0],
        activate,
      })
    }
  }
  // Earliest first; on a tie prefer the longer match. Then drop any later match
  // that overlaps one already kept, so the same text isn't linked twice.
  found.sort((a, b) => a.from - b.from || b.to - a.to)

  const links: ILink[] = []
  let consumedTo = -1
  for (const f of found) {
    if (f.from < consumedTo) continue
    const startCell = charToCell[f.from]
    const endCell = charToCell[f.to - 1]
    if (!startCell || !endCell) continue
    const range: IBufferRange = {
      start: { x: startCell.x + 1, y: startCell.y + 1 },
      // The inclusive end must cover both half-cells of a wide final glyph,
      // or the underline stops a cell short and clicks on it miss.
      end: { x: endCell.x + endCell.w, y: endCell.y + 1 },
    }
    const matchText = f.text
    const activate = f.activate
    links.push({ range, text: matchText, activate: () => activate(matchText) })
    consumedTo = f.to
  }
  return links
}
