/*
 * Browser tests (npm run e2e). They run against a build of this repository
 * in .e2e-dist -- never dist/, which the live s5-web-v2 container serves --
 * with every API call answered from e2e/fixtures (see e2e/support/app.js).
 *
 * Locally, point E2E_CHROMIUM at a Chromium already on the machine instead of
 * downloading Playwright's own, e.g.
 *   E2E_CHROMIUM=~/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome npm run e2e
 */
import { defineConfig } from '@playwright/test';

const port = Number(process.env.E2E_PORT || 4310);
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.js',
  timeout: 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: 2,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    browserName: 'chromium',
    baseURL: `http://127.0.0.1:${port}`,
    // The operators' clock: night, switch-on and the theme all follow it.
    timezoneId: 'Asia/Kuala_Lumpur',
    locale: 'en-MY',
    viewport: { width: 1600, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    launchOptions: {
      executablePath: process.env.E2E_CHROMIUM || undefined,
      // Mapbox needs WebGL; CI machines have no GPU, so render in software.
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: `npx vite build --outDir .e2e-dist --emptyOutDir --logLevel warn && npx vite preview --outDir .e2e-dist --port ${port} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${port}/v2/`,
    reuseExistingServer: !isCI,
    timeout: 240_000,
    // A request the tests forget to answer must fail, never reach staging.
    env: { VITE_API_PROXY_TARGET: 'http://127.0.0.1:9' },
  },
});
