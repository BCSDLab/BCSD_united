import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isAssetLoadError } from '../src/utils/routing/assetError';

const origin = 'https://koreatech.in';

test('URL을 생략하는 Safari 모듈 실패만 일반 네트워크 오류와 구별한다', () => {
  const message = 'Importing a module script failed.';
  assert.ok(isAssetLoadError(new TypeError(message), origin));
  assert.equal(isAssetLoadError(new Error(message), origin), false);
  assert.equal(isAssetLoadError(new TypeError('Load failed'), origin), false);
  assert.equal(isAssetLoadError(new TypeError(`${message} https://example.org/app.js`), origin), false);
});

test('같은 문서에서 재사용할 수 없는 배포 청크만 새 문서로 재시도한다', () => {
  for (const name of [
    'eye-open-cdpjMdrh',
    'Image-NJAQB6DS',
    'useContentTranslation-CKF-Bxy5',
    'useMenuGroupScroll-BzPHTSuJ',
    'HotArticle-C59er-gu',
    'SearchEmptyState-BP7IVMHy',
  ]) {
    assert.ok(
      isAssetLoadError(
        new SyntaxError(`The requested module './${name}.js' does not provide an export named 't'`),
        origin,
      ),
    );
  }
  assert.ok(isAssetLoadError(new Error('Unable to preload CSS for /assets/LoadingSpinner-CWc6ONog.css'), origin));
  assert.ok(
    isAssetLoadError(
      new TypeError(`Failed to fetch dynamically imported module: ${origin}/assets/room-BP7IVMHy.js`),
      origin,
    ),
  );
  for (const message of [
    'Failed to fetch',
    'Request failed with status code 502',
    'Unable to preload CSS for /user.css',
    'Failed to fetch dynamically imported module: https://example.org/assets/room-BP7IVMHy.js',
    "The requested module './app.js' does not provide an export named 't'",
  ]) {
    assert.equal(isAssetLoadError(new Error(message), origin), false);
  }
});
