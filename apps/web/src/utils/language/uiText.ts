import type { LanguageCode } from 'static/language';
import type { StringKey, StringParams, StringResources } from 'static/messages/keys';
import english from 'static/messages/locales/en-US.json';
import korean from 'static/messages/locales/ko-KR.json';

export type UiText = <Key extends StringKey>(
  key: Key,
  ...args: StringParams[Key] extends Record<string, never> ? [] : [params: StringParams[Key]]
) => string;

const messages: Record<LanguageCode, StringResources> = {
  'ko-KR': korean,
  'en-US': english,
};

export function createUiText(language: LanguageCode): UiText {
  return (key, ...args) => {
    const text = messages[language][key];
    const params = args[0] as Record<string, string | number> | undefined;
    if (!params) return text;

    return text.replace(/\{([a-z][a-z0-9_]*)\}/g, (_placeholder, name: string) => String(params[name]));
  };
}
