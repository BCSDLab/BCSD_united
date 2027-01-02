import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';

import { createNoticePollingOptions } from '../src/api/articles/noticePolling';

const request = { id: 42, boardId: 5, title: '등록금 안내', sourceVersion: null, bodyVersion: 'd'.repeat(64) };
const key = ['articles', 'notice-cache', request];
const korean = { koreanSummary: [{ icon: '📣', text: '신청 안내' }], english: null };

test('reopening a pending notice retains shared Korean cache but starts a fresh 20-check budget', async () => {
  const client = new QueryClient();
  client.setQueryData(key, korean);
  let cacheChecks = 0;
  const fetchCache = async () => {
    cacheChecks++;
    return korean;
  };
  const first = createNoticePollingOptions();
  const firstOptions = first(request, korean, fetchCache);
  const observer = new QueryObserver(client, firstOptions);
  const unsubscribe = observer.subscribe(() => {});
  try {
    for (let i = 0; i < 20; i++) await observer.refetch();
    assert.ok(typeof firstOptions.enabled === 'function');
    assert.equal(firstOptions.enabled(observer.getCurrentQuery()), false);
    assert.equal(cacheChecks, 20);
    assert.strictEqual(observer.getCurrentResult().data, korean);
  } finally {
    unsubscribe();
  }

  const reopened = createNoticePollingOptions();
  const reopenedOptions = reopened(request, korean, fetchCache);
  const reopenedObserver = new QueryObserver(client, reopenedOptions);
  const unsubscribeReopened = reopenedObserver.subscribe(() => {});
  try {
    assert.ok(typeof reopenedOptions.enabled === 'function');
    assert.equal(reopenedOptions.enabled(reopenedObserver.getCurrentQuery()), true);
    assert.strictEqual(reopenedObserver.getCurrentResult().data, korean);
    await reopenedObserver.refetch();
    assert.equal(cacheChecks, 21);
  } finally {
    unsubscribeReopened();
    client.clear();
  }
});

test('failed cache checks consume only this view’s budget; a new view can retry', async () => {
  const client = new QueryClient();
  client.setQueryData(key, null);
  let cacheChecks = 0;
  const fetchCache = async () => {
    cacheChecks++;
    throw new Error('Cache temporarily unavailable');
  };
  const first = createNoticePollingOptions();
  const firstOptions = first(request, null, fetchCache);
  const observer = new QueryObserver(client, firstOptions);
  const unsubscribe = observer.subscribe(() => {});
  try {
    for (let i = 0; i < 20; i++) await observer.refetch();
    assert.ok(typeof firstOptions.enabled === 'function');
    assert.equal(firstOptions.enabled(observer.getCurrentQuery()), false);
    assert.equal(cacheChecks, 20);
  } finally {
    unsubscribe();
  }

  const reopenedOptions = createNoticePollingOptions()(request, null, fetchCache);
  const reopenedObserver = new QueryObserver(client, reopenedOptions);
  const unsubscribeReopened = reopenedObserver.subscribe(() => {});
  try {
    assert.ok(typeof reopenedOptions.enabled === 'function');
    assert.equal(reopenedOptions.enabled(reopenedObserver.getCurrentQuery()), true);
    await reopenedObserver.refetch();
    assert.ok(cacheChecks > 20);
  } finally {
    unsubscribeReopened();
    client.clear();
  }
});
