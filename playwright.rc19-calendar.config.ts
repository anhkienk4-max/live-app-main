import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: ['rc19-p04-v40-calendar.spec.ts', 'rc19-calendar-density.spec.ts', 'rc19-calendar-filter-apply.spec.ts', 'rc19-calendar-date-sync.spec.ts', 'rc19-w4-uat-hotfix.spec.ts'],
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  use: { baseURL: 'http://127.0.0.1:3109', headless: true, timezoneId: 'UTC', trace: 'retain-on-failure' },
  webServer: {
    command: 'node node_modules/next/dist/bin/next dev --webpack -p 3109',
    url: 'http://127.0.0.1:3109',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      TZ: 'UTC',
      NEXT_PUBLIC_FEATURE_MY_PAYSLIP: 'true',
      NEXT_PUBLIC_USE_MOCK_DATA: 'true',
      NEXT_PUBLIC_ENABLE_MOCK_USER_SWITCHER: 'true',
      NEXT_PUBLIC_SUPABASE_URL: '',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
      SUPABASE_URL: '',
      SUPABASE_SECRET_KEY: '',
      OPERATIONAL_STORAGE_ROUTING_MODE: 'compat',
    },
  },
})
