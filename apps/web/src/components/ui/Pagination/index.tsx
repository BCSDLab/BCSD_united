import { useState, type HTMLAttributes } from 'react';
import { cn } from '@bcsdlab/utils';

import styles from './Pagination.module.scss';

// Figma `Pagination`: 이전·다음 사이에 페이지 번호를 3·5·7개 보여 주고, 현재 페이지가 가운데 오도록 범위를 옮긴다.
interface PaginationProps extends Omit<HTMLAttributes<HTMLElement>, 'onChange'> {
  totalPages: number;
  page?: number;
  defaultPage?: number;
  onPageChange?: (page: number) => void;
  visiblePages?: 3 | 5 | 7;
  disabled?: boolean;
  previousLabel?: string;
  nextLabel?: string;
}

export default function Pagination({
  totalPages,
  page,
  defaultPage = 1,
  onPageChange,
  visiblePages = 5,
  disabled = false,
  previousLabel = '이전',
  nextLabel = '다음',
  className,
  'aria-label': ariaLabel = '페이지 이동',
  ...rest
}: PaginationProps) {
  const [uncontrolledPage, setUncontrolledPage] = useState(defaultPage);
  const lastPage = Math.max(1, totalPages);
  const currentPage = Math.min(Math.max(page ?? uncontrolledPage, 1), lastPage);

  const pageCount = Math.min(visiblePages, lastPage);
  const firstVisiblePage = Math.min(Math.max(currentPage - Math.floor(visiblePages / 2), 1), lastPage - pageCount + 1);
  const pages = Array.from({ length: pageCount }, (_, index) => firstVisiblePage + index);

  const goTo = (nextPage: number) => {
    if (disabled || nextPage === currentPage || nextPage < 1 || nextPage > lastPage) return;
    if (page === undefined) setUncontrolledPage(nextPage);
    onPageChange?.(nextPage);
  };

  return (
    <nav
      aria-label={ariaLabel}
      className={cn({
        [styles.pagination]: true,
        [className ?? '']: !!className,
      })}
      {...rest}
    >
      <button
        type="button"
        className={styles.pagination__nav}
        disabled={disabled || currentPage <= 1}
        onClick={() => goTo(currentPage - 1)}
      >
        {previousLabel}
      </button>
      <ol className={styles.pagination__pages}>
        {pages.map((pageNumber) => {
          const isActive = pageNumber === currentPage;

          return (
            <li key={pageNumber}>
              <button
                type="button"
                aria-label={`${pageNumber}페이지`}
                aria-current={isActive ? 'page' : undefined}
                disabled={disabled}
                className={cn({
                  [styles.pagination__page]: true,
                  [styles['pagination__page--active']]: isActive,
                })}
                onClick={() => goTo(pageNumber)}
              >
                {pageNumber}
              </button>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        className={styles.pagination__nav}
        disabled={disabled || currentPage >= lastPage}
        onClick={() => goTo(currentPage + 1)}
      >
        {nextLabel}
      </button>
    </nav>
  );
}
