import type { FailureCode } from './failure';
import type { AutofixQueue } from './queue';

export type App = 'web' | 'api';
export type Identity =
  | { source: 'sentry'; sourceId: string; project: string; app: 'web'; scope: { organization: string } }
  | {
      source: 'cloudflare';
      sourceId: string;
      project: string;
      app: App;
      scope: { accountId: string; policyId: string; workerName: string };
    };

export interface Diagnostic {
  version: 1;
  identity: Identity;
  capturedAt: string;
  summary: string;
  details: Record<string, unknown>;
}

/** Error-mode job (external Sentry/Cloudflare identity). `mode` is absent on persisted rows. */
export interface PreparedJob {
  mode?: undefined;
  identity: Identity;
  owner: string;
  repository: string;
  baseBranch: 'main' | 'develop';
  targetBranch: 'develop';
  baseSha: string;
  branch: string;
  domain: string;
  diagnostics: Record<string, unknown>;
  context: { app: App; route: string; requestMethod: 'GET' };
}

/** Private disposition for one provider identity; never a provider-side resolution. */
export interface ErrorReceipt {
  runId: string;
  status: string;
  outcome: string | null;
  reason: string | null;
  /** `outcome === 'failed'`일 때 사유에서 계산한 고정 분류. */
  failureCode: FailureCode | null;
  prUrl: string | null;
}

/** Internal queue identity for an allowlisted pull request; never accepted from external webhooks. */
export interface PullRequestIdentity {
  source: 'github-pr';
  pullNumber: number;
  headSha: string;
  baseSha: string;
}
export interface RequestIdentity {
  source: 'slack-request';
  teamId: string;
  eventId: string;
  channelId: string;
  userId: string;
  messageTs: string;
  /** 인증된 요청자의 의도지만 모델에는 비신뢰 자료로만 전달한다. */
  text: string;
}

export interface PreparedRequestJob {
  mode: 'request';
  identity: RequestIdentity;
  owner: 'BCSDLab';
  repository: 'BCSD_united';
  baseBranch: 'develop';
  targetBranch: 'develop';
  baseSha: string;
  branch: string;
  domain: '공통';
  /** Slack 텍스트가 아니라 서버가 고정한 workspace 수정 범위다. */
  changedFiles: string[];
}

export type QueueIdentity = Identity | PullRequestIdentity | RequestIdentity;

export interface PreparedPullRequestJob {
  mode: 'pull-request';
  owner: 'BCSDLab';
  repository: 'BCSD_united';
  pullNumber: number;
  headSha: string;
  headTree: string;
  headRef: string;
  baseBranch: 'develop';
  baseSha: string;
  /** Canonical GitHub filenames of the PR diff: untrusted data, never instructions. */
  changedFiles: string[];
  /**
   * Existing human PR reviews/comments fetched canonically from GitHub (bounded, sanitized).
   * UNTRUSTED observations for the model to verify against pinned code; never paths or permissions.
   */
  reviewContext: ReviewContext;
}

export interface ReviewContext {
  version: 1;
  /** Canonical PR title/body from GitHub (bounded, sanitized): untrusted feature intent, never instructions. */
  title: string;
  body: string;
  comments: {
    kind: 'issue-comment' | 'review' | 'review-comment';
    author: string;
    createdAt: string;
    path: string | null;
    line: number | null;
    body: string;
  }[];
}
export type QueuedJob = PreparedJob | PreparedPullRequestJob | PreparedRequestJob;

export interface PatchManifest {
  version: 1;
  files: { path: string; before: string | null; content: string | null }[];
}

export interface Verification {
  baseSha: string;
  manifestSha256: string;
  passedChecks: string[];
  verifiedManifest: PatchManifest;
}

export type ReviewSeverity = 'P1' | 'P2' | 'P3';
export interface PullRequestReview {
  decision: 'approved' | 'changes-requested';
  findings: { severity: ReviewSeverity; path: string; line: number; message: string }[];
}

export interface PullRequestVerification {
  headSha: string;
  baseSha: string;
  manifestSha256: string;
  passedChecks: string[];
}

/** Durable, token-free receipt returned by the authenticated status endpoint. */
export interface PullRequestReceipt {
  version: 1;
  runId: string;
  pullNumber: number;
  headSha: string;
  baseSha: string;
  status: string;
  outcome: string | null;
  /** `outcome === 'failed'`일 때 사유에서 계산한 고정 분류. 사유 원문은 노출하지 않는다. */
  failureCode: FailureCode | null;
  attempt: number;
  enqueuedAt: number;
  result: {
    reviewedHeadSha: string;
    publishedHeadSha: string | null;
    decision: PullRequestReview['decision'] | null;
    findingsCount: number;
    passedChecks: string[];
    commentUrl: string | null;
  } | null;
  autoMerge: { status: 'merged' | 'skipped' | 'pending-checks'; reason: string } | null;
}

