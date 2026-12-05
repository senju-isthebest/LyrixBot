/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.js'],
  testTimeout: 10000,
  verbose: true,
  globalSetup: '<rootDir>/tests/globalSetupTz.js',
  setupFiles: ['<rootDir>/tests/setupTestDb.js'],
};
