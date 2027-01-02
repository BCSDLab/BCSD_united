# BCSD United

KOIN 웹앱과 관련 Worker를 함께 관리하는 Cloudflare 기반 모노레포입니다.

## 구성

```text
apps/
  web/                 TanStack Start 프론트엔드·SSR Worker
  api/                 Hono API Worker (레거시 D1 비활성, KOIN_DB 배치·식단·시내버스 API)
  batch/               JavaScript Workflows (공개 공지와 천안 시내버스 시간표)
  b-bot/               Slack 봇 Worker
  attendance/          비공개 Pi 관측 스냅샷 뷰어·오류 수신/Rocky 읽기 전용 모니터
  error-automation/    오류 웹훅 수신과 자동 수정 작업 시작
packages/
  telemetry/           공통 민감정보 마스킹
  b-bot-ai/            봇 모델 호출과 응답 검증
  b-bot-database/      봇 PostgreSQL 연결·이관 도구
scripts/
  autofix/             자동 수정 검증과 PR 발행
```

- 프론트엔드: React 19, TanStack Start/Router, React Query, Zustand, SCSS Modules + 식단 CSS Modules
- 업무 API: 기존 Java 서버(KOIN_API_V2)를 사용합니다. `apps/api`는 식단·시내버스 등 일부 API만 KOIN_DB 모드로 처리하고, 레거시 D1 API는 보존합니다.
- 도구: pnpm workspace, oxlint, oxfmt, TypeScript, ESLint·Stylelint(웹)
- 식단 화면은 끼니별 탭과 메뉴 카드를 사용하며, 사진이 미등록된 코너는 큰 이미지 자리 대신 상태 문구를 표시합니다. 등록된 사진은 확대해서 볼 수 있습니다.

## 개발 환경

Node.js `24.22.1`(`.nvmrc`), pnpm `12.16.1`(`packageManager`)을 사용합니다.

```sh
corepack pnpm install --frozen-lockfile
pnpm dev
```

| 명령             | 대상 | 주소                    |
| ---------------- | ---- | ----------------------- |
| `pnpm dev:web`   | 웹   | `http://localhost:3000` |
| `pnpm dev:api`   | API  | `http://localhost:8787` |
| `pnpm dev:b-bot` | 봇   | `http://localhost:8793` |

레거시 API를 로컬에서 실행하려면 `pnpm --filter @koin/api dev --var API_ENABLED:true`를 사용합니다.

### 로컬 설정

| 위치                    | 용도                                      |
| ----------------------- | ----------------------------------------- |
| `apps/web/.env.local`   | 공개 API 주소, Sentry DSN, 지도/분석 설정 |
| `apps/api/.dev.vars`    | JWT/CSRF 서명 키, 허용 Origin, 외부 연동  |
| `apps/b-bot/.dev.vars`  | Slack·Google·외부 서비스 설정             |
| 자동화 앱의 `.dev.vars` | 웹훅 인증, GitHub 권한                    |

`NEXT_PUBLIC_*` 값은 브라우저에 노출되므로 비밀 키를 넣지 않습니다. `.env*`, `.dev.vars*`, PEM, 데이터 스냅샷은 커밋하지 않습니다.

네이버 지도는 `NEXT_PUBLIC_NAVER_MAPS_CLIENT_ID`를 빌드 시 주입해야 합니다. 로컬은 `apps/web/.env.local`, Cloudflare는 `koin-web`의 Workers Builds 빌드 변수에 설정합니다. 런타임 변수만 바꿔서는 이미 생성된 브라우저 번들이 갱신되지 않습니다. Workers Builds 배포 빌드는 ID가 없거나 가짜 값이면 실패하며, 키가 없는 로컬·격리 빌드는 잘못된 SDK 요청을 만들지 않습니다.

