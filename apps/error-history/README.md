# 오류 자동화 처리 이력

`bcsd-error-history`는 `bcsd-error-automation`이 받은 오류·Slack 요청·PR 검토 작업과 각 작업의 처리 결과(상태, 결과, 사유, PR URL, 모델 사용량, PR 검토 결정, 시각)를 보여 주는 비공개 읽기 전용 Worker입니다. 작업을 만들거나 바꾸지 않습니다.

## 인증

- Cloudflare Access 앱 정책은 `pedogunu@gmail.com` 한 명만 허용합니다.
- Worker는 플랫폼이 검증한 `ctx.access.aud`가 `CF_ACCESS_AUD`와 같고, `ctx.access.getIdentity()`의 이메일이 `ALLOWED_EMAIL`(`wrangler.jsonc`, 대소문자 무시)과 같을 때만 응답합니다. 클라이언트가 보낸 Access 헤더·쿠키는 인증 근거로 쓰지 않습니다.
- `CF_ACCESS_AUD`는 git 밖에서 관리하며 `keep_vars: true`로 보존합니다. `CF_ACCESS_AUD`·`ALLOWED_EMAIL`이 없거나 잘못되면 503, Access 컨텍스트 누락·다른 audience·다른 이메일은 403입니다.

## 경로

| 경로               | 응답                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| `GET`/`HEAD` `/`   | 단일 HTML 화면(외부 라이브러리 없음, 데이터는 textContent로만 표시)                             |
| `GET /api/history` | `ERROR_AUTOMATION` service binding의 `/history?limit=200`을 `ERROR_HISTORY_TOKEN` Bearer로 중계 |

그 밖의 경로는 404, 다른 메서드는 405, 쿼리·해시는 400입니다. 중계는 5초 기한, 2 MiB 제한, 리다이렉트 거절, JSON 형식 검사를 적용하고 실패하면 502를 돌려줍니다. 모든 응답은 private/no-store, 해시 기반 CSP, nosniff, 프레임 차단을 적용합니다. `/history` 응답 형식은 [apps/error-automation](../error-automation/README.md)을 따릅니다.

화면은 전체·종류별·상태별 건수, 종류·상태·검색어 필터, 최신순 작업 목록(KST 시각)을 보여 주고 각 행을 펼치면 모든 필드를 표시합니다.

## 배포

`ERROR_HISTORY_TOKEN`은 두 Worker만 공유하는 32자 이상 전용 값이며 다른 모니터·실행기·모델 토큰과 같으면 error-automation이 503으로 거절합니다.

```sh
pnpm --dir apps/error-automation exec wrangler secret put ERROR_HISTORY_TOKEN
pnpm --dir apps/error-history exec wrangler secret put ERROR_HISTORY_TOKEN
pnpm --dir apps/error-history exec wrangler types --include-runtime false
pnpm --dir apps/error-history typecheck
pnpm --dir apps/error-history test
pnpm --dir apps/error-history exec wrangler deploy --dry-run
pnpm --dir apps/error-history run deploy
```

error-automation의 `/history`가 배포된 뒤 이 Worker를 배포합니다.
