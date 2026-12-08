export function isWithinWindow(openedAt: Date, now: Date, windowMs: number): boolean {
  const elapsed = now.getTime() - openedAt.getTime()
  return elapsed >= 0 && elapsed < windowMs
}
