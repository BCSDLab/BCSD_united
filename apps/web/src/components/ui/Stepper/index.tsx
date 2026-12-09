import type { OlHTMLAttributes } from 'react';
import { cn } from '@bcsdlab/utils';

import styles from './Stepper.module.scss';

// Figma `Stepper`는 단계 2~4개만 정의한다. 각 항목은 원 아래에 붙는 설명(caption)이다.
export type StepperSteps =
  | readonly [string, string]
  | readonly [string, string, string]
  | readonly [string, string, string, string];

interface StepperProps extends OlHTMLAttributes<HTMLOListElement> {
  steps: StepperSteps;
  // 1부터 센 현재 단계. 이 단계만 강조하고 나머지 단계는 같은 회색으로 보인다.
  activeStep: number;
}

export default function Stepper({ steps, activeStep, className, ...rest }: StepperProps) {
  return (
    <ol
      className={cn({
        [styles.stepper]: true,
        [className ?? '']: !!className,
      })}
      {...rest}
    >
      {steps.map((caption, index) => {
        const stepNumber = index + 1;
        const isActive = stepNumber === activeStep;

        return (
          <li
            // eslint-disable-next-line react/no-array-index-key -- 단계는 순서로만 구분되고, 같은 caption이 여러 단계에 올 수 있다.
            key={index}
            aria-current={isActive ? 'step' : undefined}
            className={cn({
              [styles.stepper__step]: true,
              [styles['stepper__step--active']]: isActive,
            })}
          >
            <span className={styles.stepper__number} aria-hidden="true">
              {stepNumber}
            </span>
            <span className={styles.stepper__caption} title={caption}>
              {caption}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
