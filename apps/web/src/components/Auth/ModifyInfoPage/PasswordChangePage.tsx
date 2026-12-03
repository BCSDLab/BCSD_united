import { useState } from 'react';
import { cn, sha256 } from '@bcsdlab/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useForm, useWatch } from 'react-hook-form';

import { updatePassword } from 'api/auth';
import { authQueryKeys } from 'api/auth/queries';
import BlindIcon from 'assets/svg/blind-icon.svg';
import ChevronLeft from 'assets/svg/Login/chevron-left.svg';
import ErrorIcon from 'assets/svg/Login/error.svg';
import ShowIcon from 'assets/svg/show-icon.svg';
import { validatePassword } from 'components/Auth/ModifyInfoPage/passwordRules';
import useCheckPassword from 'components/layout/Header/hooks/useCheckPassword';
import Button from 'components/ui/Button';
import { isHttpError, isKoinError } from 'interfaces/APIError';
import ROUTES from 'static/routes';
import useLogger from 'utils/hooks/analytics/useLogger';
import { useUser } from 'utils/hooks/state/useUser';
import { hasInAppHistory } from 'utils/ts/inAppNavigation';
import showToast from 'utils/ts/showToast';

import styles from './PasswordChangePage.module.scss';

interface AuthenticationValues {
  currentPassword: string;
}

interface PasswordValues {
  password: string;
  passwordConfirm: string;
}

