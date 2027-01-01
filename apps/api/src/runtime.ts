import type { Database } from '@api/db/client';
import type { Job } from '@api/jobs';
import type { CityBusDurableObject } from '@api/koin-db/city-bus-object';
import type { DiningDurableObject } from '@api/koin-db/dining-object';

export interface Principal {
  id: number;
  userType: 'GENERAL' | 'STUDENT' | 'COUNCIL' | 'OWNER' | 'ADMIN' | 'COOP';
  sessionId?: string;
}

export interface Bindings {
  DB: D1Database;
  FILES: R2Bucket;
  NOTICES?: R2Bucket;
  COORDINATOR: DurableObjectNamespace;
  COMMUNITY_CHAT: DurableObjectNamespace;
  JOBS: Queue<Job>;
  ENVIRONMENT: 'development' | 'preview' | 'production';
  /** 업무 API 실행 여부. 정확히 'true'일 때만 실행하며 그 외는 비활성(기본). 판정은 api-gate.ts의 isApiEnabled. */
  API_ENABLED?: string;
  /** 익명 공개 조회 HTTPS bridge·Java 프록시 경로. 활성화하면 레거시 D1 업무는 항상 차단한다. */
  KOIN_DB_ENABLED?: string;
  KOIN_NOTICE_READS?: string;
  KOIN_NOTICE_PROXY_IP?: string;
  KOIN_DB_BRIDGE_URL?: string;
  KOIN_DB_BRIDGE_TOKEN?: string;
  KOIN_AWS_ORIGIN?: string;
  /** 배치 종합 KV(koin-school-batch). 식단 스냅샷 키는 koin:dining:v1:YYYY-MM-DD(DINING DO가 쓴다). */
  BATCH_KV?: KVNamespace;
  /**
   * 식단·좋아요 원본 Durable Object. 이름 = KST 날짜, "index" = 식단 ID → 날짜 색인,
   * "coop" = 품절·사진·품절 제보·알림 outbox(KOIN_DINING_COOP_OWNER일 때).
   */
  DINING?: DurableObjectNamespace<DiningDurableObject>;
  /** 정확히 'true'면 품절·사진·품절 제보를 DO가 소유한다(MySQL 품절·사진 동기화 중단). 되돌림은 'false'. */
  KOIN_DINING_COOP_OWNER?: string;
  /** 천안 시내버스 실시간·도착 이력 원본 Durable Object. 인스턴스 이름 = "cheonan". */
  CITY_BUS?: DurableObjectNamespace<CityBusDurableObject>;
  /** data.go.kr TAGO 인증키(Decoding). 버스도착·정류소·위치·노선정보 API. */
  TAGO_SERVICE_KEY?: string;
  /** 시내버스 이력 수집 방식: location(기본)·arrival·off. city-bus-live.ts trackingMode. */
  CITY_BUS_TRACKING?: string;
  /** Java jwt.secret-key. 앱 Bearer·웹 access 토큰 검증용. */
  KOIN_JWT_SECRET?: string;
  SERIALIZED?: boolean;
  JWT_SECRET?: string;
  WEB_CSRF_SECRET?: string;
  AUTH_ALLOWED_ORIGINS?: string;
  /** KOIN_DB 게이트웨이 응답에만 CORS를 허용할 추가 출처(JSON 배열 또는 쉼표 구분). 웹 세션 신뢰 출처와 별개다. */
  GATEWAY_CORS_ORIGINS?: string;
  WEB_COOKIE_SECURE?: string;
  WEB_COOKIE_SAME_SITE?: string;
  WEB_COOKIE_DOMAIN?: string;
  WEB_COOKIE_PREFIX?: string;
  WEB_ACCESS_TTL_SECONDS?: string;
  WEB_REFRESH_TTL_SECONDS?: string;
  NATIVE_ACCESS_TTL_SECONDS?: string;
  NEXT_PUBLIC_SENTRY_DSN?: string;
  NEXT_PUBLIC_SENTRY_ENVIRONMENT?: string;
  NEXT_PUBLIC_SENTRY_RELEASE?: string;
  R2_FILES_PUBLIC_URL?: string;
  API_PUBLIC_URL?: string;
  UPLOAD_SIGNING_SECRET?: string;
  SOURCE_SYNC_SECRET?: string;
  SOURCE_SYNC_ENABLED?: string;
  NAVER_ACCESS_KEY?: string;
  NAVER_SECRET_KEY?: string;
  NAVER_SMS_API_URL?: string;
  NAVER_SMS_SERVICE_ID?: string;
  NAVER_SMS_FROM?: string;
  FCM_PROJECT_ID?: string;
  FCM_CLIENT_EMAIL?: string;
  FCM_PRIVATE_KEY?: string;
  FCM_KOIN_URL?: string;
  SLACK_KOIN_EVENT_NOTIFY_URL?: string;
  SLACK_KOIN_OWNER_EVENT_NOTIFY_URL?: string;
  SLACK_KOIN_SHOP_REVIEW_NOTIFY_URL?: string;
  SLACK_KOIN_LOST_ITEM_NOTIFY_URL?: string;
  SLACK_LOGGING_ERROR_URL?: string;
  OPEN_API_KEY_PUBLIC?: string;
  OPEN_API_KEY_TMONEY?: string;
  ADDRESS_API_URL?: string;
  ADDRESS_API_KEY?: string;
  TOSS_SECRET_KEY?: string;
  TOSS_API_TIMEOUT_MS?: string;
  TOSS_PAYMENT_API_BASE_URL?: string;
  UPSTAGE_API_KEY?: string;
  DINING_REPORT_BOT_TOKEN?: string;
  EMAIL_FROM?: string;
  USER_MAX_VERIFICATION_COUNT?: string;
  CLOUDFLARE_FILES_ZONE_ID?: string;
  CLOUDFLARE_CACHE_PURGE_TOKEN?: string;
  KOIN_ADMIN_REVIEW_URL?: string;
  SLACK_LOST_ITEM_WEBHOOK?: string;
  ADMIN_SHOP_URL?: string;
  TEAM_RECRUITMENT_OUTBOX_ENABLED?: string;
  TEAM_RECRUITMENT_OUTBOX_BATCH_SIZE?: string;
  TEAM_RECRUITMENT_OUTBOX_MAX_ATTEMPTS?: string;
  TEAM_RECRUITMENT_OUTBOX_LEASE_SECONDS?: string;
  TEAM_RECRUITMENT_OUTBOX_RETRY_BACKOFF_SECONDS?: string;
  TEAM_RECRUITMENT_OUTBOX_MAX_RETRY_BACKOFF_SECONDS?: string;
  ARTICLE_AI_SUMMARY_ENABLED?: string;
  ARTICLE_AI_SUMMARY_MODEL?: string;
  ARTICLE_AI_SUMMARY_PROMPT_VERSION?: string;
  ARTICLE_AI_SUMMARY_BATCH_SIZE?: string;
  ARTICLE_AI_SUMMARY_MAX_RETRY_COUNT?: string;
  ARTICLE_AI_SUMMARY_MAX_REFINEMENT_RETRY_COUNT?: string;
  ARTICLE_AI_SUMMARY_LOCK_MINUTES?: string;
  ARTICLE_AI_SUMMARY_RETRY_BACKOFF_MINUTES?: string;
  ARTICLE_AI_SUMMARY_MAX_RETRY_BACKOFF_MINUTES?: string;
  ARTICLE_AI_SUMMARY_MAX_DOCUMENTS_PER_ARTICLE?: string;
  ARTICLE_AI_SUMMARY_MAX_DOCUMENT_BYTES?: string;
  ARTICLE_AI_SUMMARY_FAILED_RETRY_WINDOW_START_HOUR?: string;
  ARTICLE_AI_SUMMARY_FAILED_RETRY_WINDOW_END_HOUR?: string;
  ARTICLE_AI_SUMMARY_SCHEDULER_FIXED_DELAY_MS?: string;
  ARTICLE_AI_SUMMARY_CHAT_REQUEST_TIMEOUT_SECONDS?: string;
  ARTICLE_AI_SUMMARY_DOCUMENT_DOWNLOAD_TIMEOUT_SECONDS?: string;
  ARTICLE_AI_SUMMARY_DOCUMENT_PARSE_REQUEST_TIMEOUT_SECONDS?: string;
  ARTICLE_AI_SUMMARY_DOCUMENT_PARSE_MIN_INTERVAL_MILLIS?: string;
  ARTICLE_AI_SUMMARY_DOCUMENT_PARSE_OCR_MODE?: string;
  ARTICLE_AI_SUMMARY_ALLOWED_CONTENT_URL_PREFIXES?: string;
  ARTICLE_AI_SUMMARY_ALLOWED_DOCUMENT_URL_PREFIXES?: string;
  EMAIL?: {
    send(message: { to: string; from: string; subject: string; html: string }): Promise<{ messageId: string }>;
  };
}

export type ApiEnv = {
  Bindings: Bindings;
  Variables: {
    db: Database;
    principal: Principal | null;
  };
};
