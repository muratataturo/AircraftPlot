import { defineConfig } from '@playwright/test'

const baseURL = process.env.APP_URL || 'http://127.0.0.1:4174/'
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL,
    locale: 'ja-JP',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: process.env.CHROME_BIN,
      args: ['--enable-unsafe-swiftshader'],
    },
  },
  webServer: process.env.APP_URL
    ? undefined
    : {
        command: 'npm run preview -- --host 127.0.0.1 --port 4174 --strictPort',
        url: baseURL,
        reuseExistingServer: !process.env.CI,
      },
})