다국어는 웹 빌드 변수 `NEXT_PUBLIC_I18N_ENABLED`가 정확히 `true`일 때만 켜집니다. 미설정·그 외 값은 한국어 전용입니다. Cloudflare의 `koin-web` Workers Builds 빌드 변수는 `false`로 유지하고, 로컬에서 다국어를 개발할 때만 `apps/web/.env.local`에 `true`를 설정합니다. 로컬은 개발 서버 재시작, Cloudflare는 재빌드가 필요하며, 기존 공유 캐시 HTML이 남아 있으면 만료 또는 무효화가 필요합니다. 꺼져 있을 때 일반 설정·약관 화면은 유지하고, 언어 메뉴·번역 버튼과 관련 요청은 차단합니다. 사용자의 기존 언어 쿠키·서버 선호 언어는 보존합니다.

### 식단 UI 문구

식단의 고정 문구는 `KOIN_STRINGS`에서 생성한 `apps/web/src/static/messages/`의 한국어·영어 JSON과 타입을 사용합니다. 컴포넌트는 기존 언어 상태를 읽는 `useUiText()`로 문구를 조회하고, 변수는 키별 타입에 맞춰 넘깁니다. 서버의 메뉴명·식당명과 분석 로그 값은 이 리소스에서 번역하지 않습니다.

생성물은 직접 수정하지 않습니다. `KOIN_STRINGS`의 `main`에 문자열이나 웹 생성기 변경이 반영되면 `publish-web.yml` 워크플로가 `strings/` 전체 기준으로 `apps/web/src/static/messages/`를 다시 생성해 `bot/koin-strings-web` → `develop` PR을 자동으로 생성합니다(`BCSD_UNITED_PR_TOKEN` 시크릿 설정 시).

로컬에서 직접 다시 생성할 때는 두 저장소를 나란히 둔 환경에서 이 저장소 루트에서 다음 명령을 실행합니다.

```sh
rm -rf apps/web/src/static/messages
node ../KOIN_STRINGS/generator/web/web.mjs --input ../KOIN_STRINGS/strings --output apps/web/src/static/messages
pnpm exec oxfmt --write apps/web/src/static/messages
```

## 검증

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
```

## 배포

`develop`에 병합하면 Cloudflare Workers Builds가 각 Worker를 운영 배포합니다. `preview` 브랜치는 선택적인 비운영 검증용입니다.

| Worker                  | Root directory          | 운영 배포     | `preview` 배포                       |
| ----------------------- | ----------------------- | ------------- | ------------------------------------ |
| `koin-web`              | `apps/web`              | `pnpm deploy` | `pnpm deploy:preview`                |
| `koin-api`              | `apps/api`              | `pnpm deploy` | `pnpm deploy:preview --name preview` |
| `bcsd-error-automation` | `apps/error-automation` | `pnpm deploy` | 검사만 실행                          |

웹은 `KOIN_API_ORIGIN`으로 Java API를 호출합니다. 운영은 `https://api.koreatech.in`, Preview와 로컬은 `https://api.stage.koreatech.in`입니다. stage API가 발급하는 `__Secure-koin-stage-web-*` 쿠키 이름 같은 stage 전용 값은 빌드 상수 `NEXT_PUBLIC_KOIN_ENVIRONMENT`로 고릅니다. Workers Builds의 `KOIN_PREVIEW_BRANCH` 빌드와 로컬 개발 서버는 `preview`, 나머지 빌드는 `main`입니다.

운영 웹의 SSR과 `/api`는 쿠키·인증·조건부 헤더가 없는 일부 JSON GET만 `KOIN_PUBLIC_API` 서비스 바인딩으로 `koin-api`에 직접 전달합니다. 공지 목록·시내버스·식단·날씨·학과 등 [허용 경로](apps/web/src/utils/ssr/apiTarget.ts)만 해당합니다. `X-Koin-Transport: service`는 직접 연결을, `X-Koin-Backend: workers`는 원본 호출 없이 Worker에서 응답했음을 뜻합니다. 상세·검색·쓰기·로그인 요청과 Preview는 기존 HTTP 경로를 사용합니다. 직접 연결이 실패하거나 5초 안에 응답 헤더를 받지 못하거나 5xx가 반환되면 같은 공개 GET만 기존 경로로 한 번 전달합니다. 호출자가 취소한 요청은 재전송하지 않습니다. 롤백은 웹에서 `KOIN_PUBLIC_API` 바인딩만 제거하고 재배포합니다.

