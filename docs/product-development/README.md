# 제품 개발 운영

KOIN 웹·Android·iOS의 기능 개발, 화면 개편, 오류 수정 절차다.

## 원칙

- 승인된 토큰·컴포넌트·패턴으로 만들 수 있으면 디자인을 기다리지 않고 구현한다. 기존 구현 전체를 표준으로 삼지는 않는다.
- UI를 바꾸는 신기능·화면 개편은 리뷰 전까지 Figma 프레임 URL·버전, 코드 커밋, 빌드 정보, 실행 결과를 남긴다. 원래 화면을 복구하는 오류 수정은 새 Figma가 필요 없다.
- 대상 플랫폼의 실제 앱을 지정 커밋에서 검증한다. 실행하지 못한 항목은 미검증으로 남긴다.
- 반복되는 리뷰 지적은 근거와 함께 규칙·린트·예시로 옮긴다. 새 표준은 사람이 승인한다.
- 목업은 API 연동 완료가 아니다. 프리뷰 승인은 출시 승인이 아니다.

## 작업 경로

| 종류                   | 필요한 자료                                    | 완료 조건                            |
| ---------------------- | ---------------------------------------------- | ------------------------------------ |
| 신기능 (`feature`)     | 기능·API 요구, 검사 순서, Figma, 플랫폼별 PR   | 새 동작을 실제 앱에서 끝낼 수 있다   |
| 화면 개편 (`redesign`) | 기준 디자인, 보존할 동작, Figma, 전후 캡처     | 기준에 맞고 기존 동작이 유지된다     |
| 오류 수정 (`error`)    | 오류 정보, 기준 커밋의 실패, 수정 후 실행 결과 | 실패가 해소되고 기존 동작이 유지된다 |

- 영향받는 플랫폼만 지정한다. 웹 PR 완료를 Android·iOS 완료로 세지 않는다.
- 화면 개편의 기준은 승인된 패턴·결정 기록·Figma다. 플랫폼 간 픽셀 일치는 요구하지 않는다.
- 오류 수정 결과가 기존 화면이나 기준과 달라지면 화면 개편 작업으로 분리한다.
- 같은 화면을 여러 작업이 바꾸면 기준 Figma·커밋과 통합 순서를 적는다. 한 작업의 승인을 다른 변경에 적용하지 않는다.

## 역할

| 담당                  | 업무·결정                                                                 |
| --------------------- | ------------------------------------------------------------------------- |
| PM                    | 기능 범위, 완료 조건, 미정 사항, 사용자 흐름·정보 구조, DA 확인 필요 여부 |
| DA                    | PM이 지정한 작업의 데이터·측정 방법, 지표의 시작·종료·집계 기준           |
| PE (디자인·웹·백엔드) | 작업 파일, Figma, 웹·서버 구현, API·권한·데이터 계약, 실행 결과           |
| Android·iOS 담당      | 해당 플랫폼 구현·Figma·실행 결과                                          |

- Figma는 화면을 구현한 사람이 직접 만든다. 프레임을 수정하면 버전 기록에 이름을 붙여 저장한다.
- 플랫폼별 리뷰어를 지정한다. 에이전트의 완료 보고나 캡처는 사람의 리뷰를 대신하지 않는다.

### 어떤 변경이 결정을 기다리는가

| 변경                                      | 처리                                            | 결정자               |
| ----------------------------------------- | ----------------------------------------------- | -------------------- |
| 승인된 컴포넌트·토큰·패턴 조합, 문구·배치 | 바로 구현한다. PM의 시각 승인을 기다리지 않는다 | 구현자·플랫폼 리뷰어 |
| 한 화면 전용 값·컴포넌트                  | 화면 안에 두고 이유를 PR에 적는다               | 플랫폼 리뷰어        |
| 여러 화면의 공통 컴포넌트·토큰·패턴       | 결정 기록과 디자인 시스템 변경 PR을 낸다        | 플랫폼 리뷰어        |
| 새 사용자 흐름·정보 구조                  | 결정 기록을 만든다                              | PM                   |
| API·권한·데이터 계약                      | 계약을 확정하고 서버 작업을 연결한다            | PE                   |

결정 대기 항목에는 담당자와 막힌 범위를 적는다. 나머지 구현은 계속한다. 검색 → 결과 → 빈 결과 → 실패처럼 사용자 행동별로 Figma·API·PR·검사를 묶되, 필수 범위를 생략하지 않는다.

## 디자인 시스템

승인된 토큰·컴포넌트·패턴을 사용한다. 값은 코드에서 정하고 Figma에 맞춘다.

### 범위

아래 공용 코드는 승인 여부가 정해지기 전까지 임시 기준으로 쓴다. 로그인 유도·사용자 정보 모달처럼 기능 전용인 코드는 다른 화면의 표준으로 삼지 않는다.

