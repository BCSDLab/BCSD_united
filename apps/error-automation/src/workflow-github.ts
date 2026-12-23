import { installationToken } from './github';
import type { Env } from './types';
import {
  bounded,
  digest,
  HASH,
  object,
  SHA,
  text,
  WorkflowError,
  type Json,
  type WorkflowJob,
  type WorkflowSource,
} from './workflow-contract';
export type GitHubWorkflowClient = (path: string, method?: string, body?: unknown) => Promise<unknown>;

export async function client(env: Env, repository: string, dispatch = false): Promise<GitHubWorkflowClient> {
  const [owner, name] = repository.split('/');
  const scoped: Env = {
    ...env,
    GITHUB_OWNER: owner,
    GITHUB_REPOSITORY: name,
    GITHUB_DISPATCH_APP_ID: env.EXTERNAL_GITHUB_APP_ID!,
    GITHUB_DISPATCH_INSTALLATION_ID: env.EXTERNAL_GITHUB_INSTALLATION_ID!,
    GITHUB_DISPATCH_APP_PRIVATE_KEY: env.EXTERNAL_GITHUB_APP_PRIVATE_KEY!,
  };
  const token = await installationToken(scoped, dispatch ? 'workflow-dispatch' : 'workflow-read');
  return async (path: string, method = 'GET', body?: unknown): Promise<unknown> => {
    const response = await fetch(`https://api.github.com/repos/${repository}${path}`, {
      method,
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'koin-error-automation',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new GitHubWorkflowError(response.status);
    }
    if (response.status === 204) return null;
    const bytes = await bounded(response, path.startsWith('/git/trees/') ? 4 * 1024 * 1024 : 524288);
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
    } catch {
      throw new WorkflowError(503, 'Malformed canonical GitHub response.');
    }
  };
}
export class GitHubWorkflowError extends Error {
  status: number;
  constructor(status: number) {
    super('Canonical GitHub request rejected.');
    this.status = status;
  }
}
export async function validateWorkflow(api: GitHubWorkflowClient, c: WorkflowSource): Promise<void> {
  const workflow = object(await api(`/actions/workflows/${c.workflowId}`));
  const commit = object(await api(`/commits/${encodeURIComponent(c.workflowRef)}`));
  if (
    workflow.id !== c.workflowId ||
    workflow.path !== `.github/workflows/${c.workflowFile}` ||
    workflow.state !== 'active' ||
    commit.sha !== c.pinnedSha
  )
    throw new WorkflowError(503, 'Configured workflow reference does not resolve to pinned automation revision.');
}
export async function validateRun(env: Env, job: WorkflowJob, data: Json): Promise<void> {
  if (
    typeof data.githubRunId !== 'string' ||
    !/^[1-9][0-9]{0,19}$/.test(data.githubRunId) ||
    !Number.isSafeInteger(data.githubRunAttempt) ||
    Number(data.githubRunAttempt) < 1 ||
    data.githubHeadSha !== job.config.pinnedSha
  )
    throw new WorkflowError(409, 'Workflow run binding mismatch.');
  const api = await client(env, job.config.workflowRepository, true);
  const run = object(await api(`/actions/runs/${data.githubRunId}`));
  const c = job.config;
  if (
    String(run.id) !== data.githubRunId ||
    run.run_attempt !== data.githubRunAttempt ||
    run.event !== 'workflow_dispatch' ||
    run.workflow_id !== c.workflowId ||
    run.path !== `.github/workflows/${c.workflowFile}` ||
    run.head_sha !== c.pinnedSha ||
    run.head_branch !== c.workflowRef ||
    run.display_title !== job.runId ||
    object(run.repository).full_name !== c.workflowRepository ||
    object(run.head_repository).full_name !== c.workflowRepository ||
    !Number.isFinite(Date.parse(String(run.created_at))) ||
    Date.parse(String(run.created_at)) < Date.parse(job.observedAt) - 60000
  )
    throw new WorkflowError(409, 'Canonical GitHub workflow run mismatch.');
  const workflow = object(await api(`/actions/workflows/${c.workflowId}`));
  if (workflow.id !== c.workflowId || workflow.path !== `.github/workflows/${c.workflowFile}`)
    throw new WorkflowError(409, 'Canonical GitHub workflow path mismatch.');
}
function allowedFile(raw: unknown): boolean {
  const f = object(raw),
    path = typeof f.filename === 'string' ? f.filename : '';
  if (
    path.length > 300 ||
    !/^[A-Za-z0-9_./-]+$/.test(path) ||
    path.includes('..') ||
    path.split('/').some((x) => !x || x === '.') ||
    f.previous_filename
  )
    return false;
  if (/(?:^|\/)src\/main\//.test(path) && /(?:^|\/)src\/(?:test[^/]*|[^/]*test)\//i.test(path)) return false;
  return (
    (f.status === 'modified' &&
      /^(?:koin|domain|data|core(?:\/[a-zA-Z0-9_-]+)?|feature\/[a-zA-Z0-9_-]+)\/src\/main\/(?:java|kotlin)\/.+\.(?:kt|java)$/.test(
        path,
      )) ||
    (f.status === 'added' &&
      /^(?:koin|domain|data|core(?:\/[a-zA-Z0-9_-]+)?|feature\/[a-zA-Z0-9_-]+)\/src\/test\/(?:java|kotlin)\/.+(?:Test|Tests)\.(?:kt|java)$/.test(
        path,
      ))
  );
}
function crashlyticsLink(body: string, job: WorkflowJob): boolean {
  for (const match of body.matchAll(
    /https:\/\/console\.firebase\.google\.com\/project\/([A-Za-z0-9_.:-]+)\/crashlytics\/app\/android:([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+)\/issues\/([A-Za-z0-9_-]+)(?=[)\s?#]|$)/g,
  )) {
    if (match[1] === job.config.project && match[3] === job.alert.issue_id) return true;
  }
  return false;
}
export async function validatePublication(env: Env, job: WorkflowJob, data: Json, proof: Json): Promise<void> {
  const c = job.config;
  if (
    !SHA.test(text(data.baseSha)) ||
    !SHA.test(text(data.headSha)) ||
    !HASH.test(text(data.manifestSha256)) ||
    !Array.isArray(data.pullRequests) ||
    data.pullRequests.length !== 1
  )
    throw new WorkflowError(400, 'Invalid publication metadata.');
  const descriptor = object(data.pullRequests[0]);
  if (
    Object.keys(descriptor).sort().join(',') !== 'base,number' ||
    !Number.isSafeInteger(descriptor.number) ||
    Number(descriptor.number) < 1 ||
    descriptor.base !== 'develop'
  )
    throw new WorkflowError(400, 'Invalid publication pull request.');
  // 검증용 로컬 커밋과 게시용 커밋은 SHA가 달라도 기준과 파일 내용은 같아야 한다.
  if (data.baseSha !== proof.baseSha || data.manifestSha256 !== proof.manifestSha256)
    throw new WorkflowError(409, 'Publication does not match the verified base and manifest.');
  const identityParts = [job.alert.app_id, job.alert.issue_id, job.alert.app_version];
  const expectedBranch = `fix/crashlytics-${(await digest(JSON.stringify(identityParts))).slice(0, 16)}`;
  if (data.branch !== expectedBranch) throw new WorkflowError(409, 'Publication branch identity mismatch.');
  const api = await client(env, c.repository);
  const commit = object(await api(`/git/commits/${data.headSha}`));
  if (
    commit.sha !== data.headSha ||
    !Array.isArray(commit.parents) ||
    commit.parents.length !== 1 ||
    object(commit.parents[0]).sha !== data.baseSha
  )
    throw new WorkflowError(409, 'Publication source parent mismatch.');
  const comparison = object(await api(`/compare/${data.baseSha}...${encodeURIComponent(c.baseBranch)}`));
  if (
    !['ahead', 'identical'].includes(String(comparison.status)) ||
    object(comparison.merge_base_commit).sha !== data.baseSha
  )
    throw new WorkflowError(409, 'Publication base is not in configured production lineage.');
  const delta = object(await api(`/compare/${data.baseSha}...${data.headSha}`));
  if (
    delta.status !== 'ahead' ||
    delta.total_commits !== 1 ||
    !Array.isArray(delta.files) ||
    delta.files.length < 2 ||
    delta.files.length > 24 ||
    !delta.files.every(allowedFile) ||
    !delta.files.some((f) => object(f).status === 'modified') ||
    !delta.files.some((f) => object(f).status === 'added')
  )
    throw new WorkflowError(409, 'Fix commit changes are outside Android source and regression-test scope.');
  const original = object(await api(`/git/commits/${data.baseSha}`));
  const headTreeSha = object(commit.tree).sha,
    baseTreeSha = object(original.tree).sha;
  if (
    original.sha !== data.baseSha ||
    typeof headTreeSha !== 'string' ||
    !SHA.test(headTreeSha) ||
    typeof baseTreeSha !== 'string' ||
    !SHA.test(baseTreeSha)
  )
    throw new WorkflowError(409, 'Invalid immutable source trees.');
  const headTree = object(await api(`/git/trees/${headTreeSha}?recursive=1`));
  const baseTree = object(await api(`/git/trees/${baseTreeSha}?recursive=1`));
  if (
    headTree.sha !== headTreeSha ||
    baseTree.sha !== baseTreeSha ||
    headTree.truncated !== false ||
    baseTree.truncated !== false ||
    !Array.isArray(headTree.tree) ||
    !Array.isArray(baseTree.tree)
  )
    throw new WorkflowError(409, 'Incomplete canonical source trees.');
  const paths = new Set(delta.files.map((f) => String(object(f).filename)));
  const headEntries = new Map<string, Json>(),
    baseEntries = new Map<string, Json>();
  for (const raw of headTree.tree) {
    const entry = object(raw);
    if (typeof entry.path === 'string' && paths.has(entry.path)) headEntries.set(entry.path, entry);
  }
  for (const raw of baseTree.tree) {
    const entry = object(raw);
    if (typeof entry.path === 'string' && paths.has(entry.path)) baseEntries.set(entry.path, entry);
  }
  const manifest: { path: string; sha256: string }[] = [];
  let total = 0;
  for (const raw of delta.files) {
    const file = object(raw);
    if (typeof file.sha !== 'string' || !SHA.test(file.sha))
      throw new WorkflowError(409, 'Missing immutable Git blob.');
    const headEntry = headEntries.get(String(file.filename)),
      baseEntry = baseEntries.get(String(file.filename));
    if (
      !headEntry ||
      headEntry.type !== 'blob' ||
      headEntry.mode !== '100644' ||
      headEntry.sha !== file.sha ||
      (file.status === 'modified' && (!baseEntry || baseEntry.type !== 'blob' || baseEntry.mode !== '100644')) ||
      (file.status === 'added' && baseEntry)
    )
      throw new WorkflowError(409, 'Fix changes regular-file modes or existing source lineage.');
    const blob = object(await api(`/git/blobs/${file.sha}`));
    if (
      blob.sha !== file.sha ||
      blob.encoding !== 'base64' ||
      typeof blob.content !== 'string' ||
      !/^[A-Za-z0-9+/=\s]*$/.test(blob.content)
    )
      throw new WorkflowError(409, 'Invalid immutable Git blob.');
    const bytes = Uint8Array.from(atob(blob.content.replace(/\s/g, '')), (c) => c.charCodeAt(0));
    total += bytes.byteLength;
    if (blob.size !== bytes.byteLength || bytes.byteLength > 262144 || total > 1048576)
      throw new WorkflowError(409, 'Fix manifest exceeds bounded source scope.');
    manifest.push({ path: String(file.filename), sha256: await digest(bytes) });
  }
  manifest.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if ((await digest(JSON.stringify(manifest))) !== proof.manifestSha256)
    throw new WorkflowError(409, 'Verified manifest differs from immutable Git blobs.');
  const pr = object(await api(`/pulls/${descriptor.number}`)),
    head = object(pr.head),
    base = object(pr.base);
  if (
    pr.number !== descriptor.number ||
    pr.state !== 'open' ||
    pr.draft !== false ||
    pr.merged_at ||
    pr.merged === true ||
    object(pr.user).login !== c.publisherLogin ||
    typeof pr.body !== 'string' ||
    !crashlyticsLink(pr.body, job) ||
    head.ref !== expectedBranch ||
    head.sha !== data.headSha ||
    object(head.repo).full_name !== c.repository ||
    base.ref !== descriptor.base ||
    object(base.repo).full_name !== c.repository
  )
    throw new WorkflowError(409, 'Canonical pull request metadata mismatch.');
}
