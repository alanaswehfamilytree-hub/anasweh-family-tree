import { defineConfig, devices } from '@playwright/test';

const phone = (name, browserName) => [
  { name: `${name} portrait`, use: { ...devices[name], browserName } },
  { name: `${name} landscape`, use: { ...devices[`${name} landscape`], browserName } },
];
const desktop = ['chromium', 'firefox', 'webkit'].flatMap((browserName) => [
  { name: `${browserName} 1366`, use: { browserName, viewport: { width: 1366, height: 768 } } },
  { name: `${browserName} 1920`, use: { browserName, viewport: { width: 1920, height: 1080 } } },
]);

// Another address to test, ending with a slash. Default: the local server.
const site = process.env.SITE_URL || 'http://localhost:4173/';

export default defineConfig({
  testDir: './tests',
  testMatch: /.*\.spec\.mjs/,
  fullyParallel: true,
  workers: 7,
  timeout: 90000,
  reporter: [['line']],
  use: { baseURL: site, trace: 'off', locale: 'ar-JO' },
  webServer: process.env.SITE_URL ? undefined : { command: 'node tests/server.mjs', url: 'http://localhost:4173', reuseExistingServer: true },
  projects: [
    { name: 'iPhone SE small', use: { ...devices['iPhone SE'], browserName: 'webkit' } },
    ...phone('iPhone SE (3rd gen)', 'webkit'),
    ...phone('iPhone 15', 'webkit'),
    ...phone('Pixel 7', 'chromium'),
    ...phone('Galaxy S24', 'chromium'),
    ...desktop,
  ],
});
