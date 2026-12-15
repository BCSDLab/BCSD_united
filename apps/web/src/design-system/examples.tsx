import { useId, useState } from 'react';
import type { ReactNode } from 'react';

import Badge from 'components/ui/Badge';
import BottomSheet from 'components/ui/BottomSheet';
import Button from 'components/ui/Button';
import Checkbox from 'components/ui/Checkbox';
import ConfirmModal from 'components/ui/ConfirmModal';
import Dropdown from 'components/ui/Dropdown';
import KeywordInput from 'components/ui/KeywordInput';
import NumericSpinner from 'components/ui/NumericSpinner';
import Pagination from 'components/ui/Pagination';
import Radio, { RadioGroup } from 'components/ui/Radio';
import Result from 'components/ui/Result';
import Stepper from 'components/ui/Stepper';
import Switch from 'components/ui/Switch';
import Tabs from 'components/ui/Tabs';
import TextField from 'components/ui/TextField';
import Toast from 'components/ui/Toast';
import Tooltip from 'components/ui/Tooltip';

import styles from './Catalog.module.css';

export type Category = '입력' | '탐색' | '피드백' | '오버레이' | '표시';

export interface Example {
  name: string;
  id: string;
  category: Category;
  description: string;
  code: string;
  preview: ReactNode;
}

const diningOptions = [
  { value: 'breakfast', label: '아침' },
  { value: 'lunch', label: '점심' },
  { value: 'dinner', label: '저녁' },
];

