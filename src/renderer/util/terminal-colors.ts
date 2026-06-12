export const TERMINAL_FOREGROUND = '#d4d4d4'
export const TERMINAL_BACKGROUND = '#171717'

function oscRgb(hex: string): string {
  const [red, green, blue] = hex
    .slice(1)
    .match(/.{2}/g)!
    .map((component) => `${component}${component}`)
  return `rgb:${red}/${green}/${blue}`
}

export function terminalColorQueryResponse(
  ident: number,
  data: string,
  colors: { foreground?: string; background?: string } = {},
): string | null {
  if (data !== '?') return null
  const foreground = colors.foreground ?? TERMINAL_FOREGROUND
  const background = colors.background ?? TERMINAL_BACKGROUND
  const color =
    ident === 10 ? foreground : ident === 11 ? background : null
  // Only emit a hex-derived response for #rrggbb values; skip anything else
  // (e.g. a malformed theme) rather than crash oscRgb's slice/match.
  return color && /^#[0-9a-fA-F]{6}$/.test(color)
    ? `\x1b]${ident};${oscRgb(color)}\x1b\\`
    : null
}
