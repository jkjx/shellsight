/**
 * Detect absolute (`/…`) and home (`~/…`) POSIX file paths sitting on a word
 * boundary in terminal output, so they can be turned into Finder-reveal links.
 *
 * The match is anchored to the start of a line, a whitespace, or an opening
 * bracket via a look-behind. That boundary is what keeps the `/` inside a URL
 * (the `//` in `https://…`, or any `/segment` of its path) from being mistaken
 * for a file path — those slashes are never preceded by whitespace. Trailing
 * sentence punctuation (`. , : ; ! ?`) is excluded by the final character
 * class so `see /etc/hosts.` links `/etc/hosts`, not `/etc/hosts.`.
 */
export const TERMINAL_FILE_PATH_REGEX =
  /(?<=^|\s|\(|\[)~?\/[^\s'"`<>|(){}[\]]*[^\s'"`<>|(){}[\].,:;!?]/

/**
 * Detect *project-relative* paths like `docs/DEMO_CUE_CARD.md`,
 * `src/main/ipc.ts:42`, or a directory `ariba_deep_dives/2026-06-04/` so they
 * can be resolved against the session's project and revealed. Relative paths
 * are far more ambiguous than absolute ones (prose is full of slashes —
 * `and/or`, `AI / server`), so this is deliberately strict: a match must
 * contain at least one `/` with no surrounding spaces, and must either end in a
 * `.<ext>` of 1–8 chars OR end in a trailing `/` (a directory). That excludes
 * `and/or` (no extension, no trailing slash) while still catching real paths.
 * An optional `./` / `../` prefix and a trailing `:line[:col]` are allowed.
 * Absolute paths (a leading `/`) are owned by TERMINAL_FILE_PATH_REGEX.
 */
export const TERMINAL_RELATIVE_PATH_REGEX =
  /(?<=^|\s|\(|\[)(?:\.\.?\/)*(?:[\w.-]+\/)+(?:[\w.-]+\.[A-Za-z0-9]{1,8}(?::\d+(?::\d+)?)?)?(?=$|[\s).,:;!?\]'"`])/

// Extensions that mark a bare token as a filename worth linking. Curated rather
// than "any word.word" so prose like `Node.js`-style tech names and version
// numbers (`2.0`) mostly don't get falsely underlined. Matched case-insensitively.
const LINKABLE_FILE_EXTENSIONS =
  'md|markdown|mdx|txt|text|rst|log|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|conf|env|xml|html?|css|scss|sass|less|js|cjs|mjs|jsx|ts|tsx|py|rb|go|rs|java|kt|kts|c|h|cc|cpp|hpp|cs|php|swift|sh|bash|zsh|fish|sql|graphql|gql|proto|lock|gradle|pdf|zip|tar|gz|tgz|png|jpe?g|gif|svg|webp|ico|webm|mp4|mov|mp3|wav'

/**
 * Detect a *bare* filename printed with no directory at all (`FINDINGS.md`,
 * `00_SUBMISSION_CHECKLIST.md`). These carry no location, so they're resolved
 * by searching the session's project for a matching file. To keep false matches
 * down, the extension must be one of a curated allow-list. A token sitting on a
 * `/` boundary (i.e. part of a longer path) is excluded via the look-behind, so
 * `docs/FINDINGS.md` is handled by the relative-path regex, not this one.
 */
export const TERMINAL_BARE_FILENAME_REGEX = new RegExp(
  `(?<=^|\\s|\\(|\\[)[\\w][\\w.-]*\\.(?:${LINKABLE_FILE_EXTENSIONS})(?::\\d+(?::\\d+)?)?(?=$|[\\s).,:;!?\\]'"\`])`,
  'i',
)

/**
 * Detect an *ellipsis-abbreviated* path like `…/SUBMISSION/PartC.pdf` (or with
 * three ASCII dots, `.../SUBMISSION/PartC.pdf`). Agents shorten long paths for
 * display by replacing the leading portion with `…`, which hides the real
 * location — so the tail is resolved by searching the project. Must end in a
 * `.<ext>` to stay precise. Strip the leading marker with `stripEllipsisPrefix`
 * before resolving.
 */
export const TERMINAL_ELLIPSIS_PATH_REGEX =
  /(?<=^|\s|\(|\[)(?:…|\.\.\.)(?:\/[\w.-]+)*\/[\w.-]+\.[A-Za-z0-9]{1,8}(?::\d+(?::\d+)?)?(?=$|[\s).,:;!?\]'"`])/

/** Remove a leading `…/` or `.../` abbreviation marker from a path token. */
export function stripEllipsisPrefix(token: string): string {
  return token.replace(/^(?:…|\.\.\.)\//, '')
}

/**
 * Strip an editor-style `:line[:col]` suffix from a path, so a stack-trace
 * reference like `src/main/ipc.ts:943:5` reveals the file rather than failing
 * to resolve the line/column as part of the name.
 */
export function stripLineColumnSuffix(path: string): string {
  return path.replace(/:\d+(?::\d+)?$/, '')
}

/** All absolute file paths found in a block of terminal text (used for tests). */
export function findFilePaths(text: string): string[] {
  const re = new RegExp(TERMINAL_FILE_PATH_REGEX.source, 'g')
  return Array.from(text.matchAll(re), (m) => m[0])
}

/** All project-relative file paths found in a block of text (used for tests). */
export function findRelativeFilePaths(text: string): string[] {
  const re = new RegExp(TERMINAL_RELATIVE_PATH_REGEX.source, 'g')
  return Array.from(text.matchAll(re), (m) => m[0])
}

/** All bare filenames found in a block of text (used for tests). */
export function findBareFilenames(text: string): string[] {
  const re = new RegExp(
    TERMINAL_BARE_FILENAME_REGEX.source,
    `${TERMINAL_BARE_FILENAME_REGEX.flags}g`,
  )
  return Array.from(text.matchAll(re), (m) => m[0])
}

/** All ellipsis-abbreviated paths found in a block of text (used for tests). */
export function findEllipsisPaths(text: string): string[] {
  const re = new RegExp(TERMINAL_ELLIPSIS_PATH_REGEX.source, 'g')
  return Array.from(text.matchAll(re), (m) => m[0])
}

export interface TerminalLinkTarget {
  /** `external` opens in the default browser; `file` reveals in Finder. */
  kind: 'external' | 'file'
  /** A URL for `external`; a filesystem path (or `file://` URL) for `file`. */
  value: string
}

/**
 * Decide how an activated terminal link should be handled. `file://` URLs and
 * bare filesystem paths (`/…`, `~/…`) reveal in Finder; web and `mailto:` URLs
 * open in the default browser.
 */
export function classifyTerminalLink(uri: string): TerminalLinkTarget {
  if (uri.startsWith('file://')) return { kind: 'file', value: uri }
  if (uri.startsWith('/') || uri.startsWith('~'))
    return { kind: 'file', value: stripLineColumnSuffix(uri) }
  return { kind: 'external', value: uri }
}
