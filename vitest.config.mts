import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Two groups (M4b — flaky tests): the Electron flow (Playwright) waits on a real window, and it
// lost its timing when it shared the CPU with the git-heavy files running in parallel. So the
// unit files run first (in parallel, as before), then the e2e files alone (groupOrder 1).
export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared') } },
  test: {
    environment: 'node',
    testTimeout: 20000,
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['test/**/*.test.ts'], exclude: ['test/e2e*.test.ts'], sequence: { groupOrder: 0 } }
      },
      {
        extends: true,
        test: { name: 'e2e', include: ['test/e2e*.test.ts'], setupFiles: ['test/helpers/failure.ts'], fileParallelism: false, sequence: { groupOrder: 1 } }
      }
    ]
  }
})