웹 게시글 상세는 Java v2의 인라인 HTML과 `static.koreatech.in`·`stage-static.koreatech.in`의 `/articles/content/board_<번호>/<파일>.txt` 본문 URL을 모두 처리합니다. 정적 본문은 웹 서버 함수가 쿠키 없이 조회하며 redirect·2 MiB 초과·20초 초과·HTML/텍스트 이외 MIME을 거부합니다. 두 형식 모두 같은 HTML 정제 정책으로 렌더링합니다.

운영 `koreatech.in`과 stage `stage.koreatech.in`의 HTTP 요청과 비표준 HTTPS 포트 요청은 SSR·Java API 호출 전에 경로와 쿼리를 보존한 기본 HTTPS Origin(443)의 308로 이동합니다. 로컬 개발 서버의 `http://localhost:3000`은 그대로 사용합니다. Java API의 Origin 허용 목록을 우회하거나 웹 요청의 Origin을 임의로 바꾸지 않습니다.

iOS 분실물 유니버설 링크는 두 도메인의 `/.well-known/apple-app-site-association`에서 리다이렉트 없이 JSON으로 제공합니다. 연결 규칙을 변경할 때는 R2의 `koin-web-well-known-test`(stage)에서 먼저 검증한 뒤 `koin-web-well-known`(운영)에 반영합니다. 두 버킷 모두 객체 키는 확장자 없는 `.well-known/apple-app-site-association`입니다.

Android 분실물 앱 링크는 `https://koreatech.in/.well-known/assetlinks.json`에서 제공합니다. 운영 R2의 `.well-known/assetlinks.json`은 `in.koreatech.koin`에 링크 처리와 로그인 정보 공유를 허용하므로 stage에 복사하지 않습니다. stage는 `in.koreatech.koin.dev`의 서명 인증서 SHA-256 지문을 확인해 별도로 등록하기 전까지 404를 반환합니다.

stage는 검색 색인에서 뺍니다. `KOIN_ENVIRONMENT`가 `main`이 아닌 Worker는 SSR 응답에, stage 빌드는 `_headers`로 정적 자산에 `X-Robots-Tag: noindex, nofollow`를 붙입니다. 크롤러가 이 헤더를 읽어야 기존 색인이 지워지므로 stage `robots.txt`는 크롤링을 허용하고 sitemap은 만들지 않습니다. 봇은 [별도 안내](apps/b-bot/README.md)를 따릅니다.

stage 빌드는 브라우저 JavaScript를 축소하지 않습니다. `SENTRY_AUTH_TOKEN`이 있으면 Sentry에 소스맵을 올립니다. 토큰 유무와 관계없이 배포 전에 평문 소스맵을 지웁니다. 원본이 있는 스크립트는 소스 본문을 뺀 맵을 `apps/web/scripts/stage-maps.pub`로 암호화해 `.js` 옆에 `.js.kmap`으로 둡니다. 복호화에는 실행기가 보관하는 개인 키와 빌드의 `WORKERS_CI_COMMIT_SHA`(소문자 40자리), 해당 스크립트의 `/assets/…js` 경로가 필요합니다.

익명 SSR 페이지는 공개 `Cache-Control`과 `Vary: User-Agent`를 보냅니다. 공유 캐시된 HTML의 렌더 시각은 오래될 수 있으며, 브라우저 화면 이동은 캐시되지 않은 세션 응답의 서버 시각으로 기준을 맞춥니다.

