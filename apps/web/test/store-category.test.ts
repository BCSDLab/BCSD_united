import assert from 'node:assert/strict';
import { test } from 'node:test';

import { getCategoryLogName } from '../src/components/Store/utils/getCategoryLogName';

test('카테고리 조회 전에도 선택한 상점 분류를 전체보기로 잘못 기록하지 않는다', () => {
  const categories = {
    total_count: 1,
    shop_categories: [{ id: 3, name: '분식', display_name: 'Snacks', image_url: '/snacks.png' }],
  };
  assert.equal(getCategoryLogName(undefined, 3), '3');
  assert.equal(getCategoryLogName(categories, 3), '분식');
  assert.equal(getCategoryLogName(categories, 4), '4');
  assert.equal(getCategoryLogName(undefined, Number.NaN), '전체보기');
  assert.equal(getCategoryLogName(categories, 1), '전체보기');
});
