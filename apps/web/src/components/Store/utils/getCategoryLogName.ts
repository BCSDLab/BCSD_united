import type { StoreCategoriesResponse } from 'api/store/entity';

export function getCategoryLogName(categories: StoreCategoriesResponse | undefined, selectedId: number) {
  if (!Number.isSafeInteger(selectedId) || selectedId <= 1) return '전체보기';

  return categories?.shop_categories.find(({ id }) => id === selectedId)?.name ?? String(selectedId);
}
