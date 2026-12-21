export const LANGUAGE_CODES = ['ko-KR', 'en-US'] as const;

export type LanguageCode = (typeof LANGUAGE_CODES)[number];

export const DEFAULT_LANGUAGE: LanguageCode = 'ko-KR';

export const I18N_ENABLED = process.env.NEXT_PUBLIC_I18N_ENABLED === 'true';

// 언어 목록을 받기 전이나 받지 못했을 때 보여줄 고유 표기 이름. API의 `name`과 같다.
export const LANGUAGE_NATIVE_NAMES: Record<LanguageCode, string> = {
  'ko-KR': '한국어',
  'en-US': 'English',
};

// 로그 value는 화면 표기와 관계없이 명세의 표준 이름으로 보낸다
export const LANGUAGE_LOG_VALUES: Record<LanguageCode, string> = {
  'ko-KR': '한국어',
  'en-US': '영어',
};
