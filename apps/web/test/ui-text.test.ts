import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUiText } from '../src/utils/language/uiText';
import {
  DINING_MEAL_KEYS,
  DINING_WEEKDAY_FULL_KEYS,
  DINING_WEEKDAY_SHORT_KEYS,
} from '../src/components/cafeteria/utils/messages';

test('한국어와 영어 UI 문구가 서로의 언어 상태를 바꾸지 않는다', () => {
  const korean = createUiText('ko-KR');
  const english = createUiText('en-US');
  assert.equal(korean('dining__main__menu__title'), '식단');
  assert.equal(english('dining__main__menu__title'), 'Menu');
  assert.equal(korean('dining__main__menu__title'), '식단');
  assert.equal(english('dining__shared__sold_out__label'), 'Sold Out');
});

test('가격 파라미터의 순서와 0을 유지한다', () => {
  const korean = createUiText('ko-KR');
  const english = createUiText('en-US');
  const prices = { cash_price: 0, card_price: 4500 };
  assert.equal(korean('dining__main__cash_card_price__label', prices), '0원/4500원');
  assert.equal(english('dining__main__cash_card_price__label', prices), '0 won / 4500 won');
  assert.equal(english('dining__main__photo_card_cash_price__label', prices), '4500 won / 0 won');
});

test('변수 안의 달러·중괄호·따옴표를 다시 치환하거나 HTML로 해석하지 않는다', () => {
  const english = createUiText('en-US');
  const corner = '$& {cash_price} "<A>"';
  assert.equal(
    english('dining__main__report_submitted__toast', { corner_name: corner }),
    `Sold-out report submitted for ${corner}.`,
  );
});

test('홈 안내의 줄바꿈과 문장 전체를 보존한다', () => {
  const english = createUiText('en-US');
  assert.equal(
    english('dining__home__meal_photo_feature__description'),
    "You can now see meal photos.\nCheck out today's menu.",
  );
  assert.equal(english('dining__main__weekday_menu__title', { weekday: 'Wednesday' }), "Wednesday's menu");
});

test('홈 빈 식단 안내는 한국어와 영어에서 오늘·내일을 구분한다', () => {
  const korean = createUiText('ko-KR');
  const english = createUiText('en-US');
  assert.equal(korean('dining__home__menu__empty'), '오늘은 식단이 없어요');
  assert.equal(korean('dining__home__tomorrow_menu__empty'), '내일은 식단이 없어요');
  assert.equal(english('dining__home__menu__empty'), 'No menu available today.');
  assert.equal(english('dining__home__tomorrow_menu__empty'), 'No menu available tomorrow.');
});

test('식사·요일 표시만 번역하고 서버 식별자는 그대로 사용한다', () => {
  const korean = createUiText('ko-KR');
  const english = createUiText('en-US');
  assert.equal(english(DINING_MEAL_KEYS.BREAKFAST), 'Breakfast');
  assert.equal(english(DINING_MEAL_KEYS.LUNCH), 'Lunch');
  assert.equal(english(DINING_MEAL_KEYS.DINNER), 'Dinner');
  assert.equal(korean(DINING_WEEKDAY_FULL_KEYS[0]), '일요일');
  assert.equal(english(DINING_WEEKDAY_FULL_KEYS[0]), 'Sunday');
  assert.equal(
    korean('dining__main__calendar_date__a11y', { date: '12월 26일', weekday: korean(DINING_WEEKDAY_SHORT_KEYS[6]) }),
    '12월 26일 토요일',
  );
  assert.equal(
    english('dining__main__calendar_date__a11y', {
      date: 'December 26',
      weekday: english(DINING_WEEKDAY_SHORT_KEYS[6]),
    }),
    'December 26 Sat',
  );
});
