import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isProtectedPath } from '../src/static/routeAccess';

test('동아리 수정 화면의 실제 경로는 로그인이 필요하다', () => {
  assert.equal(isProtectedPath('/clubs/edit/39'), true);
});
