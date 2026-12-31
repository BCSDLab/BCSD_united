import { createUiText } from '../src/utils/language/uiText';

const t = createUiText('en-US');
t('dining__main__menu__title');
t('dining__main__price__label', { price: 4500 });
t('dining__main__report_submitted__toast', { corner_name: 'Section A' });

// @ts-expect-error -- 생성물에 없는 키는 사용할 수 없다.
t('dining__missing__key__label');
// @ts-expect-error -- 가격에는 숫자 파라미터가 필요하다.
t('dining__main__price__label', { price: '4,500' });
// @ts-expect-error -- 필수 파라미터는 생략할 수 없다.
t('dining__main__price__label');
// @ts-expect-error -- 변수가 없는 문구에는 파라미터를 넘기지 않는다.
t('dining__main__menu__title', {});
// @ts-expect-error -- 문구에 선언하지 않은 파라미터는 사용할 수 없다.
t('dining__main__report_submitted__toast', { corner_name: 'Section A', price: 4500 });
