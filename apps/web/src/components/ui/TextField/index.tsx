import { useId, useState } from 'react';
import type { ChangeEvent, ComponentProps, ReactNode } from 'react';
import { cn } from '@bcsdlab/utils';

import WarningIcon from 'assets/svg/text-field-warning-icon.svg';

import styles from './TextField.module.scss';

// Figma `Text Field`(6179:491). Figma의 `type` 속성은 네이티브 `type`과 겹치므로 `variant`로 받는다.
// - default: 여러 줄 입력(`textarea`). time·underline: 한 줄 입력(`input`). time은 오른쪽에 `timer`를 그린다.
// - `state`가 warning·error이고 `feedback`이 있으면 아이콘과 안내 문구 줄을 그린다. error는 `aria-invalid`를 켠다.
// - `showCounter`는 제목 줄 반대편에 글자 수를 그린다(`maxLength`가 있으면 `현재/최대`).
// - `value`+`onChange`(제어)와 `defaultValue`(비제어)를 모두 받는다. `className`은 바깥 요소에, 나머지는 입력 요소에 넘긴다.
type TextFieldState = 'default' | 'warning' | 'error';

interface TextFieldBaseProps {
  title?: ReactNode;
  state?: TextFieldState;
  feedback?: ReactNode;
  showCounter?: boolean;
  className?: string;
}

interface TextAreaFieldProps extends TextFieldBaseProps, Omit<ComponentProps<'textarea'>, keyof TextFieldBaseProps> {
  variant?: 'default';
  timer?: never;
}

interface TimeFieldProps extends TextFieldBaseProps, Omit<ComponentProps<'input'>, keyof TextFieldBaseProps | 'size'> {
  variant: 'time';
  timer?: ReactNode;
}

interface UnderlineFieldProps
  extends TextFieldBaseProps, Omit<ComponentProps<'input'>, keyof TextFieldBaseProps | 'size'> {
  variant: 'underline';
  timer?: never;
}

type TextFieldProps = TextAreaFieldProps | TimeFieldProps | UnderlineFieldProps;

type TextValue = ComponentProps<'input'>['value'];

function toText(value: TextValue) {
  if (value === undefined || value === null) return '';

  return Array.isArray(value) ? value.join(',') : String(value);
}

// 비제어 입력도 글자 수를 그릴 수 있도록 변경 이벤트에서 길이를 따라간다.
function useTextLength(value: TextValue, defaultValue: TextValue) {
  const [uncontrolledLength, setUncontrolledLength] = useState(() => toText(defaultValue).length);
  const length = value === undefined ? uncontrolledLength : toText(value).length;

  const trackLength = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setUncontrolledLength(event.target.value.length);
  };

  return { length, trackLength };
}

interface FieldFrameProps {
  inputId: string;
  feedbackId: string;
  variant: 'default' | 'time' | 'underline';
  title?: ReactNode;
  state: TextFieldState;
  feedback?: ReactNode;
  counter: string | null;
  className?: string;
  children: ReactNode;
}

function FieldFrame({
  inputId,
  feedbackId,
  variant,
  title,
  state,
  feedback,
  counter,
  className,
  children,
}: FieldFrameProps) {
  const hasHeader = title !== undefined || counter !== null;

  return (
    <div
      className={cn({
        [styles['text-field']]: true,
        [styles[`text-field--${variant}`]]: true,
        ...(state !== 'default' && { [styles[`text-field--${state}`]]: true }),
        [className ?? '']: !!className,
      })}
    >
      {hasHeader && (
        <div className={styles['text-field__header']}>
          {title !== undefined && (
            <label htmlFor={inputId} className={styles['text-field__title']}>
              {title}
            </label>
          )}
          {counter !== null && <span className={styles['text-field__counter']}>{counter}</span>}
        </div>
      )}
      {children}
      {state !== 'default' && feedback !== undefined && (
        <p id={feedbackId} className={styles['text-field__feedback']}>
          <WarningIcon className={styles['text-field__feedback-icon']} aria-hidden="true" />
          {feedback}
        </p>
      )}
    </div>
  );
}

function getDescribedBy(state: TextFieldState, feedback: ReactNode, feedbackId: string, describedBy?: string) {
  const ids = [describedBy, state !== 'default' && feedback !== undefined ? feedbackId : undefined].filter(Boolean);

  return ids.length > 0 ? ids.join(' ') : undefined;
}

function formatCounter(showCounter: boolean, length: number, maxLength?: number) {
  if (!showCounter) return null;

  return maxLength === undefined ? String(length) : `${length}/${maxLength}`;
}

function TextAreaField({
  variant = 'default',
  title,
  state = 'default',
  feedback,
  showCounter = false,
  className,
  id,
  value,
  defaultValue,
  onChange,
  maxLength,
  'aria-describedby': describedBy,
  ...rest
}: TextAreaFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const feedbackId = `${inputId}-feedback`;
  const { length, trackLength } = useTextLength(value, defaultValue);

  return (
    <FieldFrame
      inputId={inputId}
      feedbackId={feedbackId}
      variant={variant}
      title={title}
      state={state}
      feedback={feedback}
      counter={formatCounter(showCounter, length, maxLength)}
      className={className}
    >
      <div className={styles['text-field__surface']}>
        <textarea
          id={inputId}
          rows={5}
          className={styles['text-field__control']}
          value={value}
          defaultValue={defaultValue}
          maxLength={maxLength}
          aria-invalid={state === 'error' || undefined}
          aria-describedby={getDescribedBy(state, feedback, feedbackId, describedBy)}
          onChange={(event) => {
            trackLength(event);
            onChange?.(event);
          }}
          {...rest}
        />
      </div>
    </FieldFrame>
  );
}

function InputField({
  variant,
  title,
  state = 'default',
  feedback,
  showCounter = false,
  timer,
  className,
  id,
  value,
  defaultValue,
  onChange,
  maxLength,
  'aria-describedby': describedBy,
  ...rest
}: TimeFieldProps | UnderlineFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const feedbackId = `${inputId}-feedback`;
  const { length, trackLength } = useTextLength(value, defaultValue);

  return (
    <FieldFrame
      inputId={inputId}
      feedbackId={feedbackId}
      variant={variant}
      title={title}
      state={state}
      feedback={feedback}
      counter={formatCounter(showCounter, length, maxLength)}
      className={className}
    >
      <div className={styles['text-field__surface']}>
        <input
          id={inputId}
          className={styles['text-field__control']}
          value={value}
          defaultValue={defaultValue}
          maxLength={maxLength}
          aria-invalid={state === 'error' || undefined}
          aria-describedby={getDescribedBy(state, feedback, feedbackId, describedBy)}
          onChange={(event) => {
            trackLength(event);
            onChange?.(event);
          }}
          {...rest}
        />
        {variant === 'time' && timer !== undefined && <span className={styles['text-field__timer']}>{timer}</span>}
      </div>
    </FieldFrame>
  );
}

export default function TextField(props: TextFieldProps) {
  if (props.variant === 'time' || props.variant === 'underline') return <InputField {...props} />;

  return <TextAreaField {...props} />;
}
