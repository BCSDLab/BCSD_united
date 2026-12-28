import { createUiText } from 'utils/language/uiText';
import { useLanguage } from 'utils/language/useLanguage';

const translators = {
  'ko-KR': createUiText('ko-KR'),
  'en-US': createUiText('en-US'),
};

export default function useUiText() {
  const { language } = useLanguage();

  return translators[language];
}
