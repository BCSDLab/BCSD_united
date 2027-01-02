import Button from 'components/ui/Button';
import { useLanguage } from 'utils/language/useLanguage';

export default function CategoryRetry({ retry }: { retry: () => void }) {
  const { language } = useLanguage();
  const english = language === 'en-US';

  return (
    <div>
      <span role="alert">{english ? 'Could not load categories.' : '카테고리를 불러오지 못했어요.'}</span>
      <Button kind="text-plain" size="m" onClick={() => retry()}>
        {english ? 'Try again' : '다시 시도'}
      </Button>
    </div>
  );
}
