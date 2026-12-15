import { useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent } from 'react';
import { cn } from '@bcsdlab/utils';

import DownArrowIcon from 'assets/svg/down-arrow-icon.svg';
import Badge from 'components/ui/Badge';
import { useOutsideClick } from 'utils/hooks/ui/useOutsideClick';

import styles from './Dropdown.module.scss';

export interface DropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
  kind?: 'study' | 'project' | 'other';
}

const OPTION_KIND_LABEL = { study: '스터디', project: '프로젝트', other: '기타' } as const;

// size="s"는 내용에 맞추고, size="m"은 부모의 너비를 채운다.
// 버튼은 select-only combobox이고 포커스는 버튼에 남긴 채 aria-activedescendant로 옵션을 가리킨다.
interface DropdownProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'value' | 'defaultValue' | 'onChange' | 'children' | 'type' | 'role'
> {
  options: readonly DropdownOption[];
  size?: 's' | 'm';
  value?: string | null;
  defaultValue?: string | null;
  onChange?: (value: string) => void;
  placeholder?: string;
  // 펼친 목록의 최대 높이(px). 넘으면 목록 안에서 스크롤한다.
  listMaxHeight?: number;
}

export default function Dropdown({
  options,
  size = 'm',
  value,
  defaultValue = null,
  onChange,
  placeholder = '선택해주세요',
  listMaxHeight,
  disabled = false,
  className,
  id,
  onKeyDown,
  onClick,
  ...rest
}: DropdownProps) {
  const generatedId = useId();
  const triggerId = id ?? `${generatedId}-trigger`;
  const listId = `${generatedId}-list`;
  const getOptionId = (index: number) => `${generatedId}-option-${index}`;

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const selectedValue = value === undefined ? uncontrolledValue : value;
  const selectedIndex = options.findIndex((option) => option.value === selectedValue);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);

  const close = useCallback(() => setIsOpen(false), []);
  const { containerRef } = useOutsideClick({ onOutsideClick: close });

  useEffect(() => {
    if (isOpen && activeIndex >= 0) optionRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, activeIndex]);

  const findEnabledIndex = (from: number, step: 1 | -1) => {
    for (let index = from + step; index >= 0 && index < options.length; index += step) {
      if (!options[index].disabled) return index;
    }

    return from;
  };

  const open = (index: number) => {
    setActiveIndex(index);
    setIsOpen(true);
  };

  const openAtSelection = () => {
    open(selectedIndex >= 0 && !options[selectedIndex].disabled ? selectedIndex : findEnabledIndex(-1, 1));
  };

  const select = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (value === undefined) setUncontrolledValue(option.value);
    if (option.value !== selectedValue) onChange?.(option.value);
    close();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;

    if (!isOpen) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        if (event.key === 'ArrowUp') open(findEnabledIndex(options.length, -1));
        else openAtSelection();
      }

      return;
    }

    switch (event.key) {
      case 'ArrowDown':
        setActiveIndex(findEnabledIndex(activeIndex, 1));
        break;
      case 'ArrowUp':
        setActiveIndex(findEnabledIndex(activeIndex, -1));
        break;
      case 'Home':
        setActiveIndex(findEnabledIndex(-1, 1));
        break;
      case 'End':
        setActiveIndex(findEnabledIndex(options.length, -1));
        break;
      case 'Enter':
      case ' ':
        select(activeIndex);
        break;
      case 'Escape':
        close();
        break;
      case 'Tab':
        close();

        return;
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <div
      ref={containerRef}
      className={cn({
        [styles.dropdown]: true,
        [styles[`dropdown--${size}`]]: true,
        [className ?? '']: !!className,
      })}
    >
      <div
        className={cn({
          [styles.dropdown__surface]: true,
          [styles['dropdown__surface--opened']]: isOpen,
        })}
      >
        <button
          id={triggerId}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={listId}
          aria-activedescendant={isOpen && activeIndex >= 0 ? getOptionId(activeIndex) : undefined}
          disabled={disabled}
          className={styles.dropdown__trigger}
          onClick={(event) => {
            onClick?.(event);
            if (event.defaultPrevented) return;
            if (isOpen) close();
            else openAtSelection();
          }}
          onKeyDown={handleKeyDown}
          {...rest}
        >
          <span
            className={cn({
              [styles.dropdown__label]: true,
              [styles['dropdown__label--placeholder']]: !selectedOption,
            })}
          >
            {selectedOption?.label ?? placeholder}
          </span>
          <span className={styles.dropdown__icon} aria-hidden="true">
            <DownArrowIcon />
          </span>
        </button>
        <ul
          id={listId}
          role="listbox"
          aria-labelledby={triggerId}
          tabIndex={-1}
          hidden={!isOpen}
          className={styles.dropdown__list}
          style={listMaxHeight === undefined ? undefined : { maxHeight: listMaxHeight }}
          // 옵션을 눌러도 포커스가 버튼에 남도록 한다.
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((option, index) => (
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- 키보드 선택은 포커스를 가진 combobox 버튼의 onKeyDown이 aria-activedescendant로 처리한다.
            <li
              key={option.value}
              ref={(element) => {
                optionRefs.current[index] = element;
              }}
              id={getOptionId(index)}
              role="option"
              aria-selected={index === selectedIndex}
              aria-disabled={option.disabled || undefined}
              className={cn({
                [styles.dropdown__option]: true,
                [styles['dropdown__option--active']]: index === activeIndex,
                [styles['dropdown__option--selected']]: index === selectedIndex,
                [styles['dropdown__option--disabled']]: !!option.disabled,
              })}
              onClick={() => select(index)}
              onMouseEnter={() => {
                if (!option.disabled) setActiveIndex(index);
              }}
            >
              <span className={styles.dropdown__label}>{option.label}</span>
              {option.kind && (
                <Badge color={`weak-${option.kind}`} label={OPTION_KIND_LABEL[option.kind]} size="small" />
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
