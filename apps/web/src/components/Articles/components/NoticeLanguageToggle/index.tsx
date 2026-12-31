import styles from './NoticeLanguageToggle.module.scss';

export type NoticeLanguage = 'ko' | 'en';

interface NoticeLanguageToggleProps {
  language: NoticeLanguage;
  onChange: (language: NoticeLanguage) => void;
}

export default function NoticeLanguageToggle({ language, onChange }: NoticeLanguageToggleProps) {
  return (
    <div className={styles.toggle} role="group" aria-label="공지 언어">
      <button
        type="button"
        className={styles.toggle__button}
        aria-pressed={language === 'ko'}
        lang="ko"
        onClick={() => onChange('ko')}
      >
        한국어
      </button>
      <button
        type="button"
        className={styles.toggle__button}
        aria-pressed={language === 'en'}
        lang="en"
        onClick={() => onChange('en')}
      >
        English
      </button>
    </div>
  );
}
