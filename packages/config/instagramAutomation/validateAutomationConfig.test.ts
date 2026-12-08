import { config } from './config'
import { validateAutomationConfig } from './validateAutomationConfig'

const [shop] = config.accounts

test('accepts the deployed account and watch rules', () => {
  expect(() => validateAutomationConfig(config)).not.toThrow()
})

test('rejects duplicate accounts even with different token references', () => {
  expect(() => validateAutomationConfig({
    ...config, accounts: [shop, { ...shop, tokenRef: 'SECOND_TOKEN' }],
  })).toThrow(/duplicate account/i)
})

test.each([
  { id: '' },
  { customerId: ' ' },
  { tokenRef: 'not an environment variable' },
])('rejects malformed account configuration', invalid => {
  expect(() => validateAutomationConfig({ ...config, accounts: [{ ...shop, ...invalid }] }))
    .toThrow(/invalid account/i)
})

test('rejects watch rules for an unknown account or flow', () => {
  expect(() => validateAutomationConfig({ ...config, accounts: [] })).toThrow(/unknown account/i)
  expect(() => validateAutomationConfig({ ...config, flows: [] })).toThrow(/unknown flow/i)
})
