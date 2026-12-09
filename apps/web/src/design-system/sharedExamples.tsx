import { useState } from 'react';
import { createRootRoute, createRouter, RouterContextProvider } from '@tanstack/react-router';

import LogoAsset from 'assets/svg/common/bbico-icon.svg?url';
import SearchIcon from 'assets/svg/common/purple-search.svg';
import BottomModal, { BottomModalContent, BottomModalFooter, BottomModalHeader } from 'components/ui/BottomModal';
import Button from 'components/ui/Button';
import { ChatMessageList } from 'components/ui/Chat';
import DatePicker, { DatePickerTrigger } from 'components/ui/DatePicker';
import DatePickerModal from 'components/ui/DatePickerModal';
import IconBox from 'components/ui/IconBox';
import Image from 'components/ui/Image';
import KoinLogo from 'components/ui/KoinLogo';
import PageHeader from 'components/ui/PageHeader';
import SearchBar from 'components/ui/SearchBar';
import SearchEmptyState from 'components/ui/SearchEmptyState';
import { Selector } from 'components/ui/Selector';

import type { Example } from './examples';
import styles from './Catalog.module.css';

export interface DocumentedExample extends Example {
  importCode: string;
  usage: string;
  states: string;
  props: ReadonlyArray<readonly [name: string, contract: string]>;
}

const router = createRouter({ routeTree: createRootRoute() });
const campusOptions = [
  { label: '1캠퍼스', value: '1' },
  { label: '2캠퍼스', value: '2' },
];

function SearchExample() {
  const [value, setValue] = useState('');
  const [submitted, setSubmitted] = useState('');

  return (
    <div className={styles.catalog__sample}>
      <SearchBar label="공지 검색어" value={value} onChange={setValue} onSearch={() => setSubmitted(value.trim())} />
      {submitted && <p role="status">‘{submitted}’ 검색</p>}
    </div>
  );
}

function DateExample({ modal = false }: { modal?: boolean }) {
  const [date, setDate] = useState<Date | null>(null);
  const [open, setOpen] = useState(false);

  return (
    <div className={styles['catalog__date-field']}>
      <span>일정 날짜</span>
      {modal ? (
        <>
          <DatePickerTrigger date={date} aria-expanded={open} onClick={() => setOpen(true)} />
          {open && <DatePickerModal selectedDate={date} onChange={setDate} onClose={() => setOpen(false)} />}
        </>
      ) : (
        <DatePicker selectedDate={date} onChange={setDate} />
      )}
    </div>
  );
}

function HeaderExample() {
  const [title, setTitle] = useState('공지 상세');

  return (
    <div className={styles.catalog__sample}>
      <RouterContextProvider router={router}>
        <PageHeader
          title={title}
          onBack={() => setTitle('공지사항')}
          rightAction={
            <Button size="sm" onClick={() => setTitle('공지 상세')}>
              상세
            </Button>
          }
        />
      </RouterContextProvider>
    </div>
  );
}

function SelectorExample() {
  const [value, setValue] = useState<string | null>(null);

  return (
    <div className={styles.catalog__sample}>
      <Selector
        options={campusOptions}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="캠퍼스 선택"
      />
    </div>
  );
}

function BottomModalExample() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <Button kind="primary-outline" size="xs" onClick={() => setOpen(true)}>
        하단 모달 열기
      </Button>
      <BottomModal isOpen={open} onClose={close} aria-label="이용 안내">
        <BottomModalHeader>이용 안내</BottomModalHeader>
        <BottomModalContent>현재 페이지를 벗어나지 않고 내용을 확인할 수 있어요.</BottomModalContent>
        <BottomModalFooter>
          <Button kind="primary-filled" size="xs" onClick={close}>
            닫기
          </Button>
        </BottomModalFooter>
      </BottomModal>
    </>
  );
}

const dialogue = [
  {
    key: 'today',
    dateLabel: '6월 15일',
    messages: [
      {
        key: 'hello',
        senderId: 1,
        senderName: '팀원',
        content: '오늘 회의는 어디서 하나요?',
        isMine: false,
        isImage: false,
        timeLabel: '14:10',
      },
      { key: 'reply', senderId: 2, content: '학생회관에서 만나요.', isMine: true, isImage: false, timeLabel: '14:11' },
    ],
  },
];

