import { isWithinWindow } from './isWithinWindow'

test('checks the opening time and the exclusive expiry', () => {
  const openedAt = new Date('2026-12-08T10:00:00Z')
  const window = 60_000

  expect(isWithinWindow(openedAt, new Date(openedAt.getTime() - 1), window)).toBe(false)
  expect(isWithinWindow(openedAt, openedAt, window)).toBe(true)
  expect(isWithinWindow(openedAt, new Date(openedAt.getTime() + window - 1), window)).toBe(true)
  expect(isWithinWindow(openedAt, new Date(openedAt.getTime() + window), window)).toBe(false)
})
