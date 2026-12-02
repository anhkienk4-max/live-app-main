import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

const stableChromium = '/opt/ms-playwright/chromium-1228/chrome-linux64/chrome'

export default defineConfig({
  testDir: './e2e',
  testMatch: ['rc19-w4-browser-acceptance.spec.ts'],
  workers: 1,
  fullyParallel: false,
  retries: 1,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.RC19_W4_NEXT_BASE_URL ?? 'http://127.0.0.1:3000',
    headless: true,
    launchOptions: {
      ...(existsSync(stableChromium) ? { executablePath: stableChromium } : {}),
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-software-rasterizer',
        '--disable-features=BackForwardCache',
      ],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
})
