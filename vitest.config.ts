import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["skills/*/scripts/*.test.ts"],
    allowOnly: false,
    expect: { requireAssertions: true },
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    sequence: {
      shuffle: {
        files: true,
        tests: true,
      },
    },
  },
});
