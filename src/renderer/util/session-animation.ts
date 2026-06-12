export function didSessionOrderChange(previous: string[], next: string[]): boolean {
  return (
    next.length !== previous.length ||
    next.some((key, index) => key !== previous[index])
  )
}
