import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: '../..',
  testMatch: ['**/demo/v40/v40-integrated-demo.spec.ts', '**/e2e/swap-form-state.spec.ts'],
  outputDir: '/tmp/v40-playwright',
  timeout: 120000,
  expect: { timeout: 10000 },
  workers: 3,
  fullyParallel: true,
  use: { baseURL: 'http://127.0.0.1:4480', screenshot: 'only-on-failure', timezoneId: 'Asia/Ho_Chi_Minh' },
})
