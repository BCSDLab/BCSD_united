import { type ChangeEvent, useState } from 'react';
import { cn } from '@bcsdlab/utils';
import { useRouter } from '@tanstack/react-router';

import { searchClub } from 'api/club';
import type { ClubSearchResponse } from 'api/club/entity';
import CloseIcon from 'assets/svg/close-icon-grey.svg';
import SearchIcon from 'assets/svg/Club/search.svg';
import RelateSearchItem from 'components/Club/ClubListPage/components/RelateSearchItem/RelateSearchItem';
import useClubLogger from 'components/Club/hooks/useClubLogger';
import ROUTES from 'static/routes';
import useLogger from 'utils/hooks/analytics/useLogger';
import { useDebounce } from 'utils/hooks/debounce/useDebounce';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useParamsHandler from 'utils/hooks/routing/useParamsHandler';

import styles from './ClubSearchContainer.module.scss';

export default function ClubSearchContainer() {
  const logger = useLogger();
  const { logClub } = useClubLogger();
  const router = useRouter();
  const isMobile = useMediaQuery();

  const { searchParams, setParams } = useParamsHandler();
  const [searchValue, setSearchValue] = useState<string>(searchParams.get('clubName') ?? '');
  const [relateSearchItems, setRelateSearchItems] = useState<ClubSearchResponse | null>(null);

  const debouncedSearch = useDebounce(async (inputValue: string) => {
    if (inputValue.length === 0) {
      setRelateSearchItems(null);

      return;
    }
    const data = await searchClub(inputValue);
    setRelateSearchItems(data);
  }, 300);

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const inputValue = e.target.value.trim();
    setSearchValue(inputValue);
    debouncedSearch(inputValue);
  };

  const handleSearch = () => {
    const value = searchValue.trim();
    logger.actionEventClick({
      team: 'CAMPUS',
      event_label: 'club_main_search',
      value,
    });
    setParams(
      { clubName: value },
      {
        deleteBeforeParam: !!searchParams.get('clubName'),
        replacePage: true,
      },
    );
    setRelateSearchItems(null);
  };

  const handleDeleteButtonClick = () => {
    if (searchValue) logClub('club__club_list__search__clear__click', '검색어 삭제');
    setSearchValue('');
    setParams(
      { clubName: '' },
      {
        deleteBeforeParam: true,
        replacePage: true,
      },
    );
    setRelateSearchItems(null);
  };

  const handleRelateSearchItemClick = (item: ClubSearchResponse['keywords'][number]) => {
    logClub('club__club_list__club_detail__search_entry__click', item.club_name);
    setParams(
      { clubName: item.club_name },
      {
        deleteBeforeParam: !!searchParams.get('clubName'),
        replacePage: true,
      },
    );
    router.navigate({
      href: ROUTES.ClubDetail({
        id: String(item.club_id),
      }),
    });
  };

  const isResultExist = !!relateSearchItems?.keywords?.length;

  return (
    <div className={styles.container}>
      <div className={styles['search-bar-container']}>
        <div
          className={cn({
            [styles['search-bar__input-wrapper']]: true,
            [styles['search-bar__input-wrapper--result-opened']]: isResultExist,
          })}
        >
          {!isMobile && <SearchIcon />}
          <input
            className={styles['search-bar']}
            value={searchValue}
            onChange={(e) => {
              handleInputChange(e);
            }}
            type="text"
            name="search"
            placeholder="검색어를 입력해주세요"
            autoComplete="off"
            onClick={() => logClub('club__club_list__search__search_input__click', '검색창')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleSearch();
              }
            }}
          />
          <button
            className={styles['search-bar__delete-button']}
            type="button"
            aria-label="검색어 삭제"
            onClick={handleDeleteButtonClick}
          >
            {!isMobile ? <CloseIcon /> : <SearchIcon />}
          </button>
        </div>
      </div>
      <div className={styles.result}>
        {relateSearchItems?.keywords.map((item) => (
          <RelateSearchItem
            key={item.club_id}
            url={item.club_id ? `/club/${item.club_id}` : ''}
            content={item.club_name}
            onClick={() => handleRelateSearchItemClick(item)}
          />
        ))}
      </div>
    </div>
  );
}
