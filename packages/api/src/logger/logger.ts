import pino from 'pino'

export function createLogger() {
  return pino({
    redact: [
      'req.headers.authorization', 'req.headers["x-hub-signature-256"]',
      'token', 'appSecret', 'verifyToken', 'databaseUrl', 'text', 'messageText', 'variables',
    ],
  })
}