function TabExample() {
  const id = useId();
  const [value, setValue] = useState('breakfast');
  const items = diningOptions.map((option) => ({ ...option, panelId: `${id}-${option.value}` }));

  return (
    <div className={styles.catalog__sample}>
      <Tabs id={id} aria-label="식단 시간" items={items} value={value} onChange={setValue} />
      {items.map((item, index) => (
        <div
          key={item.value}
          id={item.panelId}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${index}`}
          hidden={value !== item.value}
          className={styles.catalog__panel}
        >
          {item.label} 식단을 보고 있어요.
        </div>
      ))}
    </div>
  );
}

function PaginationExample() {
  const [page, setPage] = useState(1);

  return (
    <div className={styles.catalog__sample}>
      <Pagination totalPages={10} page={page} onPageChange={setPage} visiblePages={5} />
      <p className={styles.catalog__panel} role="status">
        10페이지 중 {page}페이지
      </p>
    </div>
  );
}

function KeywordExample() {
  const [keywords, setKeywords] = useState<string[]>([]);

  return (
    <div className={styles.catalog__sample}>
      <KeywordInput
        aria-label="알림 키워드"
        onAdd={(keyword) => setKeywords((previous) => (previous.includes(keyword) ? previous : [...previous, keyword]))}
      />
      {keywords.length > 0 && (
        <p className={styles.catalog__panel} role="status">
          {keywords.join(' · ')}
        </p>
      )}
    </div>
  );
}

function OverlayExample({ sheet = false }: { sheet?: boolean }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <Button kind="primary-outline" size="s" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {sheet ? '바텀 시트 열기' : '모달 열기'}
      </Button>
      {sheet ? (
        <BottomSheet
          isOpen={open}
          onClose={close}
          title="식단 시간"
          buttons="two-v1"
          primaryLabel="적용"
          onPrimary={close}
        >
          <RadioGroup aria-label="표시할 식단" defaultValue="lunch">
            {diningOptions.map((option) => (
              <Radio key={option.value} value={option.value} label={option.label} />
            ))}
          </RadioGroup>
        </BottomSheet>
      ) : (
        <ConfirmModal
          isOpen={open}
          onClose={close}
          title="변경 내용을 저장할까요?"
          description="이 예시는 실제 데이터를 수정하지 않아요."
          primaryLabel="저장"
          onPrimary={close}
        />
      )}
    </>
  );
}

function ToastExample() {
  const [visible, setVisible] = useState(false);

  return visible ? (
    <Toast icon="success" message="저장했어요." actionLabel="닫기" onAction={() => setVisible(false)} />
  ) : (
    <Button kind="primary-outline" size="s" onClick={() => setVisible(true)}>
      토스트 띄우기
    </Button>
  );
}

export const examples = [
  {
    name: 'Button',
    id: 'button',
    category: '입력',
    description: '채움, 외곽선, 텍스트, 비활성 상태를 비교해요.',
    code: '<Button kind="primary-filled" size="xs">확인</Button>',
    preview: (
      <>
        <Button kind="primary-filled" size="xs">
          확인
        </Button>
        <Button kind="primary-outline" size="xs">
          취소
        </Button>
        <Button kind="text-plain" size="xs">
          나중에
        </Button>
        <Button kind="primary-filled" size="xs" state="disabled">
          비활성
        </Button>
      </>
    ),
  },
  {
    name: 'Text Field',
    id: 'text-field',
    category: '입력',
    description: '한 줄 입력과 입력값 오류 안내를 보여줘요.',
    code: '<TextField variant="underline" title="닉네임" />',
    preview: (
      <div className={styles.catalog__sample}>
        <TextField variant="underline" title="닉네임" placeholder="닉네임을 입력해 주세요" />
        <TextField
          variant="underline"
          title="학번"
          defaultValue="123"
          state="error"
          feedback="학번을 다시 확인해 주세요."
        />
      </div>
    ),
  },
  {
    name: 'Checkbox',
    id: 'checkbox',
    category: '입력',
    description: '여러 설정을 독립적으로 선택해요.',
    code: '<Checkbox label="선택한 항목" defaultChecked />',
    preview: (
      <>
        <Checkbox label="선택한 항목" defaultChecked />
        <Checkbox label="선택할 수 없는 항목" disabled />
      </>
    ),
  },
  {
    name: 'Switch',
    id: 'switch',
    category: '입력',
    description: '설정을 즉시 켜거나 꺼요.',
    code: '<Switch aria-label="식단 알림" defaultChecked />',
    preview: (
      <>
        <label className={styles.catalog__inline} htmlFor="example-meal-alert">
          식단 알림 <Switch id="example-meal-alert" defaultChecked />
        </label>
        <label className={styles.catalog__inline} htmlFor="example-night-alert">
          야간 알림 <Switch id="example-night-alert" />
        </label>
      </>
    ),
  },
  {
    name: 'Radio',
    id: 'radio',
    category: '입력',
    description: '방향키나 클릭으로 하나만 선택해요.',
    code: '<RadioGroup aria-label="캠퍼스" defaultValue="one">\n  <Radio value="one" label="1캠퍼스" />\n  <Radio value="two" label="2캠퍼스" />\n</RadioGroup>',
    preview: (
      <RadioGroup aria-label="캠퍼스" orientation="horizontal" defaultValue="one">
        <Radio value="one" label="1캠퍼스" />
        <Radio value="two" label="2캠퍼스" />
        <Radio value="all" label="전체" disabled />
      </RadioGroup>
    ),
  },
  {
    name: 'Dropdown',
    id: 'dropdown',
    category: '입력',
    description: '접힌 목록에서 식단 시간을 선택해요.',
    code: '<Dropdown aria-label="식단 선택" options={diningOptions} />',
    preview: (
      <div className={styles.catalog__sample}>
        <Dropdown aria-label="식단 선택" options={diningOptions} placeholder="식단을 선택해 주세요" />
      </div>
    ),
  },
  {
    name: 'Keyword',
    id: 'keyword',
    category: '입력',
    description: '입력한 단어를 알림 키워드에 추가해요.',
    code: '<KeywordInput aria-label="알림 키워드" onAdd={addKeyword} />',
    preview: <KeywordExample />,
  },
  {
    name: 'Numeric Spinner',
    id: 'numeric-spinner',
    category: '입력',
    description: '범위 안에서 수량을 늘리거나 줄여요.',
    code: '<NumericSpinner min={1} max={5} defaultValue={2} />',
    preview: <NumericSpinner min={1} max={5} defaultValue={2} />,
  },
  {
    name: 'Tabs',
    id: 'tabs',
    category: '탐색',
    description: '식단 시간별 패널을 전환해요. 방향키와 Home/End를 지원해요.',
    code: '<Tabs id={id} aria-label="식단 시간" items={items} value={value} onChange={setValue} />',
    preview: <TabExample />,
  },
  {
    name: 'Pagination',
    id: 'pagination',
    category: '탐색',
    description: '번호나 이전·다음 버튼으로 목록을 이동해요.',
    code: '<Pagination totalPages={10} page={page} onPageChange={setPage} />',
    preview: <PaginationExample />,
  },
  {
    name: 'Stepper',
    id: 'stepper',
    category: '탐색',
    description: '전체 과정에서 현재 진행 단계를 알려줘요.',
    code: '<Stepper steps={["정보 입력", "인증", "완료"]} activeStep={2} />',
    preview: (
      <div className={styles.catalog__sample}>
        <Stepper steps={['정보 입력', '인증', '완료']} activeStep={2} />
      </div>
    ),
  },
  {
    name: 'Badge',
    id: 'badge',
    category: '피드백',
    description: '카테고리나 진행 상태를 짧은 라벨로 표시해요.',
    code: '<Badge color="weak-study" label="스터디" />',
    preview: (
      <>
        <Badge color="weak-study" label="스터디" />
        <Badge color="weak-project" label="프로젝트" />
        <Badge color="warning" label="마감 임박" />
        <Badge color="disabled" label="마감" />
      </>
    ),
  },
  {
    name: 'Toast',
    id: 'toast',
    category: '피드백',
    description: '현재 화면을 유지하면서 작업 결과를 알려줘요.',
    code: '<Toast icon="success" message="저장했어요." />',
    preview: <ToastExample />,
  },
  {
    name: 'Result',
    id: 'result',
    category: '피드백',
    description: '목록이 비었을 때 그 이유를 알려줘요.',
    code: '<Result title="등록된 키워드가 없어요" description="키워드를 추가해 보세요." />',
    preview: <Result title="등록된 키워드가 없어요" description="키워드를 추가해 보세요." />,
  },
  {
    name: 'Modal',
    id: 'modal',
    category: '오버레이',
    description: '실행 전에 사용자에게 다시 확인해요.',
    code: '<ConfirmModal isOpen={open} onClose={close} title="저장할까요?" primaryLabel="저장" onPrimary={save} />',
    preview: <OverlayExample />,
  },
  {
    name: 'Bottom Sheet',
    id: 'bottom-sheet',
    category: '오버레이',
    description: '모바일 화면의 하단에서 선택지를 보여줘요.',
    code: '<BottomSheet isOpen={open} onClose={close} title="식단 시간" primaryLabel="적용" onPrimary={apply}>\n  {choices}\n</BottomSheet>',
    preview: <OverlayExample sheet />,
  },
  {
    name: 'Tooltip',
    id: 'tooltip',
    category: '오버레이',
    description: '올리거나 키보드로 초점을 맞추면 설명이 보여요.',
    code: '<Tooltip content="선택한 시간에 알림을 보내요.">\n  <button type="button">알림 도움말</button>\n</Tooltip>',
    preview: (
      <Tooltip content="선택한 시간에 알림을 보내요." arrow="top">
        <Button kind="primary-outline" size="xs">
          알림 도움말
        </Button>
      </Tooltip>
    ),
  },
] as const satisfies readonly Example[];
