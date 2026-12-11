import { useEffect, useRef } from 'react';

import { catalogCategories, catalogEntries } from './catalog';
import type { examples } from './examples';
import styles from './Catalog.module.css';

type ExampleId = (typeof examples)[number]['id'];
type Guidance = readonly [usage: string, states: string];

const implemented = {
  button: [
    '가장 중요한 작업에는 채움 버튼을 쓰세요. 같은 그룹의 보조 작업에는 외곽선 버튼이나 텍스트 버튼을 쓰세요.',
    'kind로 버튼 모양을 고르세요. 실행할 수 없는 작업에는 state="disabled"를 사용하세요.',
  ],
  'text-field': [
    '긴 글은 여러 줄 입력을 쓰세요. 타이머가 있는 인증번호 입력에는 time, 짧은 한 줄 입력에는 underline을 쓰세요.',
    '입력 필드에 이름을 붙이세요. 오류가 나면 state="error"로 표시하고 feedback에 원인과 수정 방법을 적으세요.',
  ],
  checkbox: [
    '여러 항목을 각각 선택하고 나중에 한꺼번에 적용할 때 쓰세요. 설정을 즉시 적용할 때는 Switch를 쓰세요.',
    'label 또는 aria-label로 선택 대상을 명시하세요. checked와 onChange로 제어하거나 defaultChecked로 초기값만 설정하세요.',
  ],
  switch: [
    '설정을 하나씩 켜거나 끌 때 쓰세요. 상태가 바뀌어도 라벨은 설정 이름 그대로 두세요.',
    '외부 label과 id로 연결하거나 aria-label을 주세요. checked와 onChange로 제어하거나 defaultChecked로 초기값만 설정하세요.',
  ],
  radio: [
    '선택지를 한눈에 보여 주고 한 가지만 고르게 할 때 쓰세요.',
    'RadioGroup에 이름을 붙이세요. 고를 수 없는 항목은 disabled로 표시하세요. 방향 키로 항목을 바꿀 수 있어요.',
  ],
  dropdown: [
    '한 가지만 골라야 하지만 선택지를 항상 보여 줄 필요는 없을 때 쓰세요.',
    'aria-label로 무엇을 고르는지 알려 주세요. 개별 항목만 막을 때는 그 항목에, 목록 전체를 막을 때는 Dropdown에 disabled를 주세요.',
  ],
  keyword: [
    '알림을 받을 키워드를 목록에 추가할 때 쓰세요.',
    '공백만 입력하면 추가할 수 없어요. Enter 키나 추가 버튼으로 등록하세요. 값을 직접 관리하는 화면은 onAdd에서 입력을 비우고 중복 키워드를 처리하세요.',
  ],
  'numeric-spinner': [
    '수량처럼 일정한 간격으로 늘리거나 줄이는 숫자에 사용하세요.',
    'min, max, step을 실제 허용 범위에 맞추세요. 최솟값에서는 줄이기 버튼, 최댓값에서는 늘리기 버튼을 쓸 수 없어요.',
  ],
  tabs: [
    '같은 화면 안에서 내용을 전환할 때 쓰세요. 다른 페이지로 이동할 때는 링크를 쓰세요.',
    'aria-label로 탭 목록에 이름을 붙이세요. 탭은 panelId로 패널에, 패널은 aria-labelledby로 탭에 연결하세요. 방향 키와 Home, End 키로 선택을 바꿀 수 있어요.',
  ],
  pagination: [
    '긴 목록을 여러 페이지로 나눠 보여 줄 때 쓰세요.',
    '페이지를 바꾸면 목록도 갱신하세요. 첫 페이지에서는 이전 버튼, 마지막 페이지에서는 다음 버튼을 쓸 수 없어요. visiblePages는 3, 5, 7 중에서 고르세요.',
  ],
  stepper: [
    '신청이나 설정처럼 여러 단계가 필요한 절차에서 현재 위치를 알려 줄 때 쓰세요.',
    'steps에 실제 진행 순서대로 이름을 넣으세요. activeStep은 1부터 시작해요. 단계 이동이 필요하면 별도의 버튼을 두세요.',
  ],
  badge: [
    '항목의 유형이나 상태를 짧게 표시할 때 쓰세요. 필터를 바꾸려면 별도의 버튼을 쓰세요.',
    '색만으로 상태를 구분하지 마세요. label에 ‘마감’, ‘모집 중’처럼 뜻이 드러나는 이름을 적으세요.',
  ],
  toast: [
    '저장처럼 현재 화면을 유지해도 되는 작업 결과에 사용하세요. 반드시 읽어야 하는 안내는 화면 안에 남기세요.',
    '알림을 띄울 위치와 시간을 사용하는 화면에서 정하세요. 오류는 경고로, 나머지 알림은 상태 메시지로 읽혀요.',
  ],
  result: [
    '목록을 채울 데이터가 없거나 작업이 끝났을 때 원인과 다음 행동을 알려 주세요.',
    '제목에는 결과를, 설명에는 이유나 할 수 있는 일을 적으세요. 다음 행동이 있을 때만 actionLabel과 onAction을 제공하세요.',
  ],
  modal: [
    '삭제나 저장처럼 실행 전에 사용자의 확인이 필요한 작업에 쓰세요.',
    '버튼에 ‘삭제’, ‘저장’처럼 실제 작업 이름을 적으세요. 열면 취소 버튼에 초점이 가고 Escape 키로 닫을 수 있어요. 확인 후 실행과 닫기는 onPrimary에서 처리하세요.',
  ],
  'bottom-sheet': [
    '모바일에서 현재 화면을 벗어나지 않고 짧은 선택지나 보조 정보를 보여 줄 때 쓰세요.',
    '버튼 수와 배치에 맞춰 buttons를 고르세요. 반드시 골라야 하는 항목이 비어 있으면 primaryDisabled를 적용하세요.',
  ],
  tooltip: [
    '아이콘이나 짧은 용어에 덧붙이는 설명에 사용하세요. 중요한 조건이나 오류를 툴팁 안에만 넣지 마세요.',
    '마우스 포인터를 올리거나 키보드로 초점을 맞추면 설명이 보여요. 트리거 자체에도 읽을 수 있는 이름을 붙이세요. Escape 키로 닫을 수 있어요.',
  ],
} satisfies Record<ExampleId, Guidance>;

