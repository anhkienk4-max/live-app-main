import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

const stableChromium = '/opt/ms-playwright/chromium-1228/chrome-linux64/chrome'
const stableFirefox = '/opt/ms-playwright/firefox-1572/firefox/firefox'
const useFirefox =
  process.env.RC19_W4_BROWSER === 'firefox' ||
  (process.env.RC19_W4_BROWSER !== 'chromium' && existsSync(stableFirefox))

export default defineConfig({
  testDir: './e2e',
  testMatch: ['rc19-w4-browser-acceptance.spec.ts'],
  workers: 1,
  fullyParallel: false,
  retries: 1,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  use: useFirefox
    ? {
        ...devices['Desktop Firefox'],
        baseURL: process.env.RC19_W4_NEXT_BASE_URL ?? 'http://127.0.0.1:3000',
        headless: true,
        launchOptions: existsSync(stableFirefox) ? { executablePath: stableFirefox } : undefined,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
      }
    : {
        ...devices['Desktop Chrome'],
        baseURL: process.env.RC19_W4_NEXT_BASE_URL ?? 'http://127.0.0.1:3000',
        headless: true,
        launchOptions: {
          ...(existsSync(stableChromium) ? { executablePath: stableChromium } : {}),
          args: [
            '--no-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-features=CDPScreenshotNewSurface,BackForwardCache',
          ],
        },
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
      },
})
