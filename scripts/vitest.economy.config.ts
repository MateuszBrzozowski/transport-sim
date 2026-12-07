import { defineConfig } from 'vitest/config'

/** Konfiguracja dla `npm run economy` (scripts/economy.ts): model ekonomii, nie test. */
export default defineConfig({
  test: { include: ['scripts/economy.ts'], testTimeout: 600_000 },
})
