import { startTransition, useCallback, useEffect, useOptimistic } from 'react';
import { cn } from '@bcsdlab/utils';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearch } from '@tanstack/react-router';

import type { ShopCategory } from 'api/storeMobile/entity';
import { storeMobileQueries } from 'api/storeMobile/queries';
import CheckIcon from 'assets/svg/Store/check-icon.svg';
import CloseIcon from 'assets/svg/Store/close-icon.svg';
import DownArrowIcon from 'assets/svg/Store/down-arrow-icon.svg';
import OpenIcon from 'assets/svg/Store/open-icon.svg';
import PlanetIcon from 'assets/svg/Store/planet-closed-icon.svg';
import CategoryRetry from 'components/Store/CategoryRetry';
import BottomModal, {
  BottomModalContent,
  BottomModalFooter,
  BottomModalHeader,
} from 'components/Store/mobile/common/BottomModal';
import ShopCard from 'components/Store/mobile/common/ShopCard';
import { getLoggingTime, setStartLoggingTime } from 'components/Store/mobile/common/utils/loggingTime';
import { getCategoryLogName } from 'components/Store/utils/getCategoryLogName';
import Badge from 'components/ui/Badge';
import ROUTES from 'static/routes';
import useLogger from 'utils/hooks/analytics/useLogger';
import useBooleanState from 'utils/hooks/state/useBooleanState';

import SearchBar from './components/SearchBar';
import ShopListSkeleton from './components/ShopListSkeleton';
import useScrollLogging from './hooks/useScrollLogging';
import {
  getListRequestParams,
  parseListQuery,
  SORT_OPTIONS,
  SORT_TRACKING_MAP,
  type ListFilter,
  type SortType,
} from './utils/listQuery';
import styles from './StoreListPage.module.scss';

