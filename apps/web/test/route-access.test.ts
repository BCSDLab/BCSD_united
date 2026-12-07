import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isProtectedPath } from '../src/static/routeAccess';

test('동아리 행사 수정 경로는 로그인이 필요하다', () => {
  assert.equal(isProtectedPath('/clubs/39/event/edit/112'), true);
});
