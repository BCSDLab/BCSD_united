import { useRef, useState } from 'react';
import type { ComponentProps, MouseEvent } from 'react';

import VanIcon from 'assets/svg/common/van-icon.svg';
import Badge from 'components/ui/Badge';
import BottomNavigation from 'components/ui/BottomNavigation';
import BottomSheet from 'components/ui/BottomSheet';
import Button from 'components/ui/Button';
import Card, { CardShareAction, ListRow } from 'components/ui/Card';
import Dropdown from 'components/ui/Dropdown';
import type { DropdownOption } from 'components/ui/Dropdown';
import FloatingButton from 'components/ui/FloatingButton';
import NavigationBar from 'components/ui/NavigationBar';
import StatusBadge from 'components/ui/StatusBadge';
import TextField from 'components/ui/TextField';
import WeeklyCalendar from 'components/ui/WeeklyCalendar';

import type { DocumentedExample } from './sharedExamples';
import styles from './Catalog.module.css';

type CardVariant = NonNullable<ComponentProps<typeof Card>['variant']>;

const cardKinds = {
  shortcut: { label: '바로 가기', title: '학생 식당', description: '오늘의 식단 보기' },
  transport: {
    label: '교통',
    title: '학교 → 천안역',
    description: '터미널행 셔틀 · 약 35분',
    metadata: '다음 출발 17:30',
  },
  'store-basic': {
    label: '상점',
    title: '학교 앞 분식집',
    description: '떡볶이, 주먹밥, 김밥',
    metadata: '동문에서 도보 5분',
  },
  meal: {
    label: '식단',
    title: '오늘의 점심',
    description: '제육볶음, 쌀밥, 미역국, 양배추 샐러드',
    metadata: '학생 식당 A코너 · 11:30–13:30',
  },
  vanpool: { label: '콜밴', title: '터미널행 콜밴', description: '정문에서 18시 출발', metadata: '2명 더 모집 중' },
  recruitment: {
    label: '모집',
    title: '프론트엔드 스터디',
    description: '매주 화요일 저녁에 React로 실습해요.',
    metadata: '모집 마감 6월 26일',
  },
  applicant: {
    label: '지원자',
    title: '김코인',
    description: '목요일 저녁에 참여할 수 있어요.',
    metadata: '6월 17일 지원',
  },
  'home-store': {
    label: '홈 상점',
    title: '푸른길 카페',
    description: '아메리카노와 홈메이드 디저트',
    metadata: '별점 4.8 · 리뷰 64개',
  },
} satisfies Record<CardVariant, { label: string; title: string; description: string; metadata?: string }>;

