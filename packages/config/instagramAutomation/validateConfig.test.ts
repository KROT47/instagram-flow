import type { AutomationStep } from '@my/api'
import { config } from './config'
import { validateConfig } from './validateConfig'

const [catalog, pricing] = config.flows

test('accepts the sample flows and a reordered public reply', () => {
  expect(() => validateConfig(config.flows)).not.toThrow()
  const [ask, ack, ...remaining] = pricing.steps
  expect(() => validateConfig([{ ...pricing, steps: [ack, ask, ...remaining] }])).not.toThrow()
})

test('defaults configured flows to reusing active runs and accepts a flow override', () => {
  expect(config.flows.every(flow => flow.reuseActiveRun === true)).toBe(true)
  const optedOut = { ...pricing, reuseActiveRun: false }
  expect(() => validateConfig([optedOut])).not.toThrow()
})

test('rejects a non-boolean active run reuse setting', () => {
  const malformed = { ...pricing, reuseActiveRun: 'false' } as unknown as typeof pricing
  expect(() => validateConfig([malformed])).toThrow(/reuseActiveRun/)
})

test('rejects a duplicate flow or step identifier', () => {
  expect(() => validateConfig([catalog, catalog])).toThrow(/duplicate flow/i)
  expect(() => validateConfig([{ ...catalog, steps: [...catalog.steps, ...catalog.steps] }]))
    .toThrow(/duplicate step/i)
})

test.each<[string, AutomationStep[]]>([
  ['must target the next email wait', [{ id: 'ask', kind: 'privateReply', text: 'Email?', replyFor: 'missing' }]],
  ['must target the next email wait', [
    { id: 'ask', kind: 'privateReply', text: 'Email?', replyFor: 'later' },
    { id: 'first', kind: 'waitForEmail', saveAs: 'email', invalidText: 'Email?' },
    { id: 'later', kind: 'waitForEmail', saveAs: 'secondEmail', invalidText: 'Email?' },
  ]],
  ['requires an earlier wait', [{ id: 'link', kind: 'directMessage', text: 'hello' }]],
  ['one private reply', [...pricing.steps, { id: 'again', kind: 'privateReply', text: 'Again' }]],
  ['Invalid URL', [{ id: 'link', kind: 'privateReply', text: 'Link: ftp://example.com' }]],
])('rejects %s', (error, steps) => {
  expect(() => validateConfig([{ ...pricing, steps }])).toThrow(error)
})
