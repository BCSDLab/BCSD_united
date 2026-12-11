import { useState } from 'react';
import type { CSSProperties } from 'react';
// eslint-disable-next-line import/no-unresolved -- Vite exposes these values from the local Sass module.
import webTokens from 'virtual:koin-design-tokens';
import type { DesignToken } from 'virtual:koin-design-tokens';

import palette from './radix-colors.json';
import catalog from './Catalog.module.css';
import styles from './TokenCatalog.module.css';

const licenseUrl = new URL('./radix-colors.LICENSE', import.meta.url).href;
const radixRoles = [
  { role: 'base', label: '기본', scale: 'gray', terms: ['기본', '중립', 'neutral'] },
  { role: 'danger', label: 'Danger', scale: 'red', terms: ['위험', '오류', 'error'] },
  { role: 'info', label: 'Info', scale: 'blue', terms: ['정보'] },
  { role: 'success', label: 'Success', scale: 'green', terms: ['성공'] },
  { role: 'warning', label: 'Warning', scale: 'amber', terms: ['주의', '경고'] },
] as const;

// 코인 대표색을 9단계에 놓고, 기존 퍼플의 바탕·테두리·텍스트용 명도를 배열한다.
const brandScale = [
  '#fdfbff',
  '#faf5ff',
  '#f5ebff',
  '#eedbff',
  '#ead3fe',
  '#ddb1fe',
  '#ce86fd',
  '#c358fc',
  '#b611f5',
  '#980ac9',
  '#7d08a4',
  '#44025e',
] as const;
const colorsByRole = [
  ...radixRoles.map(({ role, label, scale, terms }) => ({
    role,
    label,
    origin: `Radix ${scale}`,
    terms: [role, scale, ...terms],
    tokens: Object.entries(palette.scales[scale]).map(([source, value]) => ({
      name: `${role}-${source.slice(scale.length)}`,
      source,
      value,
    })),
  })),
  {
    role: 'brand',
    label: '브랜드',
    origin: 'KOIN',
    terms: ['brand', '브랜드', '코인', 'koin'],
    tokens: brandScale.map((value, index) => ({ name: `brand-${index + 1}`, source: '', value })),
  },
];
const colorCount = colorsByRole.reduce((sum, group) => sum + group.tokens.length, 0);
const paletteChrome: CSSProperties & Record<`--${string}`, string> = {
  '--token-ink': palette.scales.gray.gray12,
  '--token-subtle': palette.scales.gray.gray3,
  '--token-border': palette.scales.gray.gray7,
};
const foundationGroups = [
  { id: 'size', label: '글자 크기', prefix: 'font-size-' },
  { id: 'weight', label: '글자 굵기', prefix: 'font-weight-' },
  { id: 'radius', label: '모서리 반경', prefix: 'radius-' },
  { id: 'shadow', label: '그림자', prefix: 'shadow-' },
] as const;

type FoundationSection = (typeof foundationGroups)[number]['id'] | 'other';

function foundationSection(name: string): FoundationSection {
  return foundationGroups.find(({ prefix }) => name.startsWith(prefix))?.id ?? 'other';
}

function FoundationSample({ token, section }: { token: DesignToken; section: FoundationSection }) {
  const { value } = token;
  switch (section) {
    case 'size':
      return (
        <div className={styles.tokens__sample} aria-hidden="true" style={{ fontSize: value }}>
          가나다 Aa
        </div>
      );
    case 'weight':
      return (
        <div className={styles.tokens__sample} aria-hidden="true" style={{ fontWeight: value }}>
          가나다 Aa
        </div>
      );
    case 'radius':
      return (
        <div className={styles.tokens__sample} aria-hidden="true">
          <span style={{ borderRadius: value }} />
        </div>
      );
    case 'shadow':
      return (
        <div className={styles.tokens__sample} aria-hidden="true">
          <span style={{ boxShadow: value }} />
        </div>
      );
    default:
      return null;
  }
}

interface TokenResultsProps {
  search: string;
  clearQuery: () => void;
}

function NoResults({ clearQuery }: Pick<TokenResultsProps, 'clearQuery'>) {
  return (
    <div className={catalog.catalog__empty}>
      <p>일치하는 토큰이 없어요.</p>
      <button type="button" onClick={clearQuery}>
        검색 초기화
      </button>
    </div>
  );
}

