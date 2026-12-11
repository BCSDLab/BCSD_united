import { useState } from 'react';
import type { HTMLAttributes, KeyboardEvent } from 'react';
import { cn } from '@bcsdlab/utils';

import MinusIcon from 'assets/svg/Team/minus-sign.svg';
import PlusIcon from 'assets/svg/Team/plus.svg';

import styles from './NumericSpinner.module.scss';

// Figma `Numeric Spinner`(6174:15). 빼기·값·더하기를 그리고, 값이 `min`·`max`에 닿으면 그쪽 버튼을 끈다.
// `value`+`onChange`(제어) 또는 `defaultValue`(비제어, 기본 1)로 쓴다. 값은 `min`~`max` 안으로 맞춘다.
// 값은 `role="spinbutton"`이라 위·아래 화살표, Home·End로도 바꾼다. 이름은 `aria-label`이나 `aria-labelledby`로 준다.
interface NumericSpinnerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onChange' | 'defaultValue'> {
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  decrementLabel?: string;
  incrementLabel?: string;
}

export default function NumericSpinner({
  value,
  defaultValue = 1,
  onChange,
  min = 1,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  disabled = false,
  decrementLabel = '감소',
  incrementLabel = '증가',
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  ...rest
}: NumericSpinnerProps) {
  const clamp = (next: number) => Math.min(max, Math.max(min, next));
  const [uncontrolledValue, setUncontrolledValue] = useState(() => clamp(defaultValue));
  const isControlled = value !== undefined;
  const current = clamp(isControlled ? value : uncontrolledValue);
  const canDecrement = !disabled && current > min;
  const canIncrement = !disabled && current < max;

  const change = (next: number) => {
    const clamped = clamp(next);
    if (disabled || clamped === current) return;
    if (!isControlled) setUncontrolledValue(clamped);
    onChange?.(clamped);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    const targets: Partial<Record<string, number>> = {
      ArrowUp: current + step,
      ArrowDown: current - step,
      Home: Number.isFinite(min) ? min : undefined,
      End: Number.isFinite(max) ? max : undefined,
    };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    change(next);
  };

  return (
    <div
      className={cn({
        [styles.spinner]: true,
        [styles['spinner--disabled']]: disabled,
        [className ?? '']: !!className,
      })}
      {...rest}
    >
      <button
        type="button"
        className={styles.spinner__button}
        aria-label={decrementLabel}
        disabled={!canDecrement}
        onClick={() => change(current - step)}
      >
        <MinusIcon aria-hidden="true" />
      </button>
      <span
        role="spinbutton"
        tabIndex={disabled ? -1 : 0}
        className={styles.spinner__value}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-valuenow={current}
        aria-valuemin={Number.isFinite(min) ? min : undefined}
        aria-valuemax={Number.isFinite(max) ? max : undefined}
        aria-disabled={disabled || undefined}
        onKeyDown={handleKeyDown}
      >
        {current}
      </span>
      <button
        type="button"
        className={styles.spinner__button}
        aria-label={incrementLabel}
        disabled={!canIncrement}
        onClick={() => change(current + step)}
      >
        <PlusIcon aria-hidden="true" />
      </button>
    </div>
  );
}
