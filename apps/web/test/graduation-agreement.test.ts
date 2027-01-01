import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HttpError } from '../src/interfaces/APIError';
import {
  agreementMessages,
  classifyAgreementFailure,
  agreementReadFailure,
  hasCurrentAgreement,
} from '../src/components/GraduationCalculatorPage/hooks/agreementState';

test('학적 미입력과 오래된 자료 충돌을 일시 장애와 구분해 안내한다', () => {
  assert.equal(classifyAgreementFailure(new HttpError('Missing profile', { status: 404 })), 'missingInfo');
  assert.equal(agreementReadFailure(new HttpError('No endpoint', { status: 404 })), 'unavailable');
  assert.equal(classifyAgreementFailure(new HttpError('Existing rows', { status: 409 })), 'legacy');
  assert.equal(agreementReadFailure(new HttpError('Existing rows', { status: 409 })), 'legacy');
});

test('동의 확인 뒤 일시적인 재조회 실패만 허용하고 로그아웃·인증 오류·명시적 미동의는 차단한다', () => {
  const unavailable = new HttpError('Unavailable', { status: 500 });
  assert.equal(hasCurrentAgreement(true, true, null), true);
  assert.equal(hasCurrentAgreement(true, true, unavailable), true);
  assert.equal(hasCurrentAgreement(true, true, new HttpError('Timeout', { status: 408 })), true);
  assert.equal(hasCurrentAgreement(true, undefined, new HttpError('Timeout', { status: 408 })), false);
  assert.equal(hasCurrentAgreement(true, true, new HttpError('Timeout', { code: 'TIMEOUT' })), true);
  assert.equal(hasCurrentAgreement(true, undefined, unavailable), false);
  assert.equal(hasCurrentAgreement(true, false, null), false);
  assert.equal(hasCurrentAgreement(false, true, unavailable), false);
  for (const status of [401, 403, 404, 409]) {
    assert.equal(hasCurrentAgreement(true, true, new HttpError('Denied', { status })), false);
  }
});

test('빈 500과 응답 유실은 동의 저장 여부가 불확실하므로 먼저 동의 재확인을 권한다', () => {
  for (const error of [
    new HttpError('Request failed', { status: 500, data: {} }),
    new HttpError('Timed out', { code: 'TIMEOUT' }),
    new HttpError('Network lost', { code: 'NETWORK_ERROR' }),
  ]) {
    assert.equal(classifyAgreementFailure(error), 'transient');
    assert.equal(agreementReadFailure(error), 'unavailable');
  }
});

test('로그인 오류는 동의 재시도 대신 재로그인을 안내하고 최초 조회 실패는 동의 저장으로 단정하지 않는다', () => {
  assert.equal(classifyAgreementFailure(new HttpError('Expired', { status: 401 })), 'unauthorized');
  assert.equal(classifyAgreementFailure(new HttpError('Forbidden', { status: 403 })), 'unauthorized');
  assert.equal(agreementReadFailure(new HttpError('Forbidden', { status: 403 })), 'unauthorized');
  assert.doesNotMatch(agreementMessages['ko-KR'].unavailable, /동의해 주세요/);
  assert.doesNotMatch(agreementMessages['en-US'].unavailable, /give consent/);
});
