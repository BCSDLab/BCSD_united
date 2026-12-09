import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@bcsdlab/utils';

import styles from './StatusBadge.module.css';

const labels = {
  loss: '찾는 중',
  found: '찾음',
};

export interface StatusBadgeProps extends Omit<ComponentPropsWithoutRef<'span'>, 'children'> {
  status: keyof typeof labels;
  label?: string;
}

export default function StatusBadge({ status, label = labels[status], className, ...rest }: StatusBadgeProps) {
  return (
    <span {...rest} className={cn({ [styles.badge]: true, [styles[status]]: true, [className ?? '']: !!className })}>
      {label}
    </span>
  );
}
