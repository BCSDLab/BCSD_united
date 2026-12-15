import { useId, useRef, useState } from 'react';
import type { ComponentProps, KeyboardEvent } from 'react';

interface TabOption {
  value: string;
  disabled?: boolean;
  panelId?: string;
}

interface UseTabsOptions {
  items: readonly TabOption[];
  id?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
}

export function useTabs({ items, id, value, defaultValue, onChange }: UseTabsOptions) {
  const generatedId = useId();
  const baseId = id ?? generatedId;
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const firstEnabledIndex = items.findIndex((item) => !item.disabled);
  const [uncontrolledValue, setUncontrolledValue] = useState(() => defaultValue ?? items[firstEnabledIndex]?.value);
  const selectedValue = value ?? uncontrolledValue;
  const selectedIndex = items.findIndex((item) => item.value === selectedValue);
  const focusableIndex = selectedIndex >= 0 && !items[selectedIndex].disabled ? selectedIndex : firstEnabledIndex;

  const select = (nextValue: string) => {
    if (nextValue === selectedValue) return;
    if (value === undefined) setUncontrolledValue(nextValue);
    onChange?.(nextValue);
  };

  const findEnabledIndex = (from: number, step: 1 | -1) => {
    for (let offset = 1; offset <= items.length; offset += 1) {
      const index = (from + step * offset + items.length) % items.length;
      if (!items[index].disabled) return index;
    }

    return from;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = findEnabledIndex(index, 1);
        break;
      case 'ArrowLeft':
        nextIndex = findEnabledIndex(index, -1);
        break;
      case 'Home':
        nextIndex = firstEnabledIndex;
        break;
      case 'End':
        nextIndex = findEnabledIndex(items.length, -1);
        break;
      default:
        return;
    }
    event.preventDefault();
    tabRefs.current[nextIndex]?.focus();
    select(items[nextIndex].value);
  };

  const getTabProps = (index: number): ComponentProps<'button'> => ({
    ref: (element) => {
      tabRefs.current[index] = element;
    },
    type: 'button',
    role: 'tab',
    id: `${baseId}-tab-${index}`,
    'aria-selected': index === selectedIndex,
    'aria-controls': items[index].panelId,
    tabIndex: index === focusableIndex ? 0 : -1,
    disabled: items[index].disabled,
    onClick: () => select(items[index].value),
    onKeyDown: (event) => handleKeyDown(event, index),
  });

  return { selectedIndex, getTabProps };
}
