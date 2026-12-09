import { createContext, useContext, useId, useState } from 'react';
import type { ChangeEvent, ComponentProps, HTMLAttributes, ReactNode } from 'react';
import { cn } from '@bcsdlab/utils';

import styles from './Radio.module.scss';

interface RadioGroupContextValue {
  name: string;
  value: string | undefined;
  disabled: boolean;
  onSelect: (value: string) => void;
}

const RadioGroupContext = createContext<RadioGroupContextValue | null>(null);

// Figma `Radio`(5879:2955). 상태 default·touch·disabled는 기본 모양, 누르는 동안(:active), `disabled` 속성으로 그린다.
// RadioGroup 안에서는 그룹의 `name`·선택 값·`disabled`를 따른다. 그룹 밖에서는 네이티브 radio처럼 쓴다.
// `className`은 바깥 `label`에, 나머지 속성은 `input`에 넘긴다. `label`이 없으면 `aria-label`을 넘긴다.
interface RadioProps extends Omit<ComponentProps<'input'>, 'type' | 'value' | 'children'> {
  value: string;
  label?: ReactNode;
}

export default function Radio({ value, label, className, disabled, name, checked, onChange, ...rest }: RadioProps) {
  const group = useContext(RadioGroupContext);
  const isDisabled = !!disabled || !!group?.disabled;

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange?.(event);
    group?.onSelect(event.target.value);
  };

  return (
    <label
      className={cn({
        [styles.radio]: true,
        [styles['radio--disabled']]: isDisabled,
        [className ?? '']: !!className,
      })}
    >
      <input
        type="radio"
        className={styles.radio__input}
        value={value}
        name={group ? group.name : name}
        checked={group ? group.value === value : checked}
        disabled={isDisabled}
        onChange={handleChange}
        {...rest}
      />
      <span className={styles.radio__indicator} aria-hidden="true" />
      {label !== undefined && <span className={styles.radio__label}>{label}</span>}
    </label>
  );
}

// `value`+`onValueChange`(제어) 또는 `defaultValue`(비제어)로 선택을 관리한다.
// 화살표 키 이동은 같은 `name`을 가진 네이티브 radio의 동작을 쓴다. 그룹 이름은 `aria-label`이나 `aria-labelledby`로 준다.
interface RadioGroupProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onChange' | 'defaultValue'> {
  name?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  orientation?: 'vertical' | 'horizontal';
  children: ReactNode;
}

export function RadioGroup({
  name,
  value,
  defaultValue,
  onValueChange,
  disabled = false,
  orientation = 'vertical',
  className,
  children,
  ...rest
}: RadioGroupProps) {
  const generatedName = useId();
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const isControlled = value !== undefined;

  const onSelect = (nextValue: string) => {
    if (!isControlled) setUncontrolledValue(nextValue);
    onValueChange?.(nextValue);
  };

  return (
    <div
      role="radiogroup"
      aria-orientation={orientation}
      aria-disabled={disabled || undefined}
      className={cn({
        [styles['radio-group']]: true,
        [styles[`radio-group--${orientation}`]]: true,
        [className ?? '']: !!className,
      })}
      {...rest}
    >
      <RadioGroupContext
        value={{ name: name ?? generatedName, value: isControlled ? value : uncontrolledValue, disabled, onSelect }}
      >
        {children}
      </RadioGroupContext>
    </div>
  );
}