type Api = readonly [module: string, props: ReadonlyArray<readonly [name: string, contract: string]>];

const api = {
  button: [
    'Button',
    [
      ['kind', 'primary-filled · primary-outline · text-plain · text-pill-filled · text-pill-outline'],
      ['size', '모양별 크기. primary·text는 xs–xl, pill은 s–l.'],
      ['state', 'default · disabled. text-plain은 danger · warning도 지원.'],
    ],
  ],
  'text-field': [
    'TextField',
    [
      ['variant', 'default(여러 줄) · time · underline'],
      ['state', 'default · warning · error'],
      ['feedback', 'warning 또는 error에서 표시할 안내.'],
    ],
  ],
  checkbox: [
    'Checkbox',
    [
      ['label', '선택 항목의 이름.'],
      ['checked / defaultChecked', '현재 값 또는 초기값.'],
      ['disabled', '조작할 수 없는 상태.'],
    ],
  ],
  switch: [
    'Switch',
    [
      ['checked / defaultChecked', '현재 값 또는 초기값.'],
      ['onChange', '네이티브 change 이벤트.'],
      ['id / aria-label', '외부 라벨 연결 또는 접근 가능한 이름.'],
    ],
  ],
  radio: [
    'Radio',
    [
      ['RadioGroup: value / defaultValue', '그룹의 현재 값 또는 초기값.'],
      ['RadioGroup: onValueChange', '선택된 문자열을 받는 함수.'],
      ['Radio: value · label', '항목의 값과 이름.'],
    ],
  ],
  dropdown: [
    'Dropdown',
    [
      ['options', 'value, label, 선택적 disabled를 가진 목록.'],
      ['value / defaultValue', '현재 값 또는 초기값.'],
      ['size', 's · m'],
    ],
  ],
  keyword: [
    'KeywordInput',
    [
      ['onAdd', '필수. 앞뒤 공백을 뺀 키워드를 받는 함수.'],
      ['value / defaultValue', '현재 입력값 또는 초기값.'],
      ['addLabel', '추가 버튼 이름. 기본: 추가.'],
    ],
  ],
  'numeric-spinner': [
    'NumericSpinner',
    [
      ['min · max · step', '허용 범위와 증감 단위.'],
      ['value / defaultValue', '현재 값 또는 초기값.'],
      ['onChange', '변경된 숫자를 받는 함수.'],
    ],
  ],
  tabs: [
    'Tabs',
    [
      ['items', 'value, label, 선택적 disabled·panelId를 가진 목록.'],
      ['value / defaultValue', '현재 탭의 값 또는 초기값.'],
      ['onChange', '선택된 탭의 문자열을 받는 함수.'],
    ],
  ],
  pagination: [
    'Pagination',
    [
      ['totalPages', '전체 페이지 수.'],
      ['page / defaultPage', '현재 페이지 또는 초기 페이지. 번호는 1부터.'],
      ['onPageChange', '선택한 페이지 번호를 받는 함수.'],
    ],
  ],
  stepper: [
    'Stepper',
    [
      ['steps', '표시할 단계 이름 목록.'],
      ['activeStep', '1부터 시작하는 현재 단계 번호.'],
    ],
  ],
  badge: [
    'Badge',
    [
      ['label', '표시할 내용.'],
      ['size', '모바일 모양: small · medium · large.'],
      ['color', '모바일 모양: default · danger · warning · disabled · weak-* 계열.'],
    ],
  ],
  toast: [
    'Toast',
    [
      ['message', '필수. 전달할 메시지.'],
      ['icon', 'none · info · success · error'],
      ['actionLabel · onAction', '보조 행동 이름과 함수.'],
    ],
  ],
  result: [
    'Result',
    [
      ['title', '필수. 결과 제목.'],
      ['description', '보충 안내.'],
      ['actionLabel · onAction', '다음 행동 이름과 함수.'],
    ],
  ],
  modal: [
    'ConfirmModal',
    [
      ['isOpen · onClose', '열림 상태와 닫기 요청 처리.'],
      ['title · description', '제목과 선택 설명.'],
      ['primaryLabel · onPrimary', '주 행동의 이름과 실행 함수.'],
    ],
  ],
  'bottom-sheet': [
    'BottomSheet',
    [
      ['isOpen · onClose', '열림 상태와 닫기 요청 처리.'],
      ['title · children', '제목과 내용.'],
      ['buttons', 'one · two-v1(가로) · two-v2(세로).'],
    ],
  ],
  tooltip: [
    'Tooltip',
    [
      ['content · children', '도움말과 단일 트리거 요소.'],
      ['arrow', '말풍선에서 꼬리가 붙는 위치.'],
      ['open / defaultOpen', '현재 열림 상태 또는 초기 상태.'],
    ],
  ],
} satisfies Record<ExampleId, Api>;

