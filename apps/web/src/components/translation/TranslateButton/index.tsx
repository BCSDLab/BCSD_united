import { cn } from '@bcsdlab/utils';

import LoaderIcon from 'assets/svg/translation/loader.svg';
import OriginalIcon from 'assets/svg/translation/original.svg';
import TranslateIcon from 'assets/svg/translation/translate.svg';
import type { LanguageCode } from 'static/language';
import { useLanguage } from 'utils/language/useLanguage';

import styles from './TranslateButton.module.scss';

export type TranslateButtonState = 'original' | 'translating' | 'translated';

// Figma 「번역」「번역 중」「원문 보기」 버튼의 언어별 문구
const LABELS: Record<TranslateButtonState, Record<LanguageCode, string>> = {
  original: {
    'ko-KR': '번역',
    'en-US': 'Translate',
  },
  translating: {
    'ko-KR': '번역 중...',
    'en-US': 'Translating...',
  },
  translated: {
    'ko-KR': '원문 보기',
    'en-US': 'Show original',
  },
};

const ICONS = {
  original: TranslateIcon,
  translating: LoaderIcon,
  translated: OriginalIcon,
} as const;

interface TranslateButtonProps {
  state: TranslateButtonState;
  onClick: () => void;
  /** `content`는 글 상세, `message`는 쪽지에 쓴다. 모바일에서는 같은 종류의 앱 디자인으로 바뀐다. */
  variant?: 'content' | 'message';
  className?: string;
}

export default function TranslateButton({ state, onClick, variant = 'content', className }: TranslateButtonProps) {
  const { language } = useLanguage();
  const Icon = ICONS[state];

  return (
    <button
      type="button"
      className={cn({
        [styles.button]: true,
        [styles[`button--${variant}`]]: true,
        [styles['button--translated']]: state === 'translated',
        [className ?? '']: !!className,
      })}
      onClick={state === 'translating' ? undefined : onClick}
      // disabled를 걸면 번역 중에 키보드 포커스가 사라지므로 aria-disabled를 쓴다
      aria-disabled={state === 'translating'}
      aria-busy={state === 'translating'}
    >
      <Icon
        className={cn({ [styles.button__icon]: true, [styles['button__icon--spin']]: state === 'translating' })}
        aria-hidden
      />
      <span lang={language}>{LABELS[state][language]}</span>
    </button>
  );
}
