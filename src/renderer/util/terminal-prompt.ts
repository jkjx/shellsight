/**
 * Heuristics for spotting when a coding agent is blocked at a prompt waiting on
 * the user — most importantly the permission/approval requests that opencode,
 * Claude Code, and friends show before touching files or running commands.
 *
 * We scan the rendered terminal screen (not the raw pty byte stream) so the
 * signal tracks what's actually visible: when the prompt is answered the TUI
 * repaints and the markers vanish, which flips the state back off. Patterns are
 * deliberately conservative — they key off the action footer of a prompt rather
 * than a stray word — so normal output that merely mentions "permission"
 * doesn't trip a false positive.
 */

type PromptMatcher = (text: string) => boolean

const MATCHERS: PromptMatcher[] = [
  // opencode permission dialog: an "Allow once / Allow always / Reject" action
  // bar (see the "Permission required" prompt). Requiring two of the actions
  // keeps prose that happens to say "reject" from matching.
  (t) => t.includes('allow once') && t.includes('reject'),
  (t) => t.includes('allow always') && t.includes('reject'),
  // Claude Code approval: "Do you want to proceed?" with a numbered Yes/No menu.
  (t) => t.includes('do you want to') && t.includes('1. yes'),
]

/**
 * True when the given terminal screen text looks like an agent is waiting for
 * the user to answer a prompt. `screen` should be the visible rows joined by
 * newlines, lower-casing is handled here.
 */
export function detectAwaitingInput(screen: string): boolean {
  const text = screen.toLowerCase()
  return MATCHERS.some((m) => m(text))
}