| 대상    | 위치                                  | 내용                                                                  |
| ------- | ------------------------------------- | --------------------------------------------------------------------- |
| 웹      | `apps/web/src/components/ui`          | Button, Badge, Selector, SearchBar, PageHeader 등                     |
| 웹      | `apps/web/src/utils/scss`             | `tokens.scss` 토큰, 기존 `order-palette`, `media`의 576px 모바일 분기 |
| Android | `KOIN_ANDROID`의 `core/designsystem`  | 디자인 시스템 모듈. 별도 저장소와의 관계는 미정                       |
| iOS     | `KOIN_iOS`의 `Koin/Core/DesignSystem` | ColorSystem, Typography, RadioButton, Toast                           |
| 문구    | `KOIN_STRINGS`                        | 공용 문구·용어집·생성기. 웹은 참조하지 않음                           |

### 규칙

- 웹은 `@use "src/utils/scss/tokens" as tokens;`로 토큰을 읽는다. 토큰 → 공용 컴포넌트 → 패턴 순서로 조합한다.
- `components/ui`의 직접 입력한 hex 색은 Stylelint가 거부한다. 필요한 값이 없으면 같은 변경에서 토큰에 추가한다.
- 토큰 치환은 값이 정확히 같을 때만 한다. 비슷한 색·크기로 합치는 것은 별도 디자인 변경이다.
- `pnpm development:tokens report apps/web/src`로 사용률을 확인하고 `apply <디렉터리>`로 치환한다.
- 공용 컴포넌트의 색·모서리·그림자를 화면에서 덮어쓰지 않는다. `className`은 배치에만 쓴다.
- 로딩·빈 상태·오류·권한 없음·비활성·긴 문구 등 도달 가능한 상태를 구현한다.
- 공통 컴포넌트·토큰·패턴은 두 화면 이상에서 필요할 때 추가한다. 같은 PR에 Figma와 결정 기록을 남긴다.
- 자동 판정은 린트로, 맥락이 필요한 판단은 에이전트 지침으로, 새 표준은 사람의 결정으로 둔다.

### 결정 기록

작성자가 `docs/product-development/decisions/`에 결정별 파일을 만든다. 위 표의 결정자가 승인한다. 취향 대신 동작·값·조건과 근거를 적는다.

```markdown
# Decision: {이름}

Status: proposed | accepted | rejected
Scope:
Decision:
Rationale:
Evidence: {PR·리뷰·Figma·Slack 링크}
Exceptions:
Bad example:
Good example:
Open decisions:
```

### 피드백 반영

반복 지적을 받은 사람이 근거 링크와 함께 `proposed` 기록을 낸다. 결정자는 규칙·린트·예시·변경 없음 중 하나를 고른다. 한 화면이나 리뷰 한 번만으로 공통 규칙을 만들지 않는다.

## 흐름

1. **접수:** PM이 기능·플랫폼·완료 조건을 정한다. PE가 API·권한·데이터 의존성을 확인하고 기준 커밋·리뷰어와 함께 작업 파일에 적는다.
2. **변경 전 확인:** 실제 앱을 실행하고 화면을 남긴다. 오류 수정은 실패 재현이 필수다. 환경 문제와 제품 오류를 구분한다.
3. **구현:** 기존 코드를 고친다. Figma 없이 먼저 실행할 수 있지만 신기능·화면 개편은 구현 기록과 리뷰 요청 전에 Figma를 남긴다.
4. **검증:** 검사 결과·캡처·영상·미확인 항목을 모은다. 웹은 커밋, Android는 실행 ID, iOS는 커밋·Simulator로 빌드를 식별한다.
5. **리뷰:** PM은 동작을, 플랫폼 리뷰어는 코드·화면·기존 동작 보존을 확인한다. 새 커밋이나 Figma 버전에서는 이전 검증·승인을 다시 받는다. 이전 지적도 해결 여부를 확인한다.
6. **출시:** 플랫폼별 상태를 나누고 각 저장소의 심사·배포 절차를 따른다.

막힌 의존성은 실제 연동 근거가 있을 때만 해소로 바꾼다.

## 하니스

`scripts/development`의 CLI로 작업·실행·검증 상태를 관리한다. PE나 플랫폼 담당이 자신의 장비에서 실행한다.

### 구조

```mermaid
flowchart TD
  T["작업 파일 · 상태 파일"] --> C["CLI: cli.mjs"]
  P["플랫폼 프로필"] --> R["실행기: runner.mjs"]
  C --> R
  R --> W["웹: Chrome 조작"]
  R --> A["Android: Actions 조회"]
  R --> I["iOS: Simulator · Maestro"]
  R --> D["선택 검사: Figma · 이미지 비교"]
  W --> E["실행 보고서 · 증거 파일"]
  A --> E
  I --> E
  D --> E
  API["서버: API 검사 · 별도 실행"] --> E
  E --> M["verify-matrix.mjs: 기능별 판정"]
  S["Notion · Figma · GitHub"] --> B["board.mjs: 작업 보드"]
  B -->|담당자가 작업 파일 작성| T
```

### 실행 절차

작업·상태·프로필·출력은 저장소 밖의 `$WORK`에 둔다. `scripts/development/examples/dining.task.example.json`과 `scripts/development/profiles/*.example.json`을 복사해 경로·커밋·리뷰어를 채운다. 대상 코드는 별도 작업 디렉터리에 지정 커밋으로 체크아웃한다. 아래 명령은 하니스 저장소 루트에서 실행한다.

