/**
 * 실행기가 보낸 실패 사유(마스킹된 자유 문장)를 고정 분류 코드로 바꾼다.
 * 코드는 공개 댓글과 상태 조회에 쓰는 값이므로 사유 원문·경로·식별자를 담지 않는다.
 * 규칙은 위에서부터 처음 맞는 것을 쓴다. 맞는 규칙이 없으면 `unclassified`다.
 */
export const FAILURE_CODES = [
  'result-rejected',
  'executor-restart',
  'lease',
  'host-resources',
  'sandbox-permission',
  'model-rate-limit',
  'model-budget',
  'patch-scope',
  'model-response',
  'pin-mismatch',
  'check-typecheck',
  'check-lint',
  'check-build',
  'check-smoke',
  'check-tests',
  'regression-missing',
  'evidence',
  'model-gateway',
  'transport',
  'unclassified',
] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

const CHECKS: [RegExp, FailureCode][] = [
  [/\bTypecheck\b/, 'check-typecheck'],
  [/\b(?:Lint|Web ESLint\/Stylelint)\b/, 'check-lint'],
  [/\b(?:Production build|B-BOT production build|B-BOT deploy dry run)\b/, 'check-build'],
  [
    /\b(?:Runtime (?:route|API|web|B-BOT|B-BOT crawler) smoke|Runtime [\w/ ]*proof|Observed web route proof|Runtime mobile homepage proof)\b/,
    'check-smoke',
  ],
  [/\b(?:Regression tests|Native fixture tests|Autofix security tests)\b/, 'check-tests'],
];

const RULES: [RegExp, FailureCode][] = [
  [/Worker rejected/, 'result-rejected'],
  [/Executor restarted/, 'executor-restart'],
  [/rate limit/i, 'model-rate-limit'],
  [
    /Model (?:stage exceeded|exceeded|generation window|phase call)|budget exhausted|limit exceeded|turns without/i,
    'model-budget',
  ],
  [/\b(?:lease|heartbeat|deadline)\b/i, 'lease'],
  [/available memory|GiB free/i, 'host-resources'],
  [/\b(?:EPERM|EACCES|EROFS)\b|permission denied|read-only file system/i, 'sandbox-permission'],
  [
    /\bPatch\b|forbidden or duplicate path|Baseline mismatch|allowlisted application|different application|Only regular files|Invalid text patch/,
    'patch-scope',
  ],
  [/gateway|upstream|\b503\b/i, 'model-gateway'],
  [/\bmodel\b/i, 'model-response'],
  [
    /pinned|head tree|SHA mismatch|ancestor|unexpected modifications|image (?:file list|version) mismatch/i,
    'pin-mismatch',
  ],
];

const LATE_RULES: [RegExp, FailureCode][] = [
  [/NO_CHANGES|No source fix|regression/i, 'regression-missing'],
  [/canonical event URL|maps to a route/i, 'evidence'],
  [/UND_ERR|ECONNRESET|ETIMEDOUT|fetch failed|timed? ?out/i, 'transport'],
];

/** 검사 이름이 실패 원인인 문장(`<검사> failed`, `<검사> proof is unavailable`)은 다른 키워드보다 먼저 분류한다. */
export function classifyFailure(reason: string): FailureCode {
  if (/ (?:failed|proof is unavailable)\b/.test(reason)) {
    for (const [pattern, code] of CHECKS) if (pattern.test(reason)) return code;
  }
  for (const [pattern, code] of RULES) if (pattern.test(reason)) return code;
  for (const [pattern, code] of LATE_RULES) if (pattern.test(reason)) return code;
  return 'unclassified';
}

/** PR 실패 댓글의 첫 줄. 피드백 원장(koin-harness `packages/workflow/src/feedback.mjs`)이 이 형식을 읽는다. */
export function failureMarker(pullNumber: number, headSha: string, code: FailureCode): string {
  return `<!-- autofix-failure:v1:${pullNumber}:${headSha}:${code} -->`;
}

/** 저장된 실패 행의 공개 분류. 실행·검증 실패(`failed`)만 분류하고 다른 결과는 `null`이다. */
export function storedFailureCode(outcome: string | null, reason: string | null): FailureCode | null {
  return outcome === 'failed' && reason ? classifyFailure(reason) : null;
}
