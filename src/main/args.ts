/**
 * Split a user-entered argument string into an argv array, shell-style.
 *
 * Handles whitespace separation and single/double quotes so values with
 * spaces survive (e.g. `--system-prompt "be terse"` → two tokens). This is a
 * deliberately small tokenizer — it does NOT do shell expansion, globbing,
 * variable substitution, or backslash escaping. It only needs to turn a flags
 * string typed in Settings into argv for spawn().
 */
export function tokenizeArgs(input: string | undefined | null): string[] {
  if (!input) return []
  const out: string[] = []
  let cur = ''
  let quote: '"' | "'" | null = null
  let started = false // distinguishes "" (an empty token) from no token

  for (const ch of input) {
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      started = true
    } else if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      if (started) {
        out.push(cur)
        cur = ''
        started = false
      }
    } else {
      cur += ch
      started = true
    }
  }
  if (started) out.push(cur)
  return out
}