API gateway는 원문 `/api` 접두사를 검증하며 인코딩된 다른 접두사는 404로 거부합니다. 게시글·분실물·상점 상세 URL의 ID는 양의 안전한 정수여야 합니다. 없는 분실물이나 다른 게시판 글의 ID는 404로 응답하며, 회원가입·비밀번호 찾기 URL에는 등록된 진행 단계만 허용합니다.

### 레거시 Worker API 비활성화와 복원

`koin-api` Worker는 `apps/api/wrangler.jsonc`의 `API_ENABLED`가 `"false"`라 모든 요청에 `503 API_DISABLED`로 응답합니다. 코드와 D1·R2·Queue·DO 리소스는 삭제하지 않습니다.

- 비활성 배포 전후: `wrangler queues pause-delivery koin-api-jobs`
- 복원: `API_ENABLED`를 `"true"`로 바꿔 배포한 뒤 `wrangler queues resume-delivery koin-api-jobs`

### KOIN_DB 모드 (공개 조회·식단·시내버스)

`KOIN_DB_ENABLED=true`이면 아래 API만 Worker가 처리하고 나머지 인증·쓰기는 Java로 전달합니다. D1 업무는 차단합니다. 웹 `KOIN_API_ORIGIN`은 운영 `https://api.koreatech.in`, Preview·로컬 `https://api.stage.koreatech.in`입니다.

