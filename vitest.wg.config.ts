import { defineConfig } from 'vitest/config';

// Keep the authentication boundary measurable independently of unrelated app coverage.
export default defineConfig({
  test: {
    include: ['src/__tests__/{wg-account,wg-bridge,wg-stores,wg-diagnostics,trusted-renderer}.test.ts'],
    coverage: {
      enabled: true,
      provider: 'v8',
      include: [
        'src/main/services/wg-{account,diagnostics,login,session,wallet}.ts',
        'src/main/ipc/trusted-renderer.ts',
        'src/renderer/stores/wgAccount.ts',
      ],
      reportsDirectory: 'coverage/wg-security',
      reporter: ['text', 'json-summary'],
      thresholds: { 100: true, perFile: true },
    },
  },
});
