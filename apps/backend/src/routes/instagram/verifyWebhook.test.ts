import { createApp } from '../../app'

test('returns the challenge only for a valid verification request', async () => {
  const app = createApp({ automation: { acceptEvent: jest.fn() }, appSecret: 'secret', verifyToken: 'token' })

  try {
    const request = '/webhooks/instagram?hub.mode=subscribe&hub.challenge=0123&hub.verify_token='
    const valid = await app.inject({ method: 'GET', url: `${request}token` })
    const invalid = await app.inject({ method: 'GET', url: `${request}other` })

    expect(valid.statusCode).toBe(200)
    expect(valid.body).toBe('0123')
    expect(invalid.statusCode).toBe(403)
  } finally {
    await app.close()
  }
})
