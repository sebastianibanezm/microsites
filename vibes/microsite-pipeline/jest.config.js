module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.ts'],
  moduleNameMapper: {
    '^@samsara-microsite/shared$': '<rootDir>/../../packages/shared/src/index.ts',
  },
};
