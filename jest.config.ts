/** @jest-config-loader ts-node */
/** @jest-config-loader-options {"transpileOnly": true} */
import { defineConfig } from 'jest'

const common = {
  testEnvironment: 'node',
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/generated/'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  moduleNameMapper: {
    '^@my/api$': '<rootDir>/packages/api/src/index.ts',
    '^@my/config$': '<rootDir>/packages/config/src/index.ts',
    '^@my/utils$': '<rootDir>/packages/utils/src/index.ts',
  },
}

export default defineConfig({
  projects: [
    {
      ...common,
      displayName: 'unit',
      testMatch: ['<rootDir>/{apps,packages}/**/*.test.ts', '<rootDir>/cli/tests/**/*.test.cjs'],
    },
    {
      ...common,
      displayName: 'db',
      testMatch: ['<rootDir>/tests/{integration,e2e}/**/*.test.ts'],
    },
  ],
})
