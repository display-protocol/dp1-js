import { fileURLToPath } from 'node:url';
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// The package runs on three kinds of runtime, so the suite runs on all three. Every test file is
// portable unless its name says otherwise: `*.node.test.ts` needs Node itself (a file system, a
// child process, an HTTP server, `node:crypto` to compare against) and runs in the `node`
// project only.
const everyTest = ['tests/**/*.test.ts'];
const nodeOnly = ['tests/**/*.node.test.ts'];

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/**',
        'dist/**',
        'coverage/**',
        'src/validate/generated/**',
        'tests/**',
        '**/*.d.ts',
        '**/*.config.*',
        '**/index.ts',
        '**/types.ts',
      ],
    },
    projects: [
      {
        extends: true,
        test: { name: 'node', include: everyTest },
      },
      {
        // A real browser: no `Buffer`, no `process`, no Node built-ins of any kind.
        extends: true,
        resolve: {
          alias: {
            'node:assert/strict': fileURLToPath(
              new URL('./tests/support/assert.ts', import.meta.url)
            ),
          },
        },
        test: {
          name: 'browser',
          include: everyTest,
          exclude: nodeOnly,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
            screenshotFailures: false,
          },
        },
      },
      {
        // workerd, the Cloudflare Workers runtime. The test runner itself needs `nodejs_compat`;
        // that the package does not is what `npm run smoke:workerd` proves, on a Worker
        // deployed without the flag.
        extends: true,
        plugins: [
          cloudflareTest({
            miniflare: {
              compatibilityDate: '2026-06-24',
              compatibilityFlags: ['nodejs_compat'],
            },
          }),
        ],
        test: { name: 'workers', include: everyTest, exclude: nodeOnly },
      },
    ],
  },
});
