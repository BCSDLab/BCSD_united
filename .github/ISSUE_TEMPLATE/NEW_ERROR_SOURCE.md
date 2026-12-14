---
name: 백엔드·Android 오류 자동화 연동 요청
about: 새 오류 출처·저장소·독립 검증 프로필을 구현할 담당자와 계약을 등록합니다
title: ''
labels: ''
assignees: ''
---

## 범위

<!-- 이 양식은 구현 접수 창구입니다. 작성만으로 저장소 접근·실행·자동 merge 권한이 열리지 않습니다. 대상별로 이슈를 분리하세요. -->

- [ ] BCSDLab/BCSD_united의 apps/api
- [ ] BCSDLab/KOIN_API_V2 (Spring/Java)
- [ ] BCSDLab/KOIN_ANDROID (추후 Kotlin/Android 연동)
- [ ] 그 외 대상: 별도 범위·권한 검토 필요

- 제공자 / 오류 출처 (예: Datadog Error Tracking):
- 대상 저장소 (owner/repo) 및 출처 브랜치 → PR 대상 브랜치:
- 필요한 실행기 검증 프로필 (예: Java 17 / Gradle):
- 담당 팀 / 소유자 (@계정):
- 읽기·수정 허용 소스/새 회귀 테스트 경로와 계속 보호할 경로:
- 운영 API 접근과 저장소 PR 작성 중 필요한 범위:
- GitHub App 설치·브랜치 보호·검증 환경을 승인할 운영 담당자:

## 인증과 canonical 근거

- 웹훅 인증 방식 (서명 또는 전용 헤더; 제공자가 보장하는 범위):
- 공식 API의 canonical 이슈·발생 조회 경로와 필요한 최소 읽기 권한:
- 고정 식별자 범위(조직/프로젝트/서비스/이슈 ID)와 중복 방지 키:
- 안전한 진단 경계(마스킹, 크기·보존 상한, 소스 프레임·route 검증):

## 비식별 예시

<!-- 실제 토큰, 사용자 정보, 요청 본문·헤더·URL, 원문 로그/스택을 넣지 마세요. 식별자를 가린 합성 입력과 기대되는 수락/거부 결과를 첨부하세요. -->

## 로컬 검증 계획

- 인증 오류·위조/중복·범위 밖 프로젝트·canonical 불일치 fixture:
- 새 실패→수정 후 통과 회귀, 기존 native fixture 및 security 테스트:
- 네트워크 없는 독립 검증 전략(외부 서비스/Testcontainers 의존, 고정 도구 이미지, 실행 시간·자원 한도):
- 운영 비밀 없이 수행할 검사와 관리자에게 필요한 원격 설정:

[확장 계약](https://github.com/SimYunSup/koin-harness/blob/main/packages/autofix/EXTENDING.md)을 읽고 제안해 주세요. 제안만으로 운영 활성화·권한 부여가 이루어지지 않습니다.
