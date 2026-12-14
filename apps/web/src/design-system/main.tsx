import { lazy, Suspense, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';

import BbicoIcon from 'assets/svg/common/bbico-icon.svg';
import Badge from 'components/ui/Badge';
import Button from 'components/ui/Button';
import ConfirmModal from 'components/ui/ConfirmModal';
import Stepper from 'components/ui/Stepper';
import Switch from 'components/ui/Switch';
import Toast from 'components/ui/Toast';

import { catalogCategories, catalogEntries } from './catalog';
import ComponentDocs from './ComponentDocs';
import type { Category } from './examples';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import styles from './Catalog.module.css';

const TokenCatalog = lazy(() => import('./TokenCatalog'));

const categories = ['전체', ...catalogCategories] as const;
const views = [
  { id: 'components', label: '컴포넌트' },
  { id: 'docs', label: '문서' },
  { id: 'patterns', label: '화면 흐름' },
  { id: 'tokens', label: '토큰' },
] as const;

function subscribeToView(change: () => void) {
  window.addEventListener('hashchange', change);

  return () => window.removeEventListener('hashchange', change);
}

function currentView() {
  const hash = window.location.hash.slice(1);
  if (hash.startsWith('docs/')) return hash;

  return views.find(({ id }) => id === hash)?.id ?? 'components';
}

function SettingsPattern({ hidden }: { hidden: boolean }) {
  const [enabled, setEnabled] = useState(true);
  const [saved, setSaved] = useState(true);
  const [open, setOpen] = useState(false);
  const [showToast, setShowToast] = useState(false);
  let activeStep = 1;
  if (open) activeStep = 2;
  if (showToast) activeStep = 3;

  return (
    <section id="patterns" className={styles.catalog__section} aria-labelledby="patterns-title" hidden={hidden}>
      <h2 id="patterns-title">화면 흐름</h2>
      <p>식단 알림 설정을 바꿔 보고 저장해 보세요. 실제 데이터는 변경되지 않아요.</p>
      <div className={styles.catalog__pattern}>
        <div className={styles.catalog__phone}>
          <div className={styles.catalog__heading}>
            <h3>알림 설정</h3>
            <Badge color={saved ? 'default' : 'disabled'} label={saved ? '켜짐' : '꺼짐'} size="small" />
          </div>
          <label className={styles.catalog__setting} htmlFor="pattern-meal-alert">
            <span>
              식단 알림 <small>등록된 식단 소식을 받아요.</small>
            </span>
            <Switch
              id="pattern-meal-alert"
              checked={enabled}
              onChange={(event) => {
                setEnabled(event.target.checked);
                setShowToast(false);
              }}
            />
          </label>
          <Button
            kind="primary-filled"
            size="xs"
            fullWidth
            state={enabled === saved ? 'disabled' : 'default'}
            onClick={() => setOpen(true)}
          >
            설정 저장
          </Button>
          {showToast && (
            <div className={styles.catalog__saved}>
              <Toast icon="success" message="알림 설정을 저장했어요." />
            </div>
          )}
          <ConfirmModal
            isOpen={!hidden && open}
            onClose={() => setOpen(false)}
            title="알림 설정을 저장할까요?"
            primaryLabel="저장"
            onPrimary={() => {
              setSaved(enabled);
              setOpen(false);
              setShowToast(true);
            }}
          />
        </div>
        <div className={styles.catalog__sample}>
          <Stepper steps={['설정 변경', '저장 확인', '저장 완료']} activeStep={activeStep} />
        </div>
      </div>
    </section>
  );
}

function Catalog() {
  const view = useSyncExternalStore(subscribeToView, currentView);
  const docsId = view.startsWith('docs/') ? view.slice('docs/'.length) : null;
  const activeView = docsId === null ? view : 'docs';
  const [query, setQuery] = useState('');
  const [tokenQuery, setTokenQuery] = useState('');
  const [category, setCategory] = useState<Category | '전체'>('전체');
  const browsingTokens = view === 'tokens';
  const searchLabel = browsingTokens ? '토큰 검색' : '컴포넌트 검색';
  const search = query.trim().toLowerCase();
  const filtered = catalogEntries.filter(
    ({ category: group, name, description }) =>
      (category === '전체' || category === group) && `${name} ${description} ${group}`.toLowerCase().includes(search),
  );

  return (
    <div className={styles.catalog}>
      <header className={styles.catalog__top}>
        <h1 className={styles.catalog__logo}>
          <a href="#components">
            <BbicoIcon aria-hidden /> KOIN 디자인 시스템
          </a>
        </h1>
        <div className={styles.catalog__search}>
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            aria-hidden="true"
          >
            <circle cx="10.5" cy="10.5" r="5.5" />
            <path d="m15 15 4 4" />
          </svg>
          <input
            type="search"
            aria-label={searchLabel}
            placeholder={browsingTokens ? '토큰 이름 또는 값 검색' : searchLabel}
            value={browsingTokens ? tokenQuery : query}
            onChange={(event) => {
              if (browsingTokens) {
                setTokenQuery(event.target.value);

                return;
              }
              setQuery(event.target.value);
              if (view !== 'components') {
                setCategory('전체');
                window.location.hash = 'components';
              }
            }}
          />
        </div>
        <nav aria-label="카탈로그">
          {views.map(({ id, label }) => (
            <a key={id} href={`#${id}`} aria-current={id === activeView ? 'page' : undefined}>
              {label}
            </a>
          ))}
        </nav>
      </header>
      <main className={styles.catalog__main}>
        <section
          id="components"
          className={styles.catalog__section}
          aria-labelledby="components-title"
          hidden={view !== 'components'}
        >
          <h2 id="components-title">컴포넌트</h2>
          <div className={styles.catalog__toolbar}>
            <div className={styles.catalog__filters} role="group" aria-label="컴포넌트 종류">
              {categories.map((group) => (
                <button key={group} type="button" aria-pressed={category === group} onClick={() => setCategory(group)}>
                  {group}
                </button>
              ))}
            </div>
            <p className={styles.catalog__count} role="status">
              {filtered.length}개 컴포넌트
            </p>
          </div>
          {filtered.length === 0 ? (
            <div className={styles.catalog__empty}>
              <p>일치하는 컴포넌트가 없어요.</p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategory('전체');
                }}
              >
                검색 및 필터 초기화
              </button>
            </div>
          ) : (
            <div className={styles.catalog__grid}>
              {view === 'components' &&
                filtered.map(({ name, category: group, description, id, preview }) => (
                  <article key={id} className={styles.catalog__card}>
                    <div className={styles.catalog__preview}>{preview}</div>
                    <div className={styles['catalog__card-body']}>
                      <div className={styles.catalog__heading}>
                        <h3>{name}</h3>
                        <span className={styles.catalog__tag}>{group}</span>
                      </div>
                      <p>{description}</p>
                      <a className={styles['catalog__doc-link']} href={`#docs/${id}`} aria-label={`${name} 문서`}>
                        문서 보기 →
                      </a>
                    </div>
                  </article>
                ))}
            </div>
          )}
        </section>
        {activeView === 'docs' && <ComponentDocs id={docsId ?? ''} />}
        <SettingsPattern hidden={view !== 'patterns'} />
        {browsingTokens && (
          <Suspense fallback={<p role="status">토큰 불러오는 중…</p>}>
            <TokenCatalog query={tokenQuery} clearQuery={() => setTokenQuery('')} />
          </Suspense>
        )}
      </main>
      <footer className={styles.catalog__footer}>KOIN Design System · BCSD Lab</footer>
    </div>
  );
}

createRoot(document.getElementById('design-system')!).render(<Catalog />);