// KOIN_ORDER_WEBVIEW pages/NearbyShops(주변상점) 이전.
// 카테고리는 서버에 보내지 않고 받은 목록을 클라이언트에서 거른다(order와 같은 요청)
export default function StoreListPage() {
  const router = useRouter();
  const routeSearch = useSearch({ strict: false });
  const [optimisticSearch, setOptimisticSearch] = useOptimistic(routeSearch);
  const logger = useLogger();
  const [isSortModalOpen, openSortModal, closeSortModal] = useBooleanState(false);

  const { category: selectedCategory, sort: selectedSort, filter: selectedFilter } = parseListQuery(optimisticSearch);
  const { sorter, filter } = getListRequestParams(selectedSort, selectedFilter);

  const categories = useQuery(storeMobileQueries.categories());
  // 정렬·필터마다 요청이 다르다. 이전 조건의 목록을 남기지 않고 새 조건의 첫 응답 전까지 스켈레톤을 보인다
  const { data: shopList, isPending: isShopListPending } = useQuery(storeMobileQueries.list(sorter, filter));

  const shops = (shopList?.shops ?? []).filter((shop) => {
    if (!selectedCategory || selectedCategory === 1) return true;

    return shop.category_ids?.includes(selectedCategory);
  });

  const categoryName = getCategoryLogName(categories.data, selectedCategory);

  const replaceQuery = (key: 'category' | 'sort' | 'filter', value: string | null) => {
    const nextQuery = { ...optimisticSearch };
    if (value === null) delete nextQuery[key];
    else nextQuery[key] = value;

    startTransition(async () => {
      setOptimisticSearch(nextQuery);
      await router.navigate({ to: ROUTES.Store(), search: nextQuery, replace: true, resetScroll: false });
    });
  };

  const currentSortLabel = SORT_OPTIONS.find((option) => option.id === selectedSort)?.label || '기본순';

  const handleSortSelect = (sortId: SortType) => {
    logger.actionEventClick({
      team: 'BUSINESS',
      event_label: 'shop_can',
      value: `${SORT_TRACKING_MAP[sortId]}_${categoryName}`,
    });

    replaceQuery('sort', sortId === 'NONE' ? null : sortId);
    closeSortModal();
  };

  const toggleFilter = () => {
    logger.actionEventClick({
      team: 'BUSINESS',
      event_label: 'shop_can',
      value: `check_open_${categoryName}`,
    });

    const nextFilter: ListFilter = selectedFilter === 'OPEN' ? null : 'OPEN';
    replaceQuery('filter', nextFilter);
  };

  const handleCategorySelect = (category: ShopCategory) => {
    logger.actionEventClick({
      team: 'BUSINESS',
      event_label: 'shop_categories',
      value: category.name,
      duration_time: getLoggingTime('selectedCategoryTime'),
      event_category: 'shop_category_click',
      previous_page: categoryName,
      current_page: category.name,
    });

    replaceQuery('category', String(category.id));
  };

  const shopScrollLogging = useCallback(() => {
    logger.actionEventClick({
      team: 'BUSINESS',
      event_label: 'shop_categories',
      value: `scroll in ${categoryName}`,
      event_category: 'scroll',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- logger는 렌더마다 새 객체라 빼고 카테고리가 바뀔 때만 다시 등록한다
  }, [categoryName]);

  useScrollLogging(shopScrollLogging);

  useEffect(() => {
    setStartLoggingTime('selectedCategoryTime');
  }, [selectedCategory]);

  const isOpenFilterActive = selectedFilter === 'OPEN';

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        <div className={styles['search-section']}>
          <SearchBar />
        </div>

        {categories.isLoadingError && <CategoryRetry retry={categories.refetch} />}
        <div className={styles.categories}>
          {categories.data?.shop_categories.map((category) => {
            const isSelected = selectedCategory === category.id;

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => handleCategorySelect(category)}
                className={styles.category}
              >
                <div className={styles.category__icon}>
                  {/* KOIN_ORDER_WEBVIEW와 같이 원본 이미지를 크기 조정 없이 요청한다. */}
                  <img
                    src={category.image_url}
                    alt={category.display_name ?? category.name}
                    className={cn({
                      [styles.category__image]: true,
                      [styles['category__image--selected']]: isSelected,
                    })}
                  />
                  {isSelected && <div className={styles.category__highlight} />}
                </div>
                <div
                  className={cn({
                    [styles.category__name]: true,
                    [styles['category__name--selected']]: isSelected,
                  })}
                >
                  {category.display_name ?? category.name}
                </div>
              </button>
            );
          })}
        </div>

        <div className={styles.options}>
          <div className={styles.options__inner}>
            <button type="button" onClick={openSortModal} className={styles['options__sort-button']}>
              <Badge
                label={currentSortLabel}
                color="primary"
                variant="outlined"
                size="sm"
                endIcon={<DownArrowIcon className={styles['options__sort-icon']} />}
                className={styles['options__sort-badge']}
              />
            </button>

            <div className={styles.options__filters}>
              <button type="button" onClick={toggleFilter} className={styles['options__filter-button']}>
                <Badge
                  label="영업중"
                  color="neutral"
                  variant="outlined"
                  size="sm"
                  startIcon={
                    <OpenIcon
                      className={cn({
                        [styles['options__open-icon']]: true,
                        [styles['options__open-icon--active']]: isOpenFilterActive,
                      })}
                    />
                  }
                  className={cn({
                    [styles['options__open-badge']]: true,
                    [styles['options__open-badge--active']]: isOpenFilterActive,
                  })}
                />
              </button>
            </div>
          </div>
        </div>

        <p className={styles['loading-status']} role="status">
          {isShopListPending ? '상점 목록을 불러오는 중입니다.' : ''}
        </p>

        <div className={styles.list} aria-busy={isShopListPending}>
          {isShopListPending && <ShopListSkeleton />}
          {!isShopListPending &&
            shops.map((shop) => (
              <ShopCard
                key={shop.id}
                shopId={shop.id}
                href={ROUTES.StoreDetail({ id: String(shop.id) })}
                isOpen={shop.is_open}
                name={shop.name}
                displayName={shop.display_name}
                rating={shop.average_rate}
                reviewCount={shop.review_count}
                thumbnailUrl={shop.images[0] ?? ''}
              />
            ))}
          {!isShopListPending && shops.length === 0 && (
            <div className={styles.empty}>
              <PlanetIcon className={styles.empty__icon} />
              <div className={styles.empty__title}>이용 가능한 가게가 없어요</div>
              <div className={styles.empty__description}>조건을 변경하고 다시 검색해주세요</div>
            </div>
          )}
        </div>

        <BottomModal isOpen={isSortModalOpen} onClose={closeSortModal}>
          <BottomModalHeader>
            <div className={styles['sort-sheet__title']}>가게 정렬</div>
            <button type="button" onClick={closeSortModal} className={styles['sort-sheet__close']}>
              <CloseIcon className={styles['sort-sheet__close-icon']} />
            </button>
          </BottomModalHeader>
          <BottomModalContent>
            <div className={styles['sort-sheet__options']}>
              {SORT_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => handleSortSelect(option.id)}
                  className={cn({
                    [styles['sort-sheet__option']]: true,
                    [styles['sort-sheet__option--selected']]: selectedSort === option.id,
                  })}
                >
                  {option.label}
                  {selectedSort === option.id && <CheckIcon className={styles['sort-sheet__check']} />}
                </button>
              ))}
            </div>
          </BottomModalContent>
          <BottomModalFooter />
        </BottomModal>
      </div>
    </div>
  );
}