- 운영 진입점은 AWS nginx입니다. 해당 경로만 Worker로 보내고 5xx·시간 초과는 Java가 처리합니다(`PATCH /dining/like*`는 Java로 대체하지 않음). 설정 원본은 `BCSDLab/bcsdpdevops`의 `host/koin-edge`입니다. `API_ENABLED`와 `SOURCE_SYNC_ENABLED`는 계속 `false`로 둡니다.
- KOIN_DB 조회는 고정 SELECT 전용 계정을 쓰는 AWS HTTPS 브리지로만 합니다(`dining_menus` 열 + `sold_out_source`, `dining_likes(dining_id,user_id)`, `users(id,user_type,is_deleted,is_authed,name,nickname,device_token)`, `dining_soldout_report*`, `coop_semester(id,is_applied)`·`coop_names(id,name)`·`coop_shop(id,coop_name_id,semester_id)`·`coop_opens`, `notification_subscribe(id,user_id,subscribe_type,detail_type)`). Tunnel·VPC·Hyperdrive와 `api.koreatech.in` DNS 프록시는 사용하지 않습니다.
- `GET /bus/timetable/city`: `koin-city-timetable`이 한국 시간 00:10에 천안 BIS의 400·402·405 양방향을 수집합니다. 평일·주말·공휴일·임시 표를 전부 검증한 뒤 단일 KV `koin:bus:city:v2`를 교체합니다. 갱신 실패 시 마지막 정상본을 최대 36시간 사용하고, 누락·손상·만료 시 Pi의 `bus:city:v1:<번호>:<방향>`, 그다음 Java로 돌아갑니다. 기점 기준 원시 시각에 터미널행 한기대 이동 시간은 응답 시 한 번만 더합니다. Java 경로 검색이 읽는 MongoDB는 별개입니다.
- `apps/batch`에서 `pnpm run city:deploy`는 예약·쓰기가 없는 비교용입니다. `pnpm exec wrangler deploy --config wrangler.city-bus.jsonc --env production`은 운영 수집만 배포합니다. 즉시 되돌릴 때는 해당 Workflow 예약을 비우고 실행 종료를 확인한 뒤 v2 키만 제거합니다. Pi 키를 지우거나 전체 API cron을 중지하지 않습니다.
- `GET /weather`: 매 정각 `koin-api`가 `OPEN_API_KEY_PUBLIC`으로 병천의 기상청 예보 24시간을 검증한 뒤 `koin:weather:v1`을 교체합니다. 익명·쿼리 없는 JSON 조회에만 해당 정각 스냅샷을 씁니다. 시간 불일치·실패 시 기존 Java 조회와 최대 60초 캐시(정각에 만료)로 돌아갑니다. 시간별 Java 예보는 이 복구 경로에 필요합니다.
- `GET /depts`: 15분마다 Java 응답을 `BATCH_KV`에 게시합니다. 누락·KV 오류·수집 후 1시간 경과 시 Java가 응답합니다.
- 익명 공개 GET은 [참조 데이터](apps/api/src/koin-db/public-reference.ts), [상점·모집](apps/api/src/koin-db/public-catalog.ts), [공지·배너·복덕방](apps/api/src/koin-db/public-campus.ts), [학사·교통](apps/api/src/koin-db/public-schedules.ts)의 경로·쿼리 허용 목록만 지역별 Cache API를 사용합니다. 첫 응답은 Java(`X-Koin-Backend: aws`), 적중은 `workers`입니다. 버전·공지는 30초, 날씨는 최대 60초(정각 이전), 학과·학기는 5분입니다. 인증·조건부 요청, 개인화·조회수·검색 통계는 공유하지 않습니다.
- 운영 nginx는 `/etc/nginx/koin-edge/`의 `depts-location.conf` → `reference-location.conf` → `catalog-location.conf`를 각각 사용합니다. 익명 GET의 상태·본문을 Java와 비교하고 쿠키·인증 요청이 Java로 가는지 확인합니다. 오류율·p95·원본 요청량이 악화되면 해당 include만 제거하고 운영 설정으로 `nginx -t` 후 reload합니다. 버스·식단과 원본 전용 `/_koin_api/`는 독립적으로 유지합니다.
- 비용은 같은 길이·요일의 전환 전후 구간을 비교합니다. nginx 공개 경로 요청·전송량과 Java 원본 호출, 오류율에 더해 Workers 요청·CPU, Workflows 실행, KV·R2·DO·D1 사용량을 같은 구간으로 집계합니다. AWS 진입점과 인스턴스가 유지되므로 캐시 적중 건수는 청구액 절감분과 다릅니다.
- 시내버스 실시간은 Durable Object `CITY_BUS`(`cheonan`)가 TAGO(`TAGO_SERVICE_KEY`, 천안 34010)로 만듭니다. 7개 정류소 경유 노선은 하루 한 번 받고, 운행 시간(KV 시간표 첫차-15분~막차+120분)에만 1분 cron이 노선 위치를 조회해 정류소 도착을 DO SQLite에 8주 보관합니다. `CITY_BUS_TRACKING`: `location`(기본, 위치 API 실패 시 30분간 도착 API로 대체)·`arrival`·`off`.
- `GET /bus?bus_type=city`: 위치 기록은 최대 150초만 사용합니다. 도착 API는 정류소별 동시 호출을 합치고 성공 60초·실패 30초를 캐시합니다. 직전 성공이 3분 미만이면 재조회에 최대 1.5초만 기다린 뒤 절대 도착 시각에서 남은 시간을 다시 계산합니다. 이미 도착한 차는 제외하며 유효한 대체값이 없거나 다른 `bus_type`·비정규 파라미터면 Java로 전달합니다. `GET /bus/city/arrival-history?station=&direction=north|south&bus_number=&weeks=1..8`은 지난 주들의 같은 요일 현재 시각 ±30분 실제 도착입니다.
- 식단 원본은 학교 인증을 사용하는 AWS `KOIN_BATCH`가 MySQL에 저장합니다. `koin-api`의 1분 cron은 KST 어제~6일 뒤 메뉴를 브리지에서 날짜별 `DINING` Durable Object로 가져옵니다. 좋아요는 DO만 씁니다. 변경 시 DO alarm이 KV(`koin:dining:v1:<날짜>`)를 다시 씁니다. 원문·번역 표시명은 분리하고 번역 버전은 메뉴 내용만 기준으로 계산합니다.
- `GET /dinings`: 익명은 KV, 로그인은 DO의 `is_liked`. `PATCH /dining/like`, `/dining/like/cancel`: Java와 같은 권한·오류 JSON. Bearer는 `KOIN_JWT_SECRET`(Java `jwt.secret-key`)로 검증하고 회원 상태는 브리지 `/users`(30초 캐시)로 확인합니다. 웹 쿠키는 Java `GET /v2/web/auth/session`으로 세션·출처를 확인하고 CSRF 토큰을 비교합니다.
- 품절·사진·품절 제보 소유권(`KOIN_DINING_COOP_OWNER=true` + nginx `$koin_dining_coop_owner 1`): DO `coop` 인스턴스가 원본입니다. Worker 처리: `PATCH /coop/dining/soldout|image`, `GET /coop/dining/excel|image`, `GET /dinings/search`(COOP), `POST /dinings/{id}/soldout-reports`(STUDENT), `/internal/dining/soldout-reports/**`(`X-Koin-Service-Token` = `DINING_REPORT_BOT_TOKEN`), `GET /admin/dining/soldout-reports[/{id}]`(ADMIN). 품절·사진 FCM은 Java와 같은 조건·장소별 2시간 제한으로 직접 보냅니다(`FCM_PROJECT_ID`·`FCM_CLIENT_EMAIL`·`FCM_PRIVATE_KEY`, MySQL `notification` 이력은 남기지 않음).
- 가져오기(workers.dev, `Authorization: Bearer <KOIN_DB_BRIDGE_TOKEN>`, 반복 실행 안전): 좋아요 `POST /internal/workers/dining-likes/import?from=YYYY-MM-DD&to=YYYY-MM-DD`(최대 62일), 품절·제보 `POST /internal/workers/dining-coop/import`(재전환은 `?force=1`). 완료된 가져오기에 뒤늦게 도착한 페이지는 `409 DINING_COOP_ALREADY_IMPORTED`로 거부하여 전환 후 저장한 사진·품절·제보를 보존합니다.
- 소유권 전환 순서: 브리지·권한 배포 → Worker 배포(플래그·시크릿) → nginx `$koin_dining_coop_owner 1`(가져오기 전 coop 쓰기는 503) → 수 초 뒤 coop 가져오기. 되돌림: nginx 0 + 플래그 `false`(다음 cron에 MySQL 값). 전환 중 DO에서만 생긴 제보·품절·사진은 MySQL로 돌아가지 않습니다.

