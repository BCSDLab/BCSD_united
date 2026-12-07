import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyFailure, FAILURE_CODES, failureMarker, storedFailureCode } from '../src/failure.ts';

// 실행기(`describeFailure`)와 검증기가 실제로 보내는 문장 형식.
const CASES = [
  ["Error: Typecheck failed; see this job's log (no PR published)", 'check-typecheck'],
  ["Error: Web ESLint/Stylelint failed; see this job's log (no PR published)", 'check-lint'],
  ["Error: Lint failed; see this job's log (no PR published)", 'check-lint'],
  ["Error: Production build failed; see this job's log (no PR published)", 'check-build'],
  ["Error: Runtime route smoke failed; see this job's log (no PR published)", 'check-smoke'],
  ['Error: Observed web route proof is unavailable: SSR /store', 'check-smoke'],
  ["Error: Native fixture tests failed; see this job's log (no PR published)", 'check-tests'],
  // 실행기가 검증기의 실패 검사 이름으로 만든 사유.
  ['Typecheck failed', 'check-typecheck'],
  ['Web ESLint/Stylelint failed', 'check-lint'],
  ['B-BOT production build failed', 'check-build'],
  ['B-BOT deploy dry run failed', 'check-build'],
  ['Runtime API smoke failed', 'check-smoke'],
  ['Runtime B-BOT crawler smoke failed', 'check-smoke'],
  ['Regression tests failed', 'check-tests'],
  ['Frozen dependency acquisition failed', 'unclassified'],
  ["Error: EPERM: operation not permitted, chmod '/work/snapshot'", 'sandbox-permission'],
  ["Error: EROFS: read-only file system, open 'tsconfig.tsbuildinfo'", 'sandbox-permission'],
  ['Error: Lease heartbeat could not be confirmed <- UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error', 'lease'],
  ['Error: Model stayed rate limited after 3 retries', 'model-rate-limit'],
  ['Error: Model rate limited for 40s beyond the remaining generation window', 'model-rate-limit'],
  ['Error: Model exceeded 40 turns without a final answer', 'model-budget'],
  ['Error: Model phase call or deadline limit exceeded (20 calls, 15 min)', 'model-budget'],
  ['Error: Model ended without a final answer', 'model-response'],
  ['Error: Model edited a different application', 'patch-scope'],
  ['Error: Linux host has under 4 GiB available memory (3 GiB verifier cap plus 1 GiB headroom)', 'host-resources'],
  ['Error: Pinned source SHA mismatch', 'pin-mismatch'],
  ['Error: No safe canonical event URL maps to a route; manual reproduction is required', 'evidence'],
  ['Error: A new executable regression test is required; existing tests cannot be weakened', 'regression-missing'],
  ['Worker rejected the pr-reviewed result (409); nothing was published', 'result-rejected'],
  ['Executor restarted before trusted verification proof was retained', 'executor-restart'],
  ['Error: omp gateway not configured', 'model-gateway'],
  ['TypeError: fetch failed <- ECONNRESET: socket hang up', 'transport'],
  ['Error: Dependency directory escaped the trusted snapshot', 'unclassified'],
];

test('executor failure sentences map to one fixed public code', () => {
  for (const [reason, code] of CASES) assert.equal(classifyFailure(reason), code, reason);
  for (const [, code] of CASES) assert.ok(FAILURE_CODES.includes(code));
});

test('only executor failures carry a stored code, and the marker holds no reason text', () => {
  assert.equal(storedFailureCode('failed', 'Error: Typecheck failed; see log'), 'check-typecheck');
  assert.equal(storedFailureCode('wont-fix', 'Error: Typecheck failed; see log'), null);
  assert.equal(storedFailureCode('failed', null), null);
  assert.equal(
    failureMarker(3, 'a'.repeat(40), 'check-lint'),
    `<!-- autofix-failure:v1:3:${'a'.repeat(40)}:check-lint -->`,
  );
});
