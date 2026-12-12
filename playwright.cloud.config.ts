import { defineConfig } from '@playwright/test';
import base from './playwright.config';

const url = 'http://localhost:5215';

export default defineConfig({
  ...base,
  testDir: './tests/cloud-e2e',
  testMatch: '**/*.test.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { ...base.use, baseURL: url },
  webServer: {
    command: 'npm run dev -- --port 5215 --strictPort',
    url,
    env: {
      VITE_SUPABASE_URL: 'https://forma-mock.supabase.test',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
    },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