### 버스 시간표

버스 시간표 바로가기는 이 브라우저에서 마지막으로 본 탭을 엽니다. 시내버스는 노선·방향·정류장, 대성고속은 방면, 셔틀은 노선 분류·노선·등하교 방향이나 회차를 기억합니다. 이전 노선에 안내를 표시하고, 운행 목록에서 사라진 셔틀은 목록으로 돌아갑니다.

지난 도착 기록은 같은 요일 현재 시각 전후 30분의 운행 기록입니다. 정류장 도착을 직접 관측하지 못해 당시 운행 정보로 추정한 시각에는 ‘약’을 표시합니다.

### 아우누리 공개 공지 수집

`apps/batch`의 `koin-notice-batch`는 일반·장학·학사 공지만 수집하는 JavaScript Worker입니다. 한국 시간 09·12·15·18·21시에 각 게시판 60행(고정글 포함)의 본문과 첨부를 읽습니다. 학교 로그인과 DB 비밀번호는 사용하지 않습니다. 취업·현장실습·학생생활은 [KOIN_BATCH](https://github.com/BCSDLab/KOIN_BATCH)가 계속 담당합니다. 게시글 ID와 검색·조회 통계는 Java/MySQL이 관리하고, D1에는 일간 요약용 수집 완료 기록을 보냅니다.

- `apps/batch`에서 `pnpm run deploy`는 예약과 쓰기 권한이 없는 비교용 Worker만 배포합니다. `pnpm exec wrangler workflows trigger koin-public-notices-shadow`로 수집하고 `pnpm exec wrangler workflows instances describe koin-public-notices-shadow latest`로 결과를 확인합니다. 비공개 R2 `koin-public-notices-shadow`의 `runs/<실행 ID>/<게시판 ID>.json`을 기존 수집 결과와 비교합니다. 비교용 데이터는 3일 뒤 만료합니다.
- `pnpm exec wrangler deploy --env stage`는 스테이지 전용입니다. `pnpm exec wrangler workflows trigger koin-public-notices-stage '{"commit":true}' --env stage`는 스테이지 Java에만 저장합니다. 운영과 서로 다른 `NOTICE_INGEST_TOKEN`(32바이트 난수의 소문자 16진수)을 사용하며, Java에는 해당 문자열의 SHA-256 검증값만 둡니다. 스테이지에서는 알림과 요약 전송을 하지 않습니다.
- 운영은 Java 조회·저장과 스테이지 재실행을 확인하고 AWS 수집이 끝난 뒤 전환합니다. 기존 크론의 명령 앞에 `KOIN_PUBLIC_NOTICE_OWNER=worker`를 설정하고 `pnpm exec wrangler deploy --env production`을 실행합니다. `NOTICE_SLACK_WEBHOOK`은 버스·생협·강의 승인 알림 전용입니다. 원문은 내용 해시로만 읽을 수 있고 첨부 링크는 학교 주소를 유지합니다. 운영·스테이지의 `runs/` 기록만 7일 후 만료합니다.
- 되돌릴 때는 운영 Workflow의 `schedules`를 비워 다시 배포하고 진행 중인 실행이 없는지 확인한 뒤 AWS 크론에서 소유자 변수를 제거합니다. 기존 본문을 읽는 Worker와 R2는 유지합니다. 저장 도중 실패한 게시판은 다음 수집에서 다시 처리하며 기존 글에는 신규 알림을 보내지 않습니다.

### 오늘의 주요 소식 · 공지 요약과 영어 번역

메인에는 한국 시간 기준 하루에 한 편의 **오늘의 주요 소식**이 올라옵니다. 아우누리의 공개 일반·장학·학사 게시판에서 당일 조회수가 높은 공지 최대 3건을 골라 한영 기사로 엮습니다. 코인 합산 조회수는 쓰지 않습니다. 동률이면 코인 게시글 번호가 큰 순서로 고릅니다. 원문 공지를 펼치면 각 링크와 아우누리 조회수를 확인할 수 있습니다.

개별 공지는 코인에 등록될 때마다 요약과 영어 번역을 준비합니다. 일반·장학·학사 공지는 게시판별 저장 직후 대기열에 넣고, 매분 다른 게시판과 누락된 공지까지 공개 목록에서 확인합니다. 같은 공지를 다시 수집해도 원문이 같으면 기존 결과를 사용합니다. 공지 상세를 열어야 처리가 시작되는 것은 아닙니다. 준비 중인 새 공지를 열어 두면 원문 조회수를 올리지 않고 15초마다 최대 20회 저장된 결과를 확인합니다.

메인 기사는 한국 시간 매일 18:30에 그날 수집을 마친 공지로 작성합니다. 실패와 중복 실행을 포함해 하루 한 번만 시도합니다. 이후 공지가 올라오거나 순위가 바뀌어도 다시 쓰지 않습니다. 새 기사가 발행되기 전까지 직전 기사를 실제 발행일과 함께 보여주며, 인용한 공지가 철회되거나 원문이 달라지면 숨깁니다. 열어 둔 홈은 18:31·19:00·자정에 저장된 기사만 다시 확인합니다. 메인 조회는 공지 상세의 조회수를 올리지 않습니다.

본문이 포스터뿐인 공지도 이미지의 글자를 읽어 요약합니다. 수집기가 HTML 서식만 바꿔도 제목·본문 글자·링크·이미지 순서가 같으면 한국어 요약을 유지합니다. 영어 번역이 준비된 공지는 상세에서 한국어와 영어를 전환할 수 있습니다. 아우누리의 머리말 스크립트만 바뀌면 번역을 유지하고 제목·본문·링크·이미지가 달라지면 이전 번역을 노출하지 않습니다. 첨부파일은 원본을 유지합니다.

- `apps/api/drizzle`의 `0006_notice_summaries.sql`부터 `0012_notice_lease_precision.sql`까지 웹과 공유하는 D1에 순서대로 적용합니다. 운영·테스트 DB는 분리합니다. 원문과 기존 `article_ai_summaries`는 덮어쓰지 않습니다.
- `pnpm --dir apps/api notice:deploy`는 전용 Worker `koin-notice-summary`만 배포합니다. 이 Worker와 Rocky Desktop의 `~/.local/share/koin-notice-summary/executor.token`에 같은 전용 `NOTICE_EXECUTOR_TOKEN`을 별도 등록합니다(무작위 32바이트를 소문자 16진수로 변환, 파일 권한 0600). 일반 API·오류 자동화·모델 키와 공유하지 않습니다.
- `NOTICE_BATCH_TOKEN`은 요약 Worker와 운영 수집기 사이의 전송 전용 키입니다. 공개 게시판 3개의 저장과 철회 확인을 모두 마친 수집기만 당일 조회수를 전달합니다. 공지가 없는 날도 완료를 알립니다. 당일 완료 기록이 없으면 직전 기사 인용 공지의 철회·정정만 확인하고 새 글은 작성하지 않습니다.
- `pnpm --dir apps/api notice:build`로 실행기를 빌드하고 Rocky Desktop에서 `apps/api/scripts/install-notice-summary.sh`에 `dist/notice-runner.mjs` 경로를 넘깁니다. 매분 `run --notices`로 개별 공지를 처리하며 대기 중인 작업이 없으면 모델을 부르지 않습니다. `run --daily`는 18:30에 수집 결과를 대조하고 메인 기사를 작성합니다. 00:01의 `run --metrics`는 사용량 지표만 갱신합니다.
- 전용 Worker가 코인 공개 목록과 수집 결과를 대조해 요약·번역·기사 작성, 검증과 저장을 담당합니다. Rocky Desktop은 인증된 연결로 Luna 호출을 중계합니다. 본문에 글이 없으면 학교 포털의 공개 포스터를 읽습니다. 첨부파일이나 본문 링크는 열지 않습니다. 메인에서는 모델을 호출하지 않습니다.
- `~/.local/share/koin-notice-summary/run --backfill 2026-12`는 한국 시간 기준 해당 월의 누락분과 정정본을 처리합니다. 원문이 같은 요약과 번역은 모델을 다시 호출하지 않고 재사용합니다. `run --status`로 실행 중에도 처리 현황을 확인합니다.
- `notice_ai_usage`에서 `summary`, `translation_en`(포스터 문자 인식 포함), `daily_news`(한영 기사)를 구분합니다. 실패·재선별을 포함한 시도별 모델, 호출 수, 입력·캐시·출력 토큰과 호출별 `usage_json`을 저장합니다. 캐시 읽기는 입력에 이미 포함됩니다. 측정 불가 호출은 `unmetered_calls`로 구분합니다.
- Grafana 대시보드는 `apps/api/scripts/notice-summary.grafana.json`입니다. API 환산액은 [GPT-6 Luna 단가](https://developers.openai.com/api/docs/models/gpt-6-luna)로 계산한 추정치이며 구독 실청구액이 아닙니다. 입력·캐시·출력 사용량을 확인할 수 없으면 금액을 표시하지 않습니다.

## 오류 추적

- Worker/API/SSR 오류: Cloudflare Issues
- 브라우저 오류·세션 리플레이: Sentry (`koin-united-prod`, `koin-united-preview`)
- 자동 수정: [apps/error-automation](apps/error-automation/README.md)

## 제품 개발 운영

신기능·통일성 리디자인·에러 대응의 역할, 디자인 시스템 규칙, 플랫폼 실행 하니스는 [docs/product-development](docs/product-development/README.md)를 따릅니다.

기여 방법은 [CONTRIBUTING.md](./CONTRIBUTING.md)를 참고하세요.