export default function PasswordChangePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const logger = useLogger();
  const { data: userInfo } = useUser();
  const [step, setStep] = useState<1 | 2>(1);
  const [visible, setVisible] = useState({ current: false, password: false, confirm: false });
  const authenticationForm = useForm<AuthenticationValues>({
    mode: 'onChange',
    defaultValues: { currentPassword: '' },
  });
  const passwordForm = useForm<PasswordValues>({
    mode: 'onChange',
    defaultValues: { password: '', passwordConfirm: '' },
  });
  const [password, passwordConfirm] = useWatch({
    control: passwordForm.control,
    name: ['password', 'passwordConfirm'],
  });
  const {
    mutate: checkPassword,
    isPending,
    reset,
    error,
    errorMessage,
  } = useCheckPassword(() => {
    authenticationForm.reset();
    setVisible({ current: false, password: false, confirm: false });
    setStep(2);
  });
  const { status, mutate } = useMutation({
    mutationFn: updatePassword,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: authQueryKeys.all });
      showToast('success', '비밀번호를 변경했습니다.');
      router.navigate({ href: ROUTES.Main(), replace: true });
      logger.actionEventClick({
        event_name: 'DA2',
        event_label: 'account__password_change__password_change__confirm__click',
        value: '비밀번호 수정 완료',
      });
    },
    onError: (error) => {
      if ((isKoinError(error) || isHttpError(error) || error instanceof Error) && error.message) {
        showToast('error', error.message);
      }
      logger.actionEventClick({
        event_name: 'DA2',
        event_label: 'account__password_change__password_change__confirm__click',
        value: '비밀번호 수정 실패',
      });
    },
  });
  const onAuthenticate = authenticationForm.handleSubmit(async ({ currentPassword }) => {
    if (isPending) return;
    checkPassword({ password: await sha256(currentPassword) });
  });
  const onSubmitPassword = passwordForm.handleSubmit(async (values) => {
    if (status === 'pending') return;
    mutate({ new_password: await sha256(values.password) });
  });
  const onBack = () => {
    if (step === 2) {
      passwordForm.reset();
      reset();
      setVisible({ current: false, password: false, confirm: false });
      setStep(1);
    } else if (hasInAppHistory()) {
      router.history.back();
    } else {
      router.navigate({ href: ROUTES.Setting(), replace: true });
    }
  };
  const busy =
    authenticationForm.formState.isSubmitting ||
    passwordForm.formState.isSubmitting ||
    isPending ||
    status === 'pending';
  const isFormValid = step === 1 ? authenticationForm.formState.isValid : passwordForm.formState.isValid;
  const passwordError = passwordConfirm ? passwordForm.formState.errors.passwordConfirm?.message : undefined;
  const isMismatch = passwordConfirm !== '' && password !== passwordConfirm;
  const actionLabel = step === 1 ? '다음' : '완료';
  const toggle = (field: keyof typeof visible) =>
    setVisible((previous) => ({ ...previous, [field]: !previous[field] }));

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button type="button" onClick={onBack} disabled={busy} className={styles.back} aria-label="뒤로가기">
          <ChevronLeft />
        </button>
        <h1 className={styles.title}>비밀번호 변경</h1>
      </header>
      <div className={styles.progress}>
        <div className={styles['progress__label']}>
          <h2>{step === 1 ? '1. 계정 인증' : '2. 비밀번호 변경'}</h2>
          <span>{step} / 2</span>
        </div>
        <progress className={styles['progress__bar']} value={step} max={2} aria-label="비밀번호 변경 진행 단계" />
      </div>
      <form
        key={step}
        className={styles.form}
        onSubmit={step === 1 ? onAuthenticate : onSubmitPassword}
        aria-busy={busy}
        noValidate
      >
        {step === 1 ? (
          <div className={styles.fields}>
            <div className={styles.field}>
              <label htmlFor="password-change-id" className={styles.label}>
                아이디
              </label>
              <input
                id="password-change-id"
                className={`${styles.input} sentry-mask`}
                value={userInfo?.login_id ?? ''}
                readOnly
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="current-password" className={styles.label}>
                현재 비밀번호
              </label>
              <input
                {...authenticationForm.register('currentPassword', {
                  required: true,
                  onChange: () => {
                    if (error) reset();
                  },
                })}
                id="current-password"
                type={visible.current ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="현재 비밀번호를 입력해주세요."
                className={cn({ [styles.input]: true, [styles['input--invalid']]: !!error, 'sentry-mask': true })}
                aria-invalid={!!error}
                aria-describedby={error ? 'current-password-error' : undefined}
              />
              <button
                type="button"
                className={styles.toggle}
                onClick={() => toggle('current')}
                aria-label={visible.current ? '현재 비밀번호 숨기기' : '현재 비밀번호 보기'}
                aria-pressed={visible.current}
              >
                {visible.current ? <ShowIcon /> : <BlindIcon />}
              </button>
              {!!error && (
                <p id="current-password-error" className={styles.error} role="alert">
                  <ErrorIcon />
                  {isKoinError(error) ? errorMessage : '비밀번호 확인에 실패했습니다. 다시 시도해주세요.'}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className={styles.fields}>
            <div className={styles.field}>
              <label htmlFor="new-password" className={styles.label}>
                새 비밀번호
              </label>
              <input
                {...passwordForm.register('password', {
                  required: true,
                  validate: validatePassword,
                  deps: ['passwordConfirm'],
                })}
                id="new-password"
                type={visible.password ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="새 비밀번호를 입력해주세요."
                className={`${styles.input} sentry-mask`}
                aria-invalid={!!passwordForm.formState.errors.password}
                aria-describedby="password-requirements"
              />
              <button
                type="button"
                className={styles.toggle}
                onClick={() => toggle('password')}
                aria-label={visible.password ? '새 비밀번호 숨기기' : '새 비밀번호 보기'}
                aria-pressed={visible.password}
              >
                {visible.password ? <ShowIcon /> : <BlindIcon />}
              </button>
            </div>
            <ul id="password-requirements" className={styles.requirements} aria-label="비밀번호 조건">
              {[
                { label: '영어 포함', valid: /[A-Za-z]/.test(password) },
                { label: '숫자 포함', valid: /\d/.test(password) },
                { label: '특수문자 포함', valid: /[!@#$%^&*()\-_=+{}[\]|;:'",.<>/?`~\\]/.test(password) },
                { label: '8자에서 18자 이내', valid: password.length >= 8 && password.length <= 18 },
              ].map(({ label, valid }) => (
                <li key={label} className={cn({ [styles.requirement]: true, [styles['requirement--valid']]: valid })}>
                  <span aria-hidden>✓</span>
                  {label}
                  <span className={styles['sr-only']}>{valid ? '충족' : '미충족'}</span>
                </li>
              ))}
            </ul>
            <div className={styles.field}>
              <label htmlFor="new-password-confirm" className={styles.label}>
                새 비밀번호 확인
              </label>
              <input
                {...passwordForm.register('passwordConfirm', {
                  required: true,
                  validate: (value, values) => value === values.password || '입력하신 비밀번호가 일치하지 않습니다.',
                })}
                id="new-password-confirm"
                type={visible.confirm ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="새 비밀번호를 다시 입력해주세요."
                className={cn({ [styles.input]: true, [styles['input--invalid']]: isMismatch, 'sentry-mask': true })}
                aria-invalid={isMismatch}
                aria-describedby={passwordError ? 'password-change-error' : undefined}
              />
              <button
                type="button"
                className={styles.toggle}
                onClick={() => toggle('confirm')}
                aria-label={visible.confirm ? '새 비밀번호 확인 숨기기' : '새 비밀번호 확인 보기'}
                aria-pressed={visible.confirm}
              >
                {visible.confirm ? <ShowIcon /> : <BlindIcon />}
              </button>
              {passwordError && (
                <p id="password-change-error" className={styles.error} role="status">
                  <ErrorIcon />
                  {passwordError}
                </p>
              )}
            </div>
          </div>
        )}
        <div className={styles.footer}>
          <Button type="submit" size="lg" fullWidth state={busy || !isFormValid ? 'disabled' : 'default'}>
            {busy ? '처리 중' : actionLabel}
          </Button>
        </div>
      </form>
    </main>
  );
}