```sh
WORK=/절대/경로/작업-디렉터리
pnpm development brief "$WORK/task.json"
pnpm development run "$WORK/task.json" web "$WORK/web.profile.json" <기준 커밋> "$WORK/out/baseline"
pnpm development init "$WORK/task.json" "$WORK/state.json"
pnpm development next "$WORK/task.json" "$WORK/state.json"
pnpm development implement "$WORK/task.json" "$WORK/state.json" web <구현 커밋> <PR URL> <Figma URL> <Figma 버전>
pnpm development verify "$WORK/task.json" "$WORK/state.json" web "$WORK/web.profile.json" "$WORK/out/verify"
pnpm development review "$WORK/task.json" "$WORK/state.json" web <구현 커밋> <리뷰어> <리뷰 근거>
pnpm development release "$WORK/task.json" "$WORK/state.json" web <구현 커밋> <출시 근거>
pnpm development report "$WORK/task.json" "$WORK/state.json"
```

출력 디렉터리는 매번 새로 지정한다. 보고서는 `report.json`, 증거 파일은 `artifacts/`에 남는다.
검증 실패 2회 뒤에는 지정 리뷰어가 `pnpm development handback "$WORK/task.json" "$WORK/state.json" web <리뷰어> <확인 사유>`로 재개한다. 나머지 명령은 `pnpm development --help`에서 확인한다.

### 계약

- 작업 파일에는 `feature`·`redesign`·`error` 중 종류, 목표, 검사 순서, 플랫폼별 저장소·기준 커밋·리뷰어, 의존성을 적는다. 실행 대상은 웹 `BCSD_united`, Android `KOIN_ANDROID`, iOS `KOIN_iOS`다.
- 구현 커밋이나 Figma 버전이 바뀌면 `implement`를 다시 기록한다. 검증·리뷰·출시는 초기화된다.
- 작업 파일이 바뀌면 새 상태 파일을 만든다. 이전 기록은 보존하되 승인을 복사하거나 상태를 손으로 고치지 않는다.
- 성공한 빌드 단계와 모든 검사 순서의 실행 근거가 있어야 통과한다. 막힌 의존성이 있으면 통과하지 않는다.
- 오류 수정은 별도의 기준 커밋 체크아웃에서 실패를 재현해야 한다. 모바일 재현 프로필이 없으면 미검증이다.
- 실행 전후 HEAD가 지정 커밋과 같고 체크아웃이 깨끗해야 한다. 증거 파일은 SHA-256과 함께 복사한다.
- `paths`는 허용할 저장소 경로 목록이다. 기준·구현 커밋 사이의 변경이 범위를 벗어나면 실행 전에 차단한다.
- 플랫폼별 검증 실패는 2회까지다. 새 커밋으로 횟수를 초기화할 수 없다. 이후에는 지정 리뷰어의 `handback`이 필요하다. 실행 전 차단은 횟수에 넣지 않는다.
- 실패 로그 끝 20줄 이내를 보고서에 남긴다. 증거 파일이 없어도 앞선 빌드·검사 실패를 유지한다.
- 프로필은 실행자가 관리한다. webhook·요청 입력으로 받지 않고 실제 운영 프로필은 커밋하지 않는다.
- 비밀 파일은 필요한 빌드 경로에만 둔다. 실행자가 프로필·증거 목록·로그에 비밀 값이 없는지 확인한다.

### 기능·플랫폼 통합 판정

`verify-matrix.mjs`로 기능별 검증 목표와 실행 보고서를 연결한다.

```sh
pnpm development:matrix "$WORK/matrix.json" "$WORK/coverage.json" "$WORK/coverage.md"
```

- 검사는 화면 진입(`render`), 흐름(`flow`), API 기동(`api-smoke`), 계약(`contract`), 사용자 동작(`journey`), 인증(`auth`), 빈 상태·오류(`empty-error`), 접힘(`posture`), 상태 보존(`continuity`)으로 구분한다.
- 입력은 `schemaVersion: 2`, `sources`, `checks`다. 기존 목표마다 **현재 검증하려는 커밋**의 전체 `targetSha`를 지정한다. 이전 보고서 SHA를 그대로 복사하면 새 커밋 검사가 아니다.
  - 출처: `id`, `path`(입력 파일 기준), `platform`, 전체 `sha`, `kind`.
  - `kind`: `web-screen`, `maestro-flow`, `ios-flow`, `api-smoke`, `contract-test`, `journey`.
  - 목표: 고유 `id`, `targetSha`, `feature`, `platform`, `level`, `source`(출처 ID 또는 `null`), `scenarios`. 특정 Mac에서의 `ios`/`flow`라면 `requiredHost`도 지정한다. 지정 호스트에서 `node -p "require('crypto').createHash('sha256').update(require('os').hostname().toLowerCase()).digest('hex')"`로 값을 확인한다. 프로필이 대상 체크아웃 절대 경로를 `--checkout`으로 지정해 로컬 `ios-scenario.mjs`를 직접 실행한 빌드와 시나리오에만 실행 호스트가 기록된다. 이는 운영자 관리 보고서의 위치 식별이지 하드웨어 서명이 아니다.
