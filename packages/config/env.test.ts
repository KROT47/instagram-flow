import { readEnvironment } from './env'

const settings = {
  DATABASE_URL: 'postgresql://localhost/test',
  INSTAGRAM_APP_SECRET: 'secret',
  INSTAGRAM_VERIFY_TOKEN: 'verify',
}

test('uses the live Instagram client by default', () => {
  expect(readEnvironment(settings).INSTAGRAM_SEND_MODE).toBe('live')
})

test('allows simulated sends in explicit development mode', () => {
  expect(readEnvironment({ ...settings, INSTAGRAM_SEND_MODE: 'simulated', APP_ENV: 'development' })
    .INSTAGRAM_SEND_MODE).toBe('simulated')
})

test.each([undefined, 'production', 'staging'])('rejects simulated sends when APP_ENV is %s', APP_ENV => {
  expect(() => readEnvironment({ ...settings, INSTAGRAM_SEND_MODE: 'simulated', APP_ENV }))
    .toThrow(/INSTAGRAM_SEND_MODE/)
})
