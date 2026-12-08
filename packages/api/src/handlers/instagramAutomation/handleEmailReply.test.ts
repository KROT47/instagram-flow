import { handleEmailReply } from './handleEmailReply'

test('extracts a trimmed valid email', () => {
  expect(handleEmailReply('  Alex+pricing@example.com ')).toBe('Alex+pricing@example.com')
})

test.each([null, undefined, '', 'alex', 'Email me at alex@example.com', 'a@example.com b@example.com'])(
  'rejects a missing or invalid address (%s)',
  (input) => expect(handleEmailReply(input)).toBeNull(),
)
