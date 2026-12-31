import type { ArticleAiSummaryItem } from 'api/articles/entity';
import AiSummaryIcon from 'assets/svg/Articles/ai-summary.svg';

import styles from 'components/Articles/components/ArticleAiSummary/ArticleAiSummary.module.scss';

export default function NoticeSummary({ items, language }: { items: ArticleAiSummaryItem[]; language: 'ko' | 'en' }) {
  return (
    <section className={styles.container} aria-labelledby="article-ai-summary-title">
      <div className={styles['heading-row']}>
        <div className={styles.heading}>
          <h2 id="article-ai-summary-title" className={styles.heading__title} lang={language}>
            {language === 'en' ? 'AI summary' : 'AI 요약'}
          </h2>
          <AiSummaryIcon className={styles['heading__ai-icon']} aria-hidden />
        </div>
      </div>
      <ul className={styles.list} lang={language}>
        {items.map((item) => (
          <li key={`${item.icon}-${item.text}`} className={styles.list__item}>
            <span className={styles.list__icon} aria-hidden>
              {item.icon}
            </span>
            <span className={styles.list__text}>{item.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