function ColorPalette({ search, clearQuery }: TokenResultsProps) {
  const groups = colorsByRole.flatMap((group) => {
    const tokens =
      !search || group.terms.some((term) => term === search)
        ? group.tokens
        : group.tokens.filter(
            ({ name, source, value }) => name.includes(search) || source.includes(search) || value.includes(search),
          );

    return tokens.length ? [{ ...group, tokens }] : [];
  });
  const matches = groups.reduce((sum, { tokens }) => sum + tokens.length, 0);

  return (
    <>
      <p className={styles.tokens__intro}>
        상태와 기본 색상은 Radix Colors {palette.version}, 브랜드는 코인 퍼플을 기준으로 했어요.{' '}
        <a href={licenseUrl}>MIT 라이선스</a>
      </p>
      <p role="status" className={styles.tokens__count}>
        {search
          ? `검색 결과 ${matches}개 / 전체 ${colorCount}개`
          : `${colorsByRole.length}개 역할 · ${colorCount}개 색상`}
      </p>
      {groups.map(({ role, label, origin, tokens }) => (
        <section key={role} className={styles.tokens__group} aria-labelledby={`token-group-${role}`}>
          <h3 id={`token-group-${role}`}>
            {label}{' '}
            <small>
              {origin} · {tokens.length}개
            </small>
          </h3>
          {role === 'brand' && (
            <p className={styles.tokens__intro}>
              대표색은 9단계예요. 1–2는 화면 배경, 3–5는 컨트롤 배경, 6–8은 테두리, 9–10은 강조, 11–12는 글자에 쓰세요.
            </p>
          )}
          <ul className={styles.tokens__grid}>
            {tokens.map(({ name, value }) => (
              <li key={name} className={styles.tokens__tile}>
                <div className={styles.tokens__color} aria-hidden="true" style={{ backgroundColor: value }} />
                <code>{name}</code>
                <code className={styles.tokens__value}>{value}</code>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {matches === 0 && <NoResults clearQuery={clearQuery} />}
    </>
  );
}

function Foundations({ search, clearQuery }: TokenResultsProps) {
  const shown = search
    ? webTokens.filter(({ name, value }) => name.includes(search) || value.toLowerCase().includes(search))
    : webTokens;
  const groups = [...foundationGroups, { id: 'other', label: '기타 토큰' } as const];

  return (
    <>
      <p className={styles.tokens__intro}>코인 웹 코드에서 쓰는 글자, 모서리, 그림자 토큰이에요.</p>
      <p role="status" className={styles.tokens__count}>
        {search ? `검색 결과 ${shown.length}개 / 전체 ${webTokens.length}개` : `전체 ${webTokens.length}개 토큰`}
      </p>
      {groups.map(({ id, label }) => {
        const tokens = shown.filter(({ name }) => foundationSection(name) === id);
        if (!tokens.length) return null;

        return (
          <section key={id} className={styles.tokens__group} aria-labelledby={`token-group-${id}`}>
            <h3 id={`token-group-${id}`}>
              {label} <small>{tokens.length}개</small>
            </h3>
            <ul className={styles.tokens__grid}>
              {tokens.map((token) => (
                <li key={token.name} className={styles.tokens__tile}>
                  <FoundationSample token={token} section={id} />
                  <code>${token.name}</code>
                  <code className={styles.tokens__value}>{token.value}</code>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {!shown.length && <NoResults clearQuery={clearQuery} />}
    </>
  );
}

export default function TokenCatalog({ query, clearQuery }: { query: string; clearQuery: () => void }) {
  const [showColors, setShowColors] = useState(true);
  const search = query.trim().toLowerCase().replace(/^\$/, '');

  return (
    <section id="tokens" className={catalog.catalog__section} style={paletteChrome} aria-labelledby="tokens-title">
      <h2 id="tokens-title">디자인 토큰</h2>
      <div className={styles.tokens__platforms} role="group" aria-label="토큰 종류">
        <button type="button" aria-pressed={showColors} onClick={() => setShowColors(true)}>
          색상
        </button>
        <button type="button" aria-pressed={!showColors} onClick={() => setShowColors(false)}>
          글자·모서리·그림자
        </button>
      </div>
      {showColors ? (
        <ColorPalette search={search} clearQuery={clearQuery} />
      ) : (
        <Foundations search={search} clearQuery={clearQuery} />
      )}
    </section>
  );
}