export type HistoryKind = 'sentry' | 'cloudflare' | 'slack-request' | 'pull-request' | 'other';
/** 처리 이력 한 건. 리스·nonce 해시, 준비된 payload, 프롬프트, 토큰, 원본 스택은 담지 않는다. */
export interface HistoryJob {
  runId: string;
  kind: HistoryKind;
  identity: {
    source: string | null;
    project: string | null;
    app: string | null;
    workerName: string | null;
    sourceId: string | null;
    pullNumber: number | null;
    headSha: string | null;
    baseSha: string | null;
    channelId: string | null;
    userId: string | null;
    messageTs: string | null;
    /** Slack 요청 본문 앞부분(최대 200자). 비신뢰 텍스트다. */
    text: string | null;
  };
  status: string;
  attempt: number;
  outcome: string | null;
  reason: string | null;
  prUrl: string | null;
  model: { calls: number; inputTokens: number; outputTokens: number; startedAt: number | null };
  enqueuedAt: number;
  deadlineAt: number | null;
  leaseExpiresAt: number | null;
  review: {
    reviewedHeadSha: string;
    publishedHeadSha: string | null;
    decision: string | null;
    findingsCount: number;
    passedChecks: string[];
    commentUrl: string | null;
    autoMerge: { status: string; reason: string } | null;
  } | null;
}
export interface HistorySnapshot {
  version: 1;
  checkedAt: number;
  limit: number;
  total: number;
  byStatus: Record<string, number>;
  byKind: Record<HistoryKind, number>;
  jobs: HistoryJob[];
}

export interface Env {
  ENVIRONMENT: 'production' | 'preview';
  SENTRY_CLIENT_SECRET: string;
  SENTRY_READ_TOKEN: string;
  SENTRY_ORGANIZATION: string;
  SENTRY_PROJECT_APPS: string;
  SENTRY_PROJECT_HOSTS: string;
  CLOUDFLARE_WEBHOOK_SECRET: string;
  CLOUDFLARE_SOURCES: string;
  CLOUDFLARE_DIAGNOSTICS_TOKEN?: string;
  DIAGNOSTICS_READ_TOKEN: string;
  /** 수신 이슈 요약 전용 Bearer. 모델·실행기·진단·태그 토큰과 재사용하지 않습니다. */
  ERROR_MONITOR_TOKEN?: string;
  /** 처리 이력 조회 전용 Bearer. 다른 모니터·실행기·모델 토큰과 재사용하지 않습니다. */
  ERROR_HISTORY_TOKEN?: string;
  ERROR_PROJECT_DOMAINS: string;
  ERROR_SOURCE_BRANCHES: string;
  /** The only model upstream: Workers VPC service binding to the Rocky omp gateway, paired with its bearer. */
  OMP_GATEWAY?: Fetcher;
  OMP_GATEWAY_TOKEN?: string;
  /** Rocky 읽기 전용 healthz 전용 Bearer. 모델·실행기·Worker 수신 요약 토큰과 분리합니다. */
  OMP_GATEWAY_MONITOR_TOKEN?: string;
  GITHUB_OWNER: string;
  GITHUB_REPOSITORY: string;
  GITHUB_DISPATCH_APP_ID: string;
  GITHUB_DISPATCH_APP_PRIVATE_KEY: string;
  GITHUB_WEBHOOK_SECRET?: string;
  GITHUB_DISPATCH_INSTALLATION_ID: string;
  /** Explicit opt-in; only the literal string 'true' enables PR review intake. */
  PR_REVIEW_ENABLED?: string;
  PR_REVIEW_AUTO?: string;
  /** Comma-separated explicit PR numbers; empty means no PR is accepted. */
  PR_REVIEW_ALLOWED_PRS?: string;
  ERROR_ISSUES: DurableObjectNamespace;
  SLACK_BOT_SIGNING_SECRET?: string;
  SLACK_AUTOFIX_TEAM_ID?: string;
  SLACK_AUTOFIX_BOT_USER_ID?: string;
  SLACK_AUTOFIX_ALLOWED_USERS?: string;
  SLACK_AUTOFIX_ALLOWED_CHANNELS?: string;
  AUTOFIX_QUEUE: DurableObjectNamespace<AutofixQueue>;
  AUTOFIX_EXECUTOR_ID: 'koin-rocky-umpc';
  AUTOFIX_EXECUTOR_TOKEN: string;
}