- 출처가 없으면 미검증이다. 보고서의 플랫폼·커밋·빌드·시나리오 실행을 확인한다. 잘못된 이전 통과는 출처의 `invalidated`로 철회한다.
- `journey`·`contract-test` 보고서는 시나리오별 `levels` 배열에 실제 검사 수준을 명시해야 한다. 화면 검사나 출처 이름 변경만으로 사용자 동작·인증·접힘 통과를 만들 수 없다.
- 전체 통과는 exit 0, 실패·차단·미검증은 exit 1, 입력 오류는 exit 2다. 이 도구는 보고서를 평가하며 앱을 실행하지는 않는다.
- 선택적 `--policy POLICY.json`은 `{"prioritize":["검사 ID"]}`만 받는다. 결과의 `next`는 재검사 요청·대기·사람에게 인계·할 일 없음 중 하나다. 누락한 실패는 그대로 남고, 잘못된 정책은 사람에게 넘긴다. 정책은 명령 실행·재시도·판정 변경을 할 수 없다. `queued`·`in_progress`는 대기, 취소는 미검증이다. 실패 원인은 검사별 `reason`에 남는다. [ext의 정책과 실행 분리](https://ut-infraai.github.io/2026/12/01/agent-harnesses-need-their-ebpf/)를 적용하며 SMT 검증을 사용하지 않는다.

### 작업 보드

`board.mjs`는 `examples/board.features.example.json`의 기능 목록으로 Notion·Figma·GitHub 상태와 빠진 연결을 모은다. 원본 상태는 바꾸지 않는다.

```sh
pnpm development:board collect "$WORK/features.json" "$WORK/sources.json"
pnpm development:board render "$WORK/sources.json" "$WORK/board.md"
```

| 출처   | 수집 항목                                  | 인증           |
| ------ | ------------------------------------------ | -------------- |
| GitHub | 제목에 키워드가 있는 플랫폼별 이슈·PR 상태 | `gh` 로그인    |
| Notion | 연결한 기획·명세·QA·로깅 표                | `NOTION_TOKEN` |
| Figma  | 연결한 프레임의 파일 버전·수정 시각        | `FIGMA_TOKEN`  |

토큰이 없으면 “수집 안 됨”으로 표시한다. 조회 결과가 빈 것과 구분한다. 기획·QA·Figma 미연결, 플랫폼별 이슈·PR 없음, 열린 이슈의 PR 없음, 미완료 QA를 표시한다. Notion 통합은 소유자가 만들고 페이지에 연결한다.

### 디자인 QA

[KOIN_DESIGN_QA_AGENT](https://github.com/BCSDLab/KOIN_DESIGN_QA_AGENT)의 `koin-qa`로 실행 화면과 Figma를 비교한다. `design-qa.mjs`는 프로필 단계로 실행해 `report.json`·`report.md`를 남긴다.

웹은 지정 커밋의 캡처를 `koin-qa compare`에 전달한다. 설정 예시는 `profiles/web.example.json`, `examples/design-qa.web.example.yaml`이다. `FIGMA_TOKEN`·`OPENAI_API_KEY`는 실행 환경에서만 제공한다.

### 플랫폼 실행

| 플랫폼  | 도구·동작                                                        | 조건                          |
| ------- | ---------------------------------------------------------------- | ----------------------------- |
| 웹      | `web-scenario.mjs`: 개발 서버·Chrome 조작                        | Node·Chrome                   |
| Android | `github-run.mjs`: 지정 커밋의 Actions 작업·산출물 조회           | 대응하는 Maestro 실행         |
| iOS     | `ios-scenario.mjs`, `flows/ios-*.yaml`: Simulator 빌드·실행·녹화 | macOS·Xcode·Maestro·빌드 설정 |

Android:

- 대응 실행이 없으면 구현자가 리뷰어에게 수동 실행을 요청한다. 하니스는 Slack 알림이 발생하는 워크플로 실행을 대신 요청하지 않는다.
- 기존 Maestro 워크플로는 `production` PR 생성, 주간 일정, 수동 요청으로 실행된다.
- YAML·작업이 있는 검사만 판정한다. 로그인 검사가 실패하면 로그인 후 기능은 미검증이다.
- 전체 실행 결과가 아니라 대상 작업과 산출물로 판정한다. 다른 작업의 실패도 기록한다.

iOS:

- `koinUnitTests`를 화면 조작 검증으로 세지 않는다. 현재 Maestro 흐름은 이 저장소에 있으며 화면 문구에 의존한다.
- `node scripts/development/ios-devices.mjs`로 설치된 Simulator의 이름·UDID·런타임을 조회한다.
- 별도 설치 없이 `node scripts/development/connect-api.mjs`로 SSH 별칭 `rocky-desktop`·`butler`를 연결한다. Mac의 API 주소는 `http://localhost:18480`이다. 터미널 종료 시 해제되는 임시 검증용 연결이며 `--check`는 응답 확인 후 닫는다.
- `ios-scenario.mjs --device <UDID 또는 정확한 이름>`은 빌드·설치·Maestro·녹화에 같은 기기를 쓴다. 중복 이름·미설치 기기는 대체하지 않고 거부한다. `--display`는 녹화 화면이며 기본값은 `primary`다.
- iPhone Duo는 지원 Xcode·런타임이 필요하다. [Apple 기준](https://developer.apple.com/documentation/technologyoverviews/preparing-your-app-for-iphone-duo)에 따라 외부·내부 화면, 부분 접힘·펼침, 회전, 바·시트·팝오버·접힘 영역을 확인한다. 일반 iPhone이나 창 크기 변경으로 대체하지 않는다.
- 식단 진입도 A/B 배정·로깅을 호출한다. 날짜·데이터·계정·A/B 상태를 고정한다.

### 기준 시나리오

식단은 상태 전환 검사의 예시다. 전체 기능 검증을 대신하지 않는다.

| 검사      | 웹                 | Android                              | iOS                                 |
| --------- | ------------------ | ------------------------------------ | ----------------------------------- |
| 식단 진입 | `web-scenario.mjs` | `.maestro/dining.yaml`               | `flows/ios-dining-view.yaml`        |
| 끼니 변경 | `web-scenario.mjs` | 점심 선택 후 결과 검증이 없어 미검증 | `flows/ios-dining-meal-change.yaml` |
| 날짜 변경 | `web-scenario.mjs` | 없음                                 | 없음                                |

예시 작업은 웹의 세 검사를 담는다. 모바일은 실제로 실행·확인한 범위만 완료로 표시한다.

웹은 끼니 탭을 바꾼 뒤 해당 날짜 API의 식당·메뉴 목록과 실제 표시를 비교한다. 어느 끼니를 골라도 내용이 같으면 전환을 증명할 수 없어 실패한다. 날짜 변경도 선택 일자의 메뉴와 대조한다. 오류 응답이나 아직 로딩 중인 빈 컨테이너를 식단이 없는 날로 인정하지 않는다.

### 웹 전체 화면

![서버별 하네스 실행, 증거 수집, 오류 처리와 이슈 발행 경로](harness-server-flow.png)

`scripts/development/screens/web.json`은 공개 화면, 세션이 필요한 화면, 비로그인 이동만 확인하는 화면, 비활성 화면을 구분한다. 데스크톱에서 의도적으로 홈으로 보내는 화면은 이동 규칙만 검증한다. 해당 기능을 데스크톱에서 실행한 것으로 보지 않는다.

인증 검사는 `http://localhost:3000`에서 실제 stage API 연결을 확인한 뒤 임시 Chrome 프로필로 로그인한다. 승인된 테스트 계정은 실행 프로세스의 `KOIN_STAGE_LOGIN_ID`, `MAESTRO_USER_PASSWORD`로만 전달한다. 명령 인자·프로필·보고서에 값을 넣지 않는다. `KOIN_STAGE_CALLVAN_POST_ID`는 해당 계정이 참여한 글, `KOIN_STAGE_SHOP_ID`는 테스트 상점을 가리킨다. 검사를 위해 글·리뷰·신고를 제출하지 않는다.

```sh
pnpm development:web --sha <전체 SHA> --checkout <웹 체크아웃 절대 경로> --reviewer <리뷰어> --work "$WORK"
pnpm development run "$WORK/web.task.json" web "$WORK/web.profile.json" <전체 SHA> "$WORK/out"
```

개발 서버 하나로 화면을 순회하며 문서 오류·오류 경계·예외·`console.error`·동일 출처 API의 5xx를 검사하고 캡처한다. 예상한 404는 목록에 명시한다. 상세 ID·데이터가 바뀌면 근거와 값을 갱신한다. 화면 진입만으로 검색·작성·결제 완료를 판정하지 않는다.

### Stage 웹 탐색

화면 목록을 순회하는 검사와 별도로, `development:explore`는 현재 화면의 조작 가능한 요소를 보고 다음 동작을 고른다. 메뉴 문구와 실제 결과가 어긋나면 같은 경로를 다시 실행해 재현 여부를 남긴다. 모델이 제안한 후보는 검토 자료이며 기존 검증의 통과·실패나 이슈 발행으로 이어지지 않는다.

깨끗한 하니스 체크아웃과 Chrome을 준비한다. 실행 계정에서 `omp login`으로 로그인하고 `WEB_EXPLORE_MODEL`에 `openai-codex/gpt-6.2-sol`처럼 제공자와 모델을 함께 지정한다. 기본 경로에 `omp`가 없으면 `OMP_BIN`으로 실행 파일 위치를 지정한다. 하니스는 `omp auth-gateway stdio`에 허용된 화면 구조·조작 정보만 보내며 API 키는 받지 않는다.

```sh
pnpm development:explore --checkout "$APP" \
  --out apps/web/.wrangler/qa-explore-manual --access anonymous --viewport mobile
```

기본 실행은 로컬 앱과 Stage API를 사용하므로 웹 의존성을 설치해야 한다. 이미 배포된 Stage를 탐색하려면 하니스 체크아웃을 `--checkout`으로 지정하고 `--deployed-stage`를 붙인다. 확인할 수 없는 앱 커밋은 `appSha: null`로 남긴다. `--all-screens`는 `screens/web.json`의 화면을 차례로 열고, `--screen <카탈로그 경로>`를 붙이면 그 화면만 연다.

비로그인 탐색에서 카탈로그가 `access: "login"`으로 표시한 화면은 로그인 흐름으로 이동해야 한다. 그 화면이 로그인 폼이나 재인증 창 없이 열리면 `anonymous-protected-screen` 후보로 남긴다. 같은 모양의 공개 화면이 있는 경로는 이 판정에서 빠진다. 이 후보는 실행을 끝내는 후보 한도(5개)에 세지 않는다.

인증 탐색은 `--access authenticated`와 승인된 Stage 테스트 계정의 `KOIN_STAGE_LOGIN_ID`, `MAESTRO_USER_PASSWORD`를 실행 환경에 지정한다. 보호된 동작에 필요한 인증 외에 게시·신고·비밀번호 변경 저장 등은 실행하지 않는다. 새 출력 경로마다 `result.json`을 확인한다. `reproduced`는 재현된 후보, `suspected`는 미재현 후보, `no-candidates`는 탐색 범위에서 찾지 못한 상태, `harness-error`는 실행 실패다. 인증 탐색 화면은 캡처하지 않는다.

Linux에서 정기 탐색이 필요하면 `scripts/development/koin-web-exploration.{service,timer}`를 전용 QA 계정의 `~/.config/systemd/user/`에 설치한다. 기본 체크아웃은 `~/.local/share/koin-stage-qa/checkout`이며, 다른 경로는 유닛의 `WorkingDirectory`를 설정한다. 권한 `0600`인 `~/.config/koin-exploration/stage.env`에 모델 설정과 필요 시 `KOIN_QA_ACCESS=authenticated` 및 테스트 계정 환경 변수를 둔다. 기본 모바일 화면 대신 데스크톱을 탐색하려면 `KOIN_QA_VIEWPORT=desktop`을 지정한다. `systemctl --user enable --now koin-web-exploration.timer`를 실행하면 매일 UTC 03:30에 현재 체크아웃을 탐색한다. 포트 `3000`을 비워 두고 결과는 체크아웃의 `apps/web/.wrangler/qa-explore-*`에서 검토한다. 보고서는 외부에 올리지 않으며 보존·폐기는 운영자가 관리한다.

### 검증된 Stage 웹 수정 PR

`scripts/autofix/stage-gh-pr.mjs`는 새 브라우저에서 재현된 Stage 보고서의 후보 하나(`--candidate`)와 웹 수정 패치, 그 결함의 봇 이슈 번호(`--issue`)를 함께 받는다. 이슈는 봇이 연 열린 이슈이고 본문 표식이 같은 판정·화면이어야 한다. 현재 `develop`의 별도 체크아웃에서 새 회귀 검사의 수정 전 실패·수정 후 통과와 기존 검증을 실행한다. 검사 실패, 바뀐 기준 커밋, 같은 결함의 기존 PR은 새 PR을 만들지 않는다. `--collect`는 `develop` 체크아웃에 쓴 수정에서 `apps/web/src`의 변경과 `apps/web/test`의 새 검사만 패치로 모은다.

게시 계정은 `whatever-thinking-ai`로 고정한다. `STAGE_QA_GH_CONFIG`는 그 계정의 별도 `gh` 설정 디렉터리이며, `--check-auth`는 계정과 fork 권한만 조회한다. `--publish`는 `whatever-thinking-ai/BCSD_united`의 판정·화면별 브랜치에서 `BCSDLab/BCSD_united:develop`로 일반 PR을 만든다. PR 본문은 `Fixes #<이슈>`로 이슈를 닫는다. 자동 병합하지 않으며 원본 보고서·스크린샷은 게시하지 않는다.

### 재현된 웹 실패를 GitHub Issue로 전달

Mac은 `result.json`과 캡처를 실행 디렉터리에 보관하고, 이슈 판정에는 정규화한 `screen-run.json`만 전달한다. 중앙 발행기는 운영 오류 자동 수정 Worker와 별개다. 이슈 쓰기 자격을 Mac에 설치하지 않는다.

앱과 하네스는 커밋된 깨끗한 체크아웃이어야 한다. 같은 stage·앱 SHA·하네스 SHA에서 재검증할 때 첫 보고서의 경로를 `--parent-run`으로 넘긴다. 아래는 단일 화면 예시다.

```sh
OUT=apps/web/.wrangler/harness
node scripts/development/web-scenario.mjs --checkout "$APP" --scenario screen:benefitstore --out "$OUT/first"
node scripts/development/web-scenario.mjs --checkout "$APP" --scenario screen:benefitstore --parent-run "$APP/$OUT/first/screen-run.json" --out "$OUT/rerun"
```

승인된 운영자가 첫 실행과 재검증의 출처를 확인한 뒤 **두 보고서를 회수한 곳**에서 실행한다. 보고서는 서명된 기기 증명이 아니며, 외부 사용자가 올린 파일이나 PR 첨부물을 입력으로 쓰지 않는다.

```sh
node scripts/development/issue-publisher.mjs --dry-run --baseline first.json --confirmation rerun.json
node scripts/development/issue-publisher.mjs --dispatch-inputs --baseline first.json --confirmation rerun.json > dispatch.json
gh workflow run harness-issues.yml --repo BCSDLab/BCSD_united --ref develop --json < dispatch.json
```

마지막 명령만 발행을 요청한다. GitHub Actions와 Issues가 활성화돼 있고 조직 정책이 워크플로의 `issues: write`를 허용해야 한다. 로컬 검사 통과나 디스패치 접수만으로 이슈가 생성됐다고 보지 않는다. 작업이 취소되면 실행 결과를 확인한 뒤 같은 보고서로 다시 요청한다.

### Android 전체 흐름

`android-suite.mjs`는 지정 실행의 모든 `Maestro <flow>` 작업을 프로필로 만든다. 실패한 작업도 포함한다.

```sh
pnpm development:android --run-id <실행 ID> --sha <전체 SHA> --checkout <Android 체크아웃 절대 경로> --reviewer <리뷰어> --work "$WORK"
pnpm development run "$WORK/android.task.json" android "$WORK/android.profile.json" <전체 SHA> "$WORK/out"
```

기존 실행을 조회하며 앱을 다시 실행하지 않는다. 작업 성공은 YAML의 검사 범위만 증명한다.

### 리뷰·실행 피드백

![자동 수정·리뷰 결과를 원장에 모아 군집을 고르고, 회귀 판정과 사람 승인을 거쳐 하니스에 반영하는 구조](feedback-loop.png)

`feedback.mjs`는 GitHub를 읽기만 한다. 원장과 보고서는 `$WORK`에 둔다.

```sh
pnpm development:feedback collect --repo BCSDLab/BCSD_united --reviewer <리뷰 계정> --automation <자동화 계정> [--labels "$WORK/labels.json"] --out "$WORK/ledger.json"
pnpm development:feedback clusters "$WORK/ledger.json" --min 3 --markdown
pnpm development:feedback gate "$WORK/ledger.json" "$WORK/candidate.json" [--min-retention 1]
```

| 신호      | 원장에 넣는 것                                                           | 판정                                                                                                                               |
| --------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| 리뷰 답글 | `--reviewer` 계정의 지적과 사람의 첫 답글                                | 중복 → 수정함 → 기획·디자인 결정 → 미룸 → 불명확 순서의 고정 규칙. `labels.json`(`{"<댓글 ID>": "<분류>"}`)의 사람 판정이 우선한다 |
| 실행 실패 | 봇 또는 `--automation` 계정이 남긴 PR 실패 댓글의 `autofix-failure` 표식 | 표식의 분류 코드. 표식이 없는 이전 댓글은 `unclassified`                                                                           |
| 버그 이슈 | `bug` 라벨 이슈와 화면 순회 발행 이슈, 이를 닫은 PR                      | 사람이 올린 이슈는 하니스가 놓친 결함으로 센다                                                                                     |

- `clusters`는 같은 서명이 서로 다른 PR·이슈 `--min`건 이상에서 나온 것만 고른다. 서명은 `review:<답글 분류>`, `run-failure:<분류 코드>`, `missed-defect:<제목의 [영역]>`이다. 수용된 리뷰 지적은 군집이 아니라 수용률로 보고한다.
- 군집 하나는 변경 PR 하나로 다룬다. 리뷰 기각 군집은 리뷰 입력(결정 기록·이전 지적)으로, 실행 실패 군집은 실행기·검증 환경 수정으로, 놓친 결함 군집은 화면 순회의 검사 확장으로 옮긴다. 한 PR이나 답글 하나로 규칙을 만들지 않는다.
- 리뷰어를 바꾸면 원장에 있는 PR들의 같은 head에서 다시 리뷰하고 결과를 `candidate.json`(`{"pulls": [다시 리뷰한 PR 번호], "findings": [{"pull", "path", "line", "body"}]}`)으로 만든다. `gate`는 `pulls`에 적힌 PR만 비교하며, 지적이 하나도 나오지 않은 PR도 `pulls`에 적는다. 기각된 지적의 재발, 한 실행 안의 중복 지적, 수용된 지적의 유지율 `--min-retention` 미만이면 종료 코드 1이다.
- 같은 지적은 같은 PR·파일에서 5줄 이내이고 문장 유사도(문자 2-gram)가 0.3 이상이거나, 줄과 무관하게 0.6 이상인 것이다.
- `verify.mjs`·`patch.mjs`·허용 목록·권한 경계는 이 루프로 바꾸지 않는다. CI의 포맷·린트·타입 실패는 학습 대상이 아니다.

### 회귀 실행 준비

`visual-diff.mjs`로 기준 캡처와 현재 캡처를 비교한다. 커밋·기기·화면 크기·언어·데이터·시각을 고정하고 기준 파일은 체크아웃 밖에 둔다. 기준 갱신은 사람이 승인한다.

```sh
pnpm development:visual --baseline "$WORK/baseline" --actual apps/web/.wrangler/harness/screens --out apps/web/.wrangler/harness/diff
```

프로필 단계에 명령을 넣고 결과의 `result.json`을 증거 목록에 추가한다. 누락·추가·크기 변경은 실패다. 8비트 RGB/RGBA 비인터레이스 PNG만 지원한다. `--threshold`는 채널 차이, `--max-ratio`는 다른 픽셀 비율의 허용치다. 기능·Figma 검사는 별도로 한다.

| 장비       | 준비 항목                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------- |
| Mac Studio | Xcode·Maestro·iOS 체크아웃·`Debug.xcconfig`·`GoogleService-Info-Stage.plist`·`profiles/ios.mac-studio.example.json` |
| 5500GT     | 웹 회귀 실행 시 Node·pnpm·Chrome·웹 체크아웃·`profiles/web.example.json`                                            |

## 자동화 경계

- [오류 자동 수정](../../apps/error-automation/README.md)과 [실행기](../../scripts/autofix/README.md)는 `BCSD_united`의 Sentry·Cloudflare → web/api만 대상으로 한다. 삐봇의 `수정요청`도 같은 큐를 쓴다. 확장은 [별도 계약](../../scripts/autofix/EXTENDING.md)을 따른다.
- Android Crashlytics는 `KOIN_CRASHLYTICS_AUTOFIX`가 `production`·`develop`에 PR을 만든다.
- 자동화 PR은 각자의 리뷰·병합 정책을 따른다. 하니스의 오류 작업은 사람이 작업 파일로 접수한 건이다.
- 하니스는 webhook·허용 저장소·배포 권한을 넓히지 않는다. 운영·스토어 서명 자격은 코드 생성 에이전트에 주지 않는다.

### 하니스 변경 보안 리뷰

`node scripts/development/security-review.mjs <base SHA> <head SHA>`는 두 커밋의 공통 조상 이후 변경된 파일을 실행 프로세스·외부 조회·증거·게시 등 권한 경계별로 나눈다. 하니스 PR에서는 읽기 전용 GitHub Actions가 같은 목록과 오프라인 회귀 검사를 실행한다. 새 어댑터가 어느 경계에도 속하지 않으면 실패한다. 파일 내용·환경 값·실행 산출물은 목록에 싣지 않는다.

리뷰어는 목록의 파일별 질문에 답하고 변경 줄과 판정(수정 필요·감수할 위험·안전·수정 확인·개발 전용)을 PR에 남긴다. 검사 통과는 보안 승인이 아니다. 경계 누락을 발견하면 분류와 회귀 검사를 같이 추가한다. Vite와 Chrome의 자식 환경은 실행에 필요한 키만 전달하며 부모의 API 토큰을 상속하지 않는다. 참고: [Shopify의 변경 단위 보안 리뷰](https://shopify.engineering/secure-agentic-apps).

## 지표

DA가 시작·종료 시점과 집계 방법을 정한다.

- 요청부터 리뷰 가능한 실행 화면까지의 시간
- 디자인 결정 대기 시간
- 사람의 리뷰 시간
- 재작업·회귀·반복 지적 횟수

개인을 봇의 PR 수로 평가하지 않는다.

## 아직 없는 것

결정 필요:

- Figma 파일·페이지·편집 권한과 모바일 담당의 프레임 제작 책임
- 디자인 시스템 CODEOWNERS. 지정 전에는 플랫폼 리뷰어가 결정
- Android 디자인 시스템 기준 위치와 iOS Maestro 흐름 유지 담당
- 반복 지적 검토 주기·주관자, `KOIN_STRINGS` 반영 여부·결정자
- 지표 집계 방법과 5500GT의 웹 회귀 대상

미구현·미검증:

- 공용 컴포넌트 카탈로그·상태별 승인 기준 이미지
- `components/ui` 밖의 토큰 전환·디자인 규칙 린트
- 코드 토큰의 Figma 내보내기·자동 프레임 생성
- 화면 요소·버전별 댓글 연결
- 실제 iOS 앱 검증과 접근성 식별자 보강
- Android·iOS 날짜 변경, Android 끼니 전환 결과 검사
- iOS 식단 외 사용 순서 검사와 Android 공통 홈 진입 실패 해결
- 모바일 기준 커밋의 실패 재현 프로필
- 웹의 `KOIN_STRINGS` 연결
- 리뷰어를 원장의 PR head에서 다시 실행해 `gate` 후보를 만드는 도구

## 참고한 운영 방식

| 출처                                                                                                     | 적용                                                 |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [Vercel](https://vercel.com/blog/teaching-agents-product-design-at-vercel)                               | 코드 옆에 디자인 결정·근거·빠진 기준 보관            |
| [Stripe Harbor](https://stripe.dev/blog/harbor-stripes-ai-assisted-prototyping-tool)                     | 실행 화면 리뷰와 버전별 피드백                       |
| [Microsoft](https://commandline.microsoft.com/mini-foundry-design-journey-evaluation/)                   | 화면 진입과 전체 사용 순서 검증 구분                 |
| [Linear](https://linear.app/now/behind-the-latest-design-refresh)                                        | 코드의 토큰 값을 Figma에 반영                        |
| [Stripe Minions](https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents-part-2)       | 실패 2회 후 사람에게 인계, 정해진 절차는 코드로 실행 |
| [Spotify Honk](https://engineering.atspotify.com/2025/12/feedback-loops-background-coding-agents-part-3) | 변경 범위 검사와 실패 로그 요약                      |
| [Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)           | 시작 시 진행 상태 확인, 완료 조건 고정               |
| [OpenAI](https://openai.com/index/harness-engineering)                                                   | 문서 지도와 경로 검사                                |
| [Martin Fowler](https://martinfowler.com/articles/harness-engineering.html)                              | 실행 전 안내와 실행 후 검사 구분                     |
