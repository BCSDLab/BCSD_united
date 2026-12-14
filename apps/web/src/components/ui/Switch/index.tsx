import type { ComponentProps } from 'react';
import { cn } from '@bcsdlab/utils';

import styles from './Switch.module.scss';

// Figma `Switch`(6134:89). 상태 off·on은 네이티브 checkbox(`role="switch"`)의 선택 여부로 그린다.
// `checked`+`onChange`(제어)와 `defaultChecked`(비제어)를 모두 받는다. 글자는 설정 행이 그리므로
// 이름은 `aria-label`이나 `id`+바깥 `label htmlFor`로 준다. `className`은 바깥 요소에, 나머지는 `input`에 넘긴다.
type SwitchProps = Omit<ComponentProps<'input'>, 'type' | 'role' | 'children'>;

export default function Switch({ className, ...rest }: SwitchProps) {
  return (
    <span className={cn({ [styles.switch]: true, [className ?? '']: !!className })}>
      <input type="checkbox" role="switch" className={styles.switch__input} {...rest} />
      <span className={styles.switch__track} aria-hidden="true" />
    </span>
  );
}
