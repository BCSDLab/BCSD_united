import { execFileSync } from 'node:child_process';

const skill = '.agents/skills/harness-security/';
// Inventory of the product harness, not a vulnerability verdict on the apps it runs.
const surfaces = [
  [
    'child-process',
    /^(runner|ios-scenario|ios-devices|web-scenario|web-screen-auth|design-qa)\.mjs$|^web-explore.*\.mjs$|^koin-web-exploration\.(service|timer)$|^profiles\/|^flows\//,
    'Which executable, checkout, credential and destination can the child reach?',
  ],
  [
    'remote-read',
    /^(board|connect-api|github-run|android-suite|design-qa|feedback)\.mjs$|^web-explore.*\.mjs$/,
    'Are repository, origin and revision bound before sending credentials or accepting results?',
  ],
  [
    'evidence',
    /^(runner|web-screen-evidence|web-screen-auth|web-scenario|web-suite|verify-matrix|visual-diff|github-run|android-suite|feedback)\.mjs$|^web-explore.*\.mjs$|^screens\//,
    'Can stale, private or unverified data become a passing report?',
  ],
  [
    'publication',
    /^(issue-publisher\.mjs|\.github\/workflows\/harness-issues\.yml)$/,
    'Are write permissions isolated and both observations validated before publication?',
  ],
  [
    'local-contract',
    /^(cli|model|docs-check|tokens)\.mjs$|^examples\//,
    'Can input select an unexpected path, state transition or command?',
  ],
  [
    'review-policy',
    /^(security-review\.mjs|\.github\/workflows\/harness-security\.yml)$|^\.agents\/skills\/harness-security\/|\.test\.mjs$/,
    'Does the change remove a boundary or weaken its regression coverage?',
  ],
];

export function prepareReview(files) {
  const groups = new Map();
  const uncovered = [];
  for (const file of files) {
    const prefix = 'scripts/development/';
    if (!file.startsWith(prefix) && !file.startsWith('.github/workflows/harness-') && !file.startsWith(skill)) continue;
    const local = file.startsWith(prefix) ? file.slice(prefix.length) : file;
    const matched = surfaces.filter(([, rule]) => rule.test(local));
    if (!matched.length) uncovered.push(file);
    for (const [id, , question] of matched) {
      if (!groups.has(id)) groups.set(id, { surface: id, question, files: [] });
      groups.get(id).files.push(file);
    }
  }
  return { review: [...groups.values()], uncovered };
}

if (import.meta.main) {
  const [base, head] = process.argv.slice(2);
  const sha = /^[a-f0-9]{40}$/;
  if (!sha.test(base ?? '') || !sha.test(head ?? '')) throw new Error('Expected base and head commit SHAs');
  // --no-renames retains the old AND new paths; never inspect or print a diff's contents.
  const paths = execFileSync(
    'git',
    [
      'diff',
      '--no-ext-diff',
      '--no-renames',
      '--name-only',
      '-z',
      `${base}...${head}`,
      '--',
      'scripts/development',
      '.github/workflows/harness-*',
      skill,
    ],
    { encoding: 'utf8' },
  );
  const report = prepareReview(paths.split('\0').filter(Boolean));
  console.log(JSON.stringify(report, null, 2));
  if (report.uncovered.length) process.exitCode = 1;
}