export const sharedExamples = [
  {
    id: 'search-bar',
    name: 'Search Bar',
    category: '입력',
    description: '키워드를 입력하고 검색을 실행해요.',
    usage: '공지사항이나 상점 목록에 검색어를 입력할 때 쓰세요.',
    states: '검색어는 화면에서 관리해요. 검색 버튼 또는 Enter 키로 실행하고, 한글을 조합하는 중에는 실행하지 않아요.',
    props: [
      ['value · onChange', '현재 검색어와 변경 함수.'],
      ['label', '필수. 검색 필드의 이름.'],
      ['onSearch', '검색 실행 함수.'],
    ],
    importCode: "import SearchBar from 'components/ui/SearchBar';",
    code: '<SearchBar label="공지 검색어" value={query} onChange={setQuery} onSearch={search} />',
    preview: <SearchExample />,
  },
  {
    id: 'page-header',
    name: 'Page Header',
    category: '탐색',
    description: '현재 화면의 제목과 뒤로 가기 버튼을 제공해요.',
    usage: '코인 웹 상세 화면의 상단에 쓰세요.',
    states:
      '뒤로 가기와 오른쪽 행동을 분리하세요. onBack을 생략하면 코인 웹 라우터에서 이전 화면 또는 기본 화면으로 이동해요.',
    props: [
      ['title', '화면 제목.'],
      ['onBack', '뒤로 가기를 직접 처리할 때 지정.'],
      ['rightAction', '선택 오른쪽 행동.'],
    ],
    importCode: "import PageHeader from 'components/ui/PageHeader';",
    code: '<PageHeader title="공지 상세" onBack={goToList} />',
    preview: <HeaderExample />,
  },
  {
    id: 'date-picker',
    name: 'Date Picker',
    category: '입력',
    description: '입력 버튼 아래에서 날짜를 골라요.',
    usage: '짧은 입력 흐름에서 연월을 이동하고 하루를 고를 때 쓰세요.',
    states:
      '선택 전에는 안내 문구를 표시해요. 오늘은 연한 보라색, 선택한 날은 진한 보라색으로 구분돼요. 방향 키와 Page Up, Page Down으로 이동하고 Enter 키로 선택하세요.',
    props: [
      ['selectedDate', '선택한 Date. 날짜가 없으면 null.'],
      ['onChange', '고른 Date를 받는 함수.'],
      ['renderTrigger', '토글 함수를 받는 선택 트리거.'],
      ['placeholder', '선택 전 버튼에 표시할 안내 문구.'],
    ],
    importCode: "import DatePicker from 'components/ui/DatePicker';",
    code: '<DatePicker selectedDate={date} onChange={setDate} />',
    preview: <DateExample />,
  },
  {
    id: 'date-picker-modal',
    name: 'Date Picker Modal',
    category: '오버레이',
    description: '현재 화면 위에서 날짜를 골라요.',
    usage: '날짜를 고르는 동안 기존 화면의 내용을 가려야 할 때 쓰세요.',
    states: '날짜를 고르거나 닫기 버튼, Escape 키, 배경 클릭으로 닫아요. 닫으면 이전에 초점이 있던 버튼으로 돌아가요.',
    props: [
      ['selectedDate · onChange', '선택한 날짜 또는 null, 날짜 변경 함수.'],
      ['onClose', '닫기 요청을 받는 함수.'],
    ],
    importCode:
      "import { DatePickerTrigger } from 'components/ui/DatePicker';\nimport DatePickerModal from 'components/ui/DatePickerModal';",
    code: '<DatePickerTrigger date={date} onClick={openCalendar} />\n{open && <DatePickerModal selectedDate={date} onChange={setDate} onClose={close} />}',
    preview: <DateExample modal />,
  },
  {
    id: 'selector',
    name: 'Selector',
    category: '입력',
    description: '기존 웹 폼에서 목록의 값을 하나 골라요.',
    usage:
      'Selector를 쓰는 기존 화면과 모양이나 이벤트 형식을 맞춰야 할 때 쓰세요. 새 화면의 키보드 선택 목록에는 Dropdown을 우선하세요.',
    states: '값이 없으면 안내 문구를 보여 주고, 선택하거나 바깥을 누르면 목록을 닫아요.',
    props: [
      ['options', 'label과 value가 있는 선택지.'],
      ['value · onChange', '현재 값과 target.value를 받는 변경 함수.'],
    ],
    importCode: "import { Selector } from 'components/ui/Selector';",
    code: '<Selector options={options} value={value} onChange={({ target }) => setValue(target.value)} />',
    preview: <SelectorExample />,
  },
  {
    id: 'bottom-modal',
    name: 'Bottom Modal',
    category: '오버레이',
    description: '하단 모달의 머리, 본문, 바닥을 조합해요.',
    usage:
      '머리와 버튼 배치를 직접 구성할 때 쓰세요. 표준 제목과 버튼, 초점 관리가 필요하면 Bottom Sheet를 사용하세요.',
    states: '눈에 보이는 닫기 버튼과 접근 가능한 이름을 제공하세요. onClose에서 열림 상태를 바꾸세요.',
    props: [
      ['isOpen · onClose', '열림 상태와 닫기 함수.'],
      ['children', '머리, 본문, 바닥 구성.'],
    ],
    importCode: "import BottomModal, { BottomModalContent } from 'components/ui/BottomModal';",
    code: '<BottomModal isOpen={open} onClose={close} aria-label="이용 안내">\n  <BottomModalContent>{content}</BottomModalContent>\n</BottomModal>',
    preview: <BottomModalExample />,
  },
  {
    id: 'search-empty-state',
    name: 'Search Empty State',
    category: '피드백',
    description: '검색 결과가 없을 때 쓰는 안내예요.',
    usage: '사용자가 검색을 완료했지만 결과가 없을 때 쓰세요.',
    states: '조회 중이나 오류와 구분하세요. 필요하면 화면에서 검색어 변경 방법을 안내하세요.',
    props: [
      ['id', '외부 요소가 참조할 때 지정.'],
      ['className', '배치 클래스.'],
    ],
    importCode: "import SearchEmptyState from 'components/ui/SearchEmptyState';",
    code: '{searched && results.length === 0 && <SearchEmptyState />}',
    preview: <SearchEmptyState />,
  },
  {
    id: 'icon-box',
    name: 'Icon Box',
    category: '표시',
    description: '아이콘을 작은 배경 영역 안에 표시해요.',
    usage: '목록이나 카드의 장식 아이콘을 배경과 묶을 때 쓰세요.',
    states:
      '클릭할 수 있는 요소가 아니에요. 장식 아이콘은 보조 기술에서 숨기고, 뜻이 있다면 바깥에서 이름을 제공하세요.',
    props: [
      ['children', '표시할 아이콘.'],
      ['className', '배치 클래스.'],
    ],
    importCode: "import IconBox from 'components/ui/IconBox';",
    code: '<IconBox><SearchIcon aria-hidden /></IconBox>',
    preview: (
      <IconBox>
        <SearchIcon aria-hidden />
      </IconBox>
    ),
  },
  {
    id: 'image',
    name: 'Image',
    category: '표시',
    description: '이미지를 원본 비율에 맞춰 표시해요.',
    usage: '코인 웹에서 이미지 크기에 맞는 소스를 제공할 때 쓰세요.',
    states: '정보가 있는 이미지에는 alt를 적으세요. 로컬 SVG나 업로드 미리보기는 이미지 API를 호출하지 않아요.',
    props: [
      ['src · alt', '이미지 주소와 대체 텍스트.'],
      ['sizes', '뷰포트별 표시 너비.'],
      ['fill', '부모 영역을 채울 때 사용.'],
    ],
    importCode: "import Image from 'components/ui/Image';",
    code: '<Image src={illustration} alt="비코" />',
    preview: <Image src={LogoAsset} alt="비코" className={styles.catalog__image} />,
  },
  {
    id: 'koin-logo',
    name: 'KOIN Logo',
    category: '표시',
    description: '코인 로고의 기본형과 중립색을 보여 줘요.',
    usage: '브랜드 표시가 필요한 앱 머리글이나 하단에 쓰세요.',
    states: '로고는 KOIN으로 읽혀요. 홈으로 보내려면 링크로 감싸세요.',
    props: [['muted', '중립색 로고 표시.']],
    importCode: "import KoinLogo from 'components/ui/KoinLogo';",
    code: '<KoinLogo />',
    preview: (
      <>
        <KoinLogo />
        <KoinLogo muted />
      </>
    ),
  },
  {
    id: 'chat',
    name: 'Chat',
    category: '표시',
    description: '보낸 메시지와 받은 메시지를 날짜별로 보여 줘요.',
    usage: '쪽지함이나 대화 화면을 구성할 때 대화 목록, 메시지 목록, 입력 영역을 나누어 쓰세요.',
    states: '메시지 내용과 시간은 호출자가 전달해요. 이 예제는 서버에 메시지를 보내거나 번역을 요청하지 않아요.',
    props: [
      ['ChatMessageList: groups', '날짜와 메시지 목록을 가진 그룹.'],
      ['ChatRoomList: items', '방 주소, 제목, 미리보기 목록.'],
      ['ChatMessageInput: value · onSend', '현재 입력과 전송 요청 함수.'],
    ],
    importCode: "import { ChatMessageList } from 'components/ui/Chat';",
    code: '<ChatMessageList groups={groups} />',
    preview: (
      <div className={styles.catalog__sample}>
        <ChatMessageList groups={dialogue} />
      </div>
    ),
  },
] as const satisfies readonly DocumentedExample[];
