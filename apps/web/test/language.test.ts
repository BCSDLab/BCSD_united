import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectLanguage, parseLanguage } from '../src/utils/language/language';

test('쿠키·서버 값은 지원 언어 코드만 대소문자 구분 없이 받는다', () => {
  assert.equal(parseLanguage('en-US'), 'en-US');
  assert.equal(parseLanguage('EN-us'), 'en-US');
  assert.equal(parseLanguage(' KO-kr '), 'ko-KR');
  for (const code of ['zh-Hans', 'mn-MN', 'uz-Latn', 'my-MM', 'ja-JP']) {
    assert.equal(parseLanguage(code), null);
  }
  assert.equal(parseLanguage('fr-FR'), null);
  assert.equal(parseLanguage(''), null);
  assert.equal(parseLanguage(null), null);
  assert.equal(parseLanguage(undefined), null);
});

test('브라우저 언어는 우선순위대로 처음 지원하는 언어를 고른다', () => {
  assert.equal(detectLanguage(['ko-KR', 'en-US']), 'ko-KR');
  assert.equal(detectLanguage(['fr-FR', 'en-GB', 'ko']), 'en-US');
  assert.equal(detectLanguage(['ko']), 'ko-KR');
  assert.equal(detectLanguage(['en']), 'en-US');
  assert.equal(detectLanguage(['fr-FR', 'de']), null);
  assert.equal(detectLanguage([]), null);
});

test('지원하지 않는 브라우저 언어는 건너뛰고 한국어·영어만 고른다', () => {
  for (const tag of ['ja', 'uz-Cyrl-UZ', 'my', 'mn', 'zh-CN', 'zh-Hans-CN', 'zh-TW', 'zh-Hant-HK']) {
    assert.equal(detectLanguage([tag]), null);
    assert.equal(detectLanguage([tag, 'en-US']), 'en-US');
    assert.equal(detectLanguage([tag, 'ko-KR']), 'ko-KR');
  }
});
