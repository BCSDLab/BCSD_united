import { useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@bcsdlab/utils';

import styles from './KeywordInput.module.scss';

// Figma `Keyword / Mobile`(6184:257). 입력값이 공백뿐이면 inactive, 글자가 있으면 active 모양과 추가 버튼을 그린다.
// 추가 버튼이나 Enter(한글 조합 중 제외)를 누르면 앞뒤 공백을 뺀 키워드로 `onAdd`를 부른다.
// 비제어(`defaultValue`)면 추가 뒤 입력을 비우고, 제어(`value`+`onChange`)면 비우는 일은 화면이 한다.
// `className`은 바깥 요소에, 나머지 속성은 `input`에 넘긴다. 입력 이름은 `aria-label`로 준다.
interface KeywordInputProps extends Omit<ComponentProps<'input'>, 'type' | 'size' | 'children'> {
  onAdd: (keyword: string) => void;
  addLabel?: string;
  icon?: ReactNode;
}

export default function KeywordInput({
  onAdd,
  addLabel = '추가',
  icon,
  className,
  value,
  defaultValue,
  onChange,
  onKeyDown,
  disabled,
  ...rest
}: KeywordInputProps) {
  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(() =>
    defaultValue === undefined ? '' : String(defaultValue),
  );
  const currentValue = isControlled ? String(value) : uncontrolledValue;
  const keyword = currentValue.trim();
  const isActive = keyword !== '';

  const handleAdd = () => {
    if (!isActive || disabled) return;
    onAdd(keyword);
    if (!isControlled) setUncontrolledValue('');
  };

  return (
    <div className={cn({ [styles.keyword]: true, [className ?? '']: !!className })}>
      <div className={cn({ [styles.keyword__field]: true, [styles['keyword__field--active']]: isActive })}>
        <input
          type="text"
          className={styles.keyword__input}
          value={currentValue}
          disabled={disabled}
          onChange={(event) => {
            if (!isControlled) setUncontrolledValue(event.target.value);
            onChange?.(event);
          }}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            if (event.defaultPrevented || event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            handleAdd();
          }}
          {...rest}
        />
        <span className={styles.keyword__icon} aria-hidden="true">
          {icon}
        </span>
      </div>
      <button
        type="button"
        className={cn({ [styles.keyword__button]: true, [styles['keyword__button--active']]: isActive })}
        disabled={!isActive || disabled}
        onClick={handleAdd}
      >
        {addLabel}
      </button>
    </div>
  );
}