function CardExample() {
  const [variant, setVariant] = useState<CardVariant>('meal');
  const [shared, setShared] = useState(false);
  const specimen = cardKinds[variant];
  const metadata = 'metadata' in specimen ? specimen.metadata : undefined;

  return (
    <div className={`${styles.catalog__sample} ${styles['catalog__mobile-specimen']}`}>
      <label className={styles['catalog__fixture-control']}>
        카드 유형{' '}
        <select
          value={variant}
          onChange={(event) => {
            setVariant(event.target.value as CardVariant);
            setShared(false);
          }}
        >
          {Object.entries(cardKinds).map(([kind, { label }]) => (
            <option key={kind} value={kind}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <Card
        variant={variant}
        title={specimen.title}
        description={specimen.description}
        metadata={metadata}
        badge={variant === 'meal' ? <Badge color="weak-study" size="small" label="점심" /> : undefined}
        actions={variant === 'meal' ? <CardShareAction onShare={() => setShared(true)} /> : undefined}
      />
      {shared && <p role="status">공유 동작을 확인했어요.</p>}
    </div>
  );
}

const boardItems = {
  write: [
    '학생회관에서 주운 검은색 지갑',
    '도서관에서 분실한 학생증',
    '체육관에 두고 간 물병',
    '정문 정류장에 떨어진 이어폰',
    '공학관 강의실에 남은 우산',
    '실습실에서 찾은 열쇠',
    '셔틀버스에 두고 내린 가방',
  ],
  recruit: [
    '프론트엔드 스터디 팀원 모집',
    '토요일 배드민턴 모임',
    '도서관 독서 모임',
    '교내 지도 프로젝트 팀원 모집',
    '저녁 러닝 모임',
    '캠퍼스 사진 동아리',
    '알고리즘 대회 준비 모임',
  ],
};

function FloatingExample() {
  const scrollArea = useRef<HTMLDivElement>(null);
  const [action, setAction] = useState<'write' | 'recruit'>('write');
  const [composer, setComposer] = useState<'글쓰기' | '모집하기' | null>(null);
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState('');

  return (
    <div className={`${styles.catalog__sample} ${styles['catalog__mobile-specimen']}`}>
      <label className={styles['catalog__fixture-control']}>
        화면
        <select value={action} onChange={(event) => setAction(event.target.value === 'recruit' ? 'recruit' : 'write')}>
          <option value="write">분실물 게시판</option>
          <option value="recruit">모집 게시판</option>
        </select>
      </label>
      <div className={styles.catalog__specimen}>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 키보드로 예제 목록을 스크롤할 수 있어야 한다. */}
        <div ref={scrollArea} className={styles.catalog__scroll} tabIndex={0} role="region" aria-label="예제 게시판">
          <ul>
            {boardItems[action].map((title) => (
              <li key={title}>{title}</li>
            ))}
          </ul>
        </div>
        <div className={styles['catalog__specimen-actions']}>
          <FloatingButton
            variant="scroll-top"
            onClick={() => scrollArea.current?.scrollTo({ top: 0, behavior: 'instant' })}
          />
          <FloatingButton variant={action} onClick={() => setComposer(action === 'write' ? '글쓰기' : '모집하기')} />
        </div>
      </div>
      {saved && <p role="status">{saved}</p>}
      <BottomSheet
        isOpen={composer !== null}
        title={composer}
        onClose={() => setComposer(null)}
        primaryLabel="작성 완료"
        primaryDisabled={!message.trim()}
        onPrimary={() => {
          setSaved(`${composer}: ${message.trim()}`);
          setComposer(null);
          setMessage('');
        }}
      >
        <TextField
          variant="underline"
          title="제목"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
      </BottomSheet>
    </div>
  );
}

function NavigationExample() {
  const [action, setAction] = useState('상세 화면');

  return (
    <div className={styles.catalog__sample}>
      <NavigationBar variant="main" title="코인" headingLevel={4} />
      <NavigationBar
        variant="back"
        title="공지사항"
        headingLevel={4}
        back={{ onClick: () => setAction('공지 목록으로 돌아갔어요.') }}
      />
      <NavigationBar
        variant="back-action"
        title="내가 쓴 모집 글"
        headingLevel={4}
        back={{ onClick: () => setAction('모집 목록으로 돌아갔어요.') }}
        action={{ label: '수정', onClick: () => setAction('수정 버튼을 눌렀어요.') }}
      />
      <p role="status">{action}</p>
    </div>
  );
}

const tabLabels = { home: '홈', category: '카테고리', board: '게시판', profile: '내 정보' } as const;
type Destination = keyof typeof tabLabels;

function BottomNavigationExample() {
  const [tab, setTab] = useState<Destination>('home');

  const route = (key: Destination) => ({
    href: `#example-${key}`,
    label: tabLabels[key],
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      setTab(key);
    },
  });

  return (
    <div className={styles.catalog__sample}>
      <p role="status">{tabLabels[tab]} 화면</p>
      <BottomNavigation
        routes={{ home: route('home'), category: route('category'), board: route('board'), profile: route('profile') }}
        activeTab={tab}
        label="코인 예제 탐색"
      />
    </div>
  );
}

const sampleWeek = [
  { date: '2026-06-15' },
  { date: '2026-06-16' },
  { date: '2026-06-17' },
  { date: '2026-06-18' },
  { date: '2026-06-19' },
  { date: '2026-06-20', disabled: true },
  { date: '2026-06-21', disabled: true },
];

function WeeklyCalendarExample() {
  const [value, setValue] = useState('2026-06-17');

  return (
    <div className={styles.catalog__sample}>
      <WeeklyCalendar days={sampleWeek} value={value} today="2026-06-16" onValueChange={setValue} label="식단 날짜" />
      <p role="status">선택한 날짜: {value}</p>
    </div>
  );
}

function ButtonVariantExample() {
  const [action, setAction] = useState('');

  return (
    <div className={styles.catalog__sample}>
      <div className={styles['catalog__variant-grid']}>
        <div>
          <span>면허</span>
          <Button
            kind="icon-license"
            aria-label="면허 확인"
            startIcon={
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="M7 10h3m-3 4h10m-3-4h3" />
              </svg>
            }
            onClick={() => setAction('면허 확인')}
          />
        </div>
        <div>
          <span>콜밴 기본</span>
          <Button kind="icon-van-plain" aria-label="콜밴" startIcon={<VanIcon />} onClick={() => setAction('콜밴')} />
        </div>
        <div>
          <span>콜밴 외곽선</span>
          <Button
            kind="icon-van-outline"
            aria-label="콜밴 예약"
            startIcon={<VanIcon />}
            onClick={() => setAction('콜밴 예약')}
          />
        </div>
        <div>
          <span>콜밴 비활성</span>
          <Button kind="icon-van-outline" aria-label="콜밴 이용 불가" startIcon={<VanIcon />} state="disabled" />
        </div>
        <div>
          <span>글쓰기</span>
          <Button kind="write" onClick={() => setAction('글쓰기')} />
        </div>
        <div>
          <span>끝 화살표</span>
          <Button kind="text-trailing-arrow" onClick={() => setAction('자세히 보기')}>
            자세히 보기
          </Button>
        </div>
      </div>
      {action && <p role="status">{action} 버튼을 눌렀어요.</p>}
    </div>
  );
}

const groupedOptions = [
  { label: '분류 없음', value: 'all' },
  { label: '주간 알고리즘 모임', value: 'algo', kind: 'study' },
  { label: '교내 지도 프로젝트', value: 'map', kind: 'project' },
  { label: '기타 활동', value: 'etc', kind: 'other', disabled: true },
] satisfies readonly DropdownOption[];

export const newExamples = [
  {
    id: 'dropdown-items',
    name: 'Dropdown 항목',
    category: '입력',
    description: '일반, 스터디, 프로젝트, 기타 선택지를 표시해요.',
    usage: '모집 목록처럼 선택지의 종류도 알아야 할 때 항목에 분류를 붙이세요.',
    states:
      '분류는 항목의 이름과 별도로 표시해요. 고를 수 없는 항목에는 disabled를 주세요. 목록의 선택과 키보드 탐색은 Dropdown이 관리해요.',
    props: [
      ['label · value', '항목에 표시할 이름과 선택 값.'],
      ['kind', 'study, project, other. 분류가 없으면 생략.'],
      ['disabled', '고를 수 없는 항목.'],
    ],
    importCode: "import Dropdown from 'components/ui/Dropdown';",
    code: '<Dropdown aria-label=\"모집 분류\" options={[{ label: \"알고리즘 모임\", value: \"algo\", kind: \"study\" }]} />',
    preview: (
      <div className={styles.catalog__sample}>
        <Dropdown aria-label="모집 분류" options={groupedOptions} placeholder="모집 유형을 골라 주세요" />
      </div>
    ),
  },
  {
    id: 'card',
    name: 'Card',
    category: '표시',
    description: '식단, 상점, 교통 등 한 항목의 정보와 행동을 묶어요.',
    usage: '식단, 교통, 상점, 모집의 제목과 내용을 묶어 보여 줄 때 쓰세요.',
    states:
      '카드 제목만 링크가 되고 공유는 별도의 버튼으로 남아요. 텍스트의 길이와 부모의 너비에 따라 카드가 늘어나요.',
    props: [
      ['variant', 'shortcut, transport, store-basic, meal, vanpool, recruitment, applicant, home-store.'],
      ['title · href', '제목과 선택 상세 주소.'],
      ['media · badge · metadata · actions', '필요한 내용과 행동을 넣는 자리.'],
    ],
    importCode: "import Card, { CardShareAction } from 'components/ui/Card';",
    code: '<Card variant="meal" title="오늘의 점심" actions={<CardShareAction onShare={shareMeal} />} />',
    preview: <CardExample />,
  },
  {
    id: 'list-row',
    name: 'List Row',
    category: '표시',
    description: '공지사항과 분실물 목록의 한 행을 표시해요.',
    usage: '이어지는 공지사항 또는 분실물 항목을 목록으로 표시할 때 쓰세요.',
    states: 'ul이나 ol 안에 넣어요. 링크가 필요한 경우 href를 주고, 부가 행동은 actions로 전달하세요.',
    props: [
      ['variant', 'notice 또는 lost-item.'],
      ['title · href', '제목과 선택 상세 주소.'],
      ['badge · metadata · actions', '상태, 메타 정보, 보조 행동.'],
    ],
    importCode: "import { ListRow } from 'components/ui/Card';",
    code: '<ul>\n  <ListRow variant="notice" title="학생 식당 운영 시간 변경" />\n</ul>',
    preview: (
      <ul className={styles.catalog__feed}>
        <ListRow
          variant="notice"
          title="여름학기 학생 식당 운영 시간 안내"
          metadata="학생지원팀 · 6월 18일"
          badge={<span className={styles['catalog__notice-label']}>학사</span>}
        />
        <ListRow
          variant="lost-item"
          title="학생회관에 보관 중인 검은색 카드 지갑"
          metadata="학생회관 1층 · 6월 18일"
          badge={<StatusBadge status="found" />}
        />
      </ul>
    ),
  },
  {
    id: 'floating-button',
    name: 'Floating Button',
    category: '탐색',
    description: '글쓰기, 모집하기, 맨 위로 이동 버튼을 제공해요.',
    usage: '목록을 스크롤하는 중에도 글을 쓰거나 모집을 시작할 수 있어야 할 때 쓰세요.',
    states:
      '버튼 배치는 화면에서 정해요. 본문이나 하단 내비게이션을 가리지 않게 두세요. 아이콘만 보여도 라벨은 읽혀요.',
    props: [
      ['variant', 'write, recruit, scroll-top.'],
      ['onClick', '실제로 실행할 함수.'],
      ['label · iconOnly', '버튼 이름과 아이콘만 표시할지 여부.'],
    ],
    importCode: "import FloatingButton from 'components/ui/FloatingButton';",
    code: '<FloatingButton variant="write" onClick={openComposer} />',
    preview: <FloatingExample />,
  },
  {
    id: 'button-variants',
    name: 'Button 변형',
    category: '입력',
    description: '면허, 콜밴, 글쓰기, 끝 화살표 변형을 사용해요.',
    usage: '면허나 콜밴 아이콘, 글쓰기, 끝에 화살표가 있는 텍스트 버튼이 필요할 때 쓰세요.',
    states:
      '아이콘만 있는 버튼에는 aria-label과 startIcon이 필요해요. 실행할 수 없는 버튼은 state="disabled"를 사용하세요.',
    props: [
      ['kind', 'icon-license, icon-van-plain, icon-van-outline, write, text-trailing-arrow.'],
      ['startIcon · aria-label', '아이콘 버튼에 필요한 SVG와 이름.'],
      ['state', '기본, 비활성 또는 음영 상태. 글쓰기는 기본과 비활성을 지원해요.'],
    ],
    importCode: "import Button from 'components/ui/Button';",
    code: '<Button kind="text-trailing-arrow" onClick={showDetails}>자세히 보기</Button>',
    preview: <ButtonVariantExample />,
  },
  {
    id: 'bottom-navigation',
    name: 'Bottom Navigation',
    category: '탐색',
    description: '홈, 카테고리, 게시판, 내 정보로 이동해요.',
    usage: '코인 앱의 최상위 목적지를 연결할 때 쓰세요. 같은 화면의 내용 전환은 Tabs를 쓰세요.',
    states: '현재 경로 하나에만 aria-current가 붙어요. 하단 안전 영역을 확보하고, 액션 버튼과 겹치지 않게 배치하세요.',
    props: [
      ['routes', 'home, category, board, profile의 href와 선택 라벨.'],
      ['activeTab', '현재 목적지 키.'],
      ['label', '탐색 영역 이름.'],
    ],
    importCode: "import BottomNavigation from 'components/ui/BottomNavigation';",
    code: '<BottomNavigation routes={routes} activeTab="home" />',
    preview: <BottomNavigationExample />,
  },
  {
    id: 'navigation-bar',
    name: 'Navigation Bar',
    category: '탐색',
    description: '화면 이름과 뒤로 가기, 보조 행동을 표시해요.',
    usage: '메인 화면, 상세 화면, 오른쪽에 행동 버튼이 있는 화면의 상단에 쓰세요.',
    states:
      '뒤로 가기와 보조 행동에는 주소 또는 클릭 함수를 주세요. 제목이 길면 좁은 폭에서도 양쪽 행동에 닿을 수 있어야 해요.',
    props: [
      ['variant · title', 'main, back, back-action 중 하나와 제목.'],
      ['back', '뒤로 갈 주소 또는 함수.'],
      ['action', '보조 행동의 이름과 주소 또는 함수.'],
    ],
    importCode: "import NavigationBar from 'components/ui/NavigationBar';",
    code: '<NavigationBar variant="back" title="공지사항" back={{ href: "/notice" }} />',
    preview: <NavigationExample />,
  },
  {
    id: 'weekly-calendar',
    name: 'Weekly Calendar',
    category: '입력',
    description: '주간 목록에서 날짜 하나를 골라요.',
    usage: '요일과 날짜를 함께 보여 주고, 식단이나 일정의 날짜를 하나만 고르게 할 때 쓰세요.',
    states:
      '오늘과 선택한 날짜는 별개예요. 선택할 수 없는 날은 disabled로 표시해요. 방향 키로 이전 또는 다음 날짜를 고를 수 있어요.',
    props: [
      ['days', 'date(YYYY-MM-DD)와 선택적 disabled의 목록.'],
      ['today · value', '오늘과 현재 선택 날짜.'],
      ['onValueChange', '선택한 날짜를 받는 함수.'],
    ],
    importCode: "import WeeklyCalendar from 'components/ui/WeeklyCalendar';",
    code: '<WeeklyCalendar days={week} value={date} today={today} onValueChange={setDate} />',
    preview: <WeeklyCalendarExample />,
  },
  {
    id: 'status-badge',
    name: 'Status Badge',
    category: '피드백',
    description: '분실물 게시물의 상태를 글자와 색으로 표시해요.',
    usage: '분실물 게시물에서 찾는 중인지 찾았는지 구분할 때 쓰세요.',
    states: '색만으로 구분하지 않아요. 상태를 바꾸는 동작은 별도 버튼을 사용하세요.',
    props: [
      ['status', 'loss 또는 found.'],
      ['label', '기본 상태 이름을 바꾸고 싶을 때 지정.'],
    ],
    importCode: "import StatusBadge from 'components/ui/StatusBadge';",
    code: '<StatusBadge status="found" />',
    preview: (
      <>
        <StatusBadge status="loss" />
        <StatusBadge status="found" />
      </>
    ),
  },
] as const satisfies readonly DocumentedExample[];