export default function ComponentDocs({ id }: { id: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const example = catalogEntries.find((entry) => entry.id === id);
  const name = example?.name;
  const docs =
    example &&
    ('usage' in example
      ? example
      : {
          usage: implemented[example.id][0],
          states: implemented[example.id][1],
          props: api[example.id][1],
          importCode: `import ${example.id === 'radio' ? 'Radio, { RadioGroup }' : api[example.id][0]} from 'components/ui/${api[example.id][0]}';`,
        });

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [id]);

  return (
    <section className={styles.catalog__section} aria-labelledby="docs-title">
      {id && (
        <p className={styles.catalog__breadcrumb}>
          <a href="#docs">← 문서 목록</a>
        </p>
      )}
      <h2 id="docs-title" tabIndex={-1} ref={heading}>
        {name ?? '컴포넌트 문서'}
      </h2>
      {example && docs && (
        <div className={styles.catalog__document}>
          <div key={example.id} className={styles.catalog__preview}>
            {example.preview}
          </div>
          <h3>사용 기준</h3>
          <p>{docs.usage}</p>
          {example.id === 'button' && (
            <p className={styles.catalog__breadcrumb}>
              <a href="#docs/button-variants">아이콘, 글쓰기, 화살표 버튼 문서</a>
            </p>
          )}
          <h3>상태와 접근성</h3>
          <p>{docs.states}</p>
          <h3>주요 속성</h3>
          <table className={styles['catalog__prop-table']} aria-label={`${name} 주요 속성`}>
            <thead>
              <tr>
                <th scope="col">이름</th>
                <th scope="col">계약</th>
              </tr>
            </thead>
            <tbody>
              {docs.props.map(([prop, contract]) => (
                <tr key={prop}>
                  <th scope="row">
                    <code>{prop}</code>
                  </th>
                  <td>{contract}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>React 예제</h3>
          <pre>
            <code>{`${docs.importCode}\n\n${example.code}`}</code>
          </pre>
        </div>
      )}
      {!name &&
        (id ? (
          <p>요청한 문서를 찾을 수 없어요. 문서 목록에서 항목을 선택하세요.</p>
        ) : (
          <>
            <p>{catalogEntries.length}개 문서</p>
            <div className={styles['catalog__doc-index']}>
              {catalogCategories.map((category) => (
                <div key={category}>
                  <h3>{category}</h3>
                  <ul>
                    {catalogEntries
                      .filter((entry) => entry.category === category)
                      .map((entry) => (
                        <li key={entry.id}>
                          <a href={`#docs/${entry.id}`}>{entry.name}</a>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </>
        ))}
    </section>
  );
}
