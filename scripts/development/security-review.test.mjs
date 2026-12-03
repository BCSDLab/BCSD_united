import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareReview } from './security-review.mjs';
import { screenChildEnv } from './web-screen-auth.mjs';

test('a runner change requires both process and evidence review; unknown adapters cannot silently pass', () => {
  const runner = 'scripts/development/runner.mjs';
  const unknown = 'scripts/development/new-adapter.mjs';
  const result = prepareReview([runner, unknown, '.github/workflows/harness-issues.yml', 'apps/web/index.ts']);
  assert.deepEqual(
    result.review.map(({ surface, files }) => [surface, files]),
    [
      ['child-process', [runner]],
      ['evidence', [runner]],
      ['publication', ['.github/workflows/harness-issues.yml']],
    ],
  );
  assert.deepEqual(result.uncovered, [unknown]);
});

test('browser and dev server receive runtime settings, not ambient tokens or injected runtime options', () => {
  const env = screenChildEnv({
    Path: 'tools',
    TEMP: 'temp',
    LANG: 'ko_KR.UTF-8',
    AUTOFIX_OFFLINE_SMOKE: '1',
    GH_TOKEN: 'private',
    MAESTRO_USER_PASSWORD: 'private',
    FUTURE_PROVIDER_SECRET: 'private',
    NODE_OPTIONS: 'injected',
  });
  assert.deepEqual(env, { Path: 'tools', TEMP: 'temp', LANG: 'ko_KR.UTF-8', AUTOFIX_OFFLINE_SMOKE: '1' });
});
