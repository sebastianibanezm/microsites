/** @type {import('jest').Config} */
module.exports = {
  projects: [
    {
      displayName: 'server',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/src/server/**/*.test.ts'],
      transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
      moduleNameMapper: {
        '^@samsara-microsite/shared(.*)$': '<rootDir>/../../packages/shared/src$1',
      },
    },
    {
      displayName: 'client',
      testEnvironment: 'jsdom',
      testMatch: ['<rootDir>/src/client/**/*.test.tsx', '<rootDir>/src/client/**/*.test.ts'],
      transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: 'tsconfig.client.json' }] },
      moduleNameMapper: {
        '^import\\.meta\\.env$': '<rootDir>/src/client/__tests__/__mocks__/import-meta-env.ts',
      },
      setupFilesAfterEnv: ['@testing-library/jest-dom'],
    },
  ],
};
