import type { Config } from 'jest'

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^p-limit$': '<rootDir>/src/__mocks__/p-limit.js',
  },
  testMatch: ['<rootDir>/src/__tests__/**/*.test.ts'],
}

export default config
