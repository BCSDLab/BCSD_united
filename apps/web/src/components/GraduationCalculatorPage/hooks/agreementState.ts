import { isHttpError } from 'interfaces/APIError';
import type { LanguageCode } from 'static/language';
import { getErrorStatus } from 'utils/ts/httpError';

export const agreementMessages = {
  'ko-KR': {
    title: '졸업학점 계산 동의',
    checking: '동의 여부를 확인하고 있어요.',
    required: '졸업학점을 계산하려면 학적 정보를 저장한 뒤 아래 항목에 동의해 주세요.',
    unavailable: '동의 여부를 확인하지 못했어요. 잠시 후 다시 확인해 주세요.',
    checkAgain: '동의 상태 다시 확인',
    confirm: '졸업학점 계산을 위해 내 학적 정보로 계산 자료를 생성하는 데 동의합니다.',
    agree: '동의하고 학점 계산하기',
    submitting: '동의 저장 중...',
    missingInfo: '동의를 저장하지 못했어요. 학번과 학과를 저장한 뒤 다시 시도해 주세요.',
    legacy: '기존 학점 자료가 있지만 초기화 상태가 없어 동의를 진행할 수 없어요. 고객센터에 문의해 주세요.',
    unauthorized: '로그인 상태를 확인할 수 없어요. 다시 로그인한 뒤 학점 상태를 확인해 주세요.',
    transient:
      '동의 저장 결과를 확인하지 못했어요. 입력 내용은 유지됩니다. 먼저 동의 상태를 다시 확인한 뒤, 필요하면 동의를 다시 시도해 주세요.',
  },
  'en-US': {
    title: 'Graduation credit calculation consent',
    checking: 'Checking your consent status.',
    required: 'Save your academic information, then give consent below to calculate your credits.',
    unavailable: 'Could not verify your consent status. Please check again later.',
    checkAgain: 'Check consent status again',
    confirm: 'I agree to create graduation credit calculations using my academic information.',
    agree: 'Agree and calculate credits',
    submitting: 'Saving consent...',
    missingInfo: 'Consent could not be saved. Save your student number and department, then try again.',
    legacy: 'Existing credit records have no initialization status. Consent cannot proceed; please contact support.',
    unauthorized: 'Your sign-in could not be verified. Sign in again, then check your credits.',
    transient:
      'Could not confirm whether consent was saved. Your inputs are preserved. Check consent status first, then retry consent if needed.',
  },
} as const satisfies Record<LanguageCode, Record<string, string>>;

export type AgreementFailure = 'missingInfo' | 'legacy' | 'unauthorized' | 'transient';

/** 같은 세션에서 확인한 동의는 재조회 실패가 일시적인 경우에만 유지한다. */
export function hasCurrentAgreement(isLoggedIn: boolean, agreed: boolean | undefined, error: unknown): boolean {
  if (!isLoggedIn || agreed !== true) return false;
  if (!error) return true;
  const status = getErrorStatus(error);
  if (status !== undefined) return status === 408 || status === 429 || status >= 500;

  return isHttpError(error) && (error.code === 'TIMEOUT' || error.code === 'NETWORK_ERROR');
}

export function classifyAgreementFailure(error: unknown): AgreementFailure {
  const status = getErrorStatus(error);
  if (status === 404) return 'missingInfo';
  if (status === 409) return 'legacy';
  if (status === 401 || status === 403) return 'unauthorized';

  // 500·시간 초과·연결 종료만으로는 동의 저장 여부를 판단할 수 없다.
  return 'transient';
}

export function agreementReadFailure(error: unknown): 'unauthorized' | 'legacy' | 'unavailable' {
  const type = classifyAgreementFailure(error);

  return type === 'unauthorized' || type === 'legacy' ? type : 'unavailable';
}
