import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SummaryPrompt } from '@api/domains/community/summary';
import { MODEL, type TokenUsage } from './contract';
import { inferNotice } from './luna';

const prompt: SummaryPrompt = {
  systemMessage: 'Follow the original system instructions.',
  userMessage: 'Summarize this notice.',
  sourceText: 'Notice text',
  maxItems: 3,
};
const sampleUsage = {
  prompt_tokens: 12,
  completion_tokens: 5,
  total_tokens: 17,
  prompt_tokens_details: { cached_tokens: 4 },
};
const summary = { items: [{ icon_key: 'NOTICE', text: '장학금 신청 안내입니다.' }] };

type Request = { id: string; path: string; body: Record<string, unknown> };
function gatewayReply(
  request: string,
  body: Record<string, unknown> = {},
  envelope: Record<string, unknown> = {},
): string {
  const sent = JSON.parse(request) as Request;
  return (
    [
      JSON.stringify({ ready: true, version: 1 }),
      JSON.stringify({
        id: sent.id,
        status: 200,
        body: {
          model: MODEL,
          choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(summary) } }],
          usage: sampleUsage,
          ...body,
        },
        ...envelope,
      }),
    ].join('\n') + '\n'
  );
}

test('sends a bounded non-streaming chat request and reports actual inclusive cached token usage', async () => {
  const reported: (TokenUsage | null)[] = [];
  const result = await inferNotice(
    prompt,
    (usage) => reported.push(usage),
    async (request) => {
      const sent = JSON.parse(request) as Request;
      assert.equal(sent.path, '/v1/chat/completions');
      assert.equal(sent.body.model, MODEL);
      assert.equal(sent.body.stream, false);
      assert.equal(sent.body.tools, undefined);
      assert.equal(typeof sent.body.max_tokens, 'number');
      assert.ok((sent.body.max_tokens as number) <= 2_048);
      const messages = sent.body.messages as { role: string; content: string }[];
      assert.deepEqual(
        messages.map(({ role }) => role),
        ['system', 'user'],
      );
      assert.ok(messages[0]!.content.startsWith(prompt.systemMessage));
      assert.match(messages[0]!.content, /at most 3 items/);
      assert.match(messages[0]!.content, /"icon_key":"NOTICE"/);
      assert.match(messages[0]!.content, /No markdown/);
      assert.equal(messages[1]!.content, prompt.userMessage);
      return gatewayReply(request);
    },
  );
  assert.deepEqual(result, summary);
  assert.deepEqual(reported, [{ inputTokens: 12, outputTokens: 5, cachedInputTokens: 4, totalTokens: 17 }]);
});

test('missing or invalid usage is reported as unknown, not estimated', async () => {
  for (const usage of [
    undefined,
    { ...sampleUsage, prompt_tokens: '12' },
    { ...sampleUsage, prompt_tokens_details: { cached_tokens: 99 } },
  ]) {
    const reported: (TokenUsage | null)[] = [];
    const result = await inferNotice(
      prompt,
      (value) => reported.push(value),
      async (request) => gatewayReply(request, { usage }),
    );
    assert.deepEqual(result, summary);
    assert.deepEqual(reported, [null]);
  }
  const reported: (TokenUsage | null)[] = [];
  await inferNotice(
    prompt,
    (value) => reported.push(value),
    async (request) =>
      gatewayReply(request, {
        usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 },
      }),
  );
  assert.deepEqual(reported, [{ inputTokens: 12, outputTokens: 5, cachedInputTokens: null, totalTokens: 17 }]);
});

test('accepts a whole fenced JSON object, and records usage before rejecting invalid model content', async () => {
  const reported: (TokenUsage | null)[] = [];
  const result = await inferNotice(
    prompt,
    (value) => reported.push(value),
    async (request) =>
      gatewayReply(request, {
        choices: [{ finish_reason: 'stop', message: { content: `\`\`\`json\n${JSON.stringify(summary)}\n\`\`\`` } }],
      }),
  );
  assert.deepEqual(result, summary);
  assert.deepEqual(reported, [{ inputTokens: 12, outputTokens: 5, cachedInputTokens: 4, totalTokens: 17 }]);

  for (const content of [
    'leading text ' + JSON.stringify(summary),
    '{not json}',
    JSON.stringify({ items: [summary.items[0], summary.items[0], summary.items[0], summary.items[0]] }),
    JSON.stringify({ items: [{ icon_key: 'UNKNOWN', text: '내용' }] }),
    JSON.stringify({ items: [{ icon_key: 'NOTICE', text: '' }] }),
    JSON.stringify({ items: [{ icon_key: 'NOTICE', text: '내용', extra: true }] }),
    JSON.stringify({ items: 'not an array' }),
  ]) {
    const calls: (TokenUsage | null)[] = [];
    await assert.rejects(
      inferNotice(
        prompt,
        (value) => calls.push(value),
        async (request) =>
          gatewayReply(request, {
            choices: [{ finish_reason: 'stop', message: { content } }],
          }),
      ),
      /Luna summary (JSON|shape) invalid/,
    );
    assert.deepEqual(calls, [{ inputTokens: 12, outputTokens: 5, cachedInputTokens: 4, totalTokens: 17 }]);
  }
});

test('rejects untrusted envelope, tool calls and truncated completions without leaking their text', async () => {
  const cases: ((request: string) => string)[] = [
    (request) => gatewayReply(request, {}, { id: 'another-id' }),
    (request) => gatewayReply(request, {}, { status: 429, error: 'SECRET' }),
    (request) => gatewayReply(request, { model: 'wrong-model' }),
    (request) =>
      gatewayReply(request, {
        choices: [{ finish_reason: 'tool_calls', message: { content: '{}', tool_calls: [{}] } }],
      }),
    (request) => gatewayReply(request, { choices: [{ finish_reason: 'length', message: { content: '{}' } }] }),
    () => 'SECRET',
    (request) => gatewayReply(request) + 'x'.repeat(128 * 1024),
  ];
  for (const response of cases) {
    const reported: (TokenUsage | null)[] = [];
    await assert.rejects(
      inferNotice(
        prompt,
        (value) => reported.push(value),
        async (request) => response(request),
      ),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /^Luna gateway response invalid$/);
        assert.doesNotMatch(error.message, /SECRET/);
        return true;
      },
    );
    assert.equal(reported.length, 1);
  }
});

test('transport failure calls usage once with null and hides process errors', async () => {
  const reported: (TokenUsage | null)[] = [];
  await assert.rejects(
    inferNotice(
      prompt,
      (value) => reported.push(value),
      async () => {
        throw new Error('SECRET stderr');
      },
    ),
    /Luna gateway transport failed/,
  );
  assert.deepEqual(reported, [null]);
});
