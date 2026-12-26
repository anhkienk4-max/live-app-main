import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/v40-frontend',
  testMatch: /.*\.spec\.ts/,
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: process.env.V40_REACT_URL || 'http://127.0.0.1:3140',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    headless: true,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
})
