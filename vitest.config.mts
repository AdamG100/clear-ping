import { defineConfig } from 'vitest/config'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  test: {
    environment: 'node',
    // One PostgreSQL for the run, and a database on it for each file.
    globalSetup: ['src/lib/db/test-server.ts'],
    setupFiles: ['src/lib/db/test-database.ts'],
    // The first test of a file makes its database.
    testTimeout: 15_000,
    hookTimeout: 30_000,
    include: ['src/**/*.test.{ts,tsx}', 'probe-agent/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
  resolve: {
    // Mirrors tsconfig paths.
    alias: [{ find: /^@\//, replacement: path.resolve(root, 'src') + '/' }],
  },
})
