import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@bcsdlab/utils';

import CheckIcon from 'assets/svg/checkbox-check-icon.svg';

import styles from './Checkbox.module.scss';

// Figma `Checkbox`(6195:351). 상태 default·hover·disabled는 기본 모양, 마우스 올림(:hover), `disabled` 속성으로 그린다.
// 네이티브 checkbox를 쓰므로 `checked`+`onChange`(제어)와 `defaultChecked`(비제어)를 모두 받는다.
// `className`은 바깥 `label`에, 나머지 속성은 `input`에 넘긴다. `label`이 없으면 `aria-label`을 넘긴다.
interface CheckboxProps extends Omit<ComponentProps<'input'>, 'type' | 'children'> {
  label?: ReactNode;
}

export default function Checkbox({ label, className, disabled, ...rest }: CheckboxProps) {
  return (
    <label
      className={cn({
        [styles.checkbox]: true,
        [styles['checkbox--disabled']]: !!disabled,
        [className ?? '']: !!className,
      })}
    >
      <input type="checkbox" className={styles.checkbox__input} disabled={disabled} {...rest} />
      <span className={styles.checkbox__indicator} aria-hidden="true">
        <CheckIcon className={styles.checkbox__check} />
      </span>
      {label !== undefined && <span className={styles.checkbox__label}>{label}</span>}
    </label>
  );
}
