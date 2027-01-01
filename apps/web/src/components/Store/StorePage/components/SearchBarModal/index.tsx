import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';

import { getRelateSearch } from 'api/store';
import type { RelatedSearchResponse } from 'api/store/entity';
import { storeQueries } from 'api/store/queries';
import DesktopSearchIcon from 'assets/svg/Store/search-icon.svg';
import RelateSearchItem from 'components/Store/StorePage/components/RelateSearchItem';
import { getCategoryLogName } from 'components/Store/utils/getCategoryLogName';
import ROUTES from 'static/routes';
import useLogger from 'utils/hooks/analytics/useLogger';
import useParamsHandler from 'utils/hooks/routing/useParamsHandler';
import { useEscapeKeyDown } from 'utils/hooks/ui/useEscapeKeyDown';
import { useOutsideClick } from 'utils/hooks/ui/useOutsideClick';

import styles from './SearchBarModal.module.scss';

interface SearchBarModalProps {
  onClose: () => void;
}

export default function SearchBarModal({ onClose }: SearchBarModalProps) {
  const storeRef = React.useRef<HTMLInputElement | null>(null);
  const { data: categories } = useQuery(storeQueries.categories());
  const [relateSearchItems, setRelateSearchItems] = useState<RelatedSearchResponse>();
  const { params, searchParams, setParams } = useParamsHandler();
  const logger = useLogger();
  const router = useRouter();
  const { backgroundRef } = useOutsideClick({ onOutsideClick: onClose });
  useEscapeKeyDown({ onEscape: onClose });
  // 진입 때 준 자동 포커스는 기록하지 않고, 그 상태에서 처음 누르거나 입력할 때 기록한다
  const hasPendingAutoFocusLog = useRef(false);
  useEffect(() => {
    hasPendingAutoFocusLog.current = true;
    storeRef.current?.focus();
  }, []);
  const debounceTimeout = useRef<null | NodeJS.Timeout>(null);
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputValue = e.target.value.trim();
    if (debounceTimeout.current) clearTimeout(debounceTimeout.current);
    debounceTimeout.current = setTimeout(async () => {
      if (inputValue.length === 0) {
        setRelateSearchItems(undefined);

        return;
      }
      const data = await getRelateSearch(inputValue);
      setRelateSearchItems(data);
    }, 200);
  };

  const handleSearch = () => {
    const value = storeRef.current?.value ?? '';
    setParams(
      { storeName: value },
      {
        deleteBeforeParam: searchParams.get('storeName') === undefined,
        replacePage: true,
      },
    );
    onClose();
  };

  const logSearchEntry = () => {
    const currentCategoryId = Number(params.category);
    logger.actionEventClick({
      event_name: 'DA1',
      event_label: 'shop__shop_list__search__click',
      value: getCategoryLogName(categories, currentCategoryId),
    });
  };

  const logAutoFocusedEntry = () => {
    if (!hasPendingAutoFocusLog.current) return;
    hasPendingAutoFocusLog.current = false;
    logSearchEntry();
  };

  return (
    <div className={styles['search-bar-modal__background']} ref={backgroundRef}>
      <div className={styles['search-bar-modal__container']}>
        <div className={styles['input-container']}>
          <input
            ref={storeRef}
            className={styles['search-bar-modal__input']}
            defaultValue={searchParams.get('storeName') === undefined ? '' : (searchParams.get('storeName') ?? '')}
            type="text"
            name="search"
            placeholder="검색어를 입력하세요"
            autoComplete="off"
            onChange={(e) => {
              logAutoFocusedEntry();
              handleInputChange(e);
            }}
            onKeyUp={(e) => {
              if (e.key === 'Enter') {
                handleSearch();
              }
            }}
            onFocus={() => {
              if (!hasPendingAutoFocusLog.current) logSearchEntry();
            }}
            onClick={logAutoFocusedEntry}
            onBlur={() => {
              hasPendingAutoFocusLog.current = false;
            }}
          />
          <button className={styles['search-bar-modal__icon']} type="button" onClick={handleSearch}>
            <DesktopSearchIcon />
          </button>
        </div>
        <div>
          {relateSearchItems?.keywords?.map((item) => (
            <RelateSearchItem
              key={item.keyword}
              url={item.shop_id ? `/shop/${item.shop_id}` : null}
              content={item.keyword}
              onClick={() => {
                if (item.shop_id) {
                  router.navigate({ href: ROUTES.StoreDetail({ id: String(item.shop_id) }) });
                } else {
                  setParams(
                    { shopIds: item.shop_ids.toString() },
                    {
                      deleteBeforeParam: searchParams.get('shopIds') === undefined,
                      replacePage: true,
                    },
                  );
                  setParams(
                    { searchWord: item.keyword },
                    {
                      deleteBeforeParam: searchParams.get('searchWord') === undefined,
                      replacePage: true,
                    },
                  );
                  setParams(
                    { category: '1' },
                    {
                      deleteBeforeParam: false,
                      replacePage: true,
                    },
                  );
                  if (storeRef.current) {
                    storeRef.current.value = '';
                    setRelateSearchItems(undefined);
                  }
                }
                onClose();
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
