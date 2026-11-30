import type { LoggingEventName, LoggingTarget, NamingRuleEventLabel } from 'lib/gtag';
import type { SubmenuTitle } from 'static/category';

type ShortcutPosition = 'header' | 'footer';

type ShortcutLoggingInfo = { event_name: LoggingEventName; value: string } & Record<
  ShortcutPosition,
  NamingRuleEventLabel
>;

export const SHORTCUT_LOGGING_MAP: Partial<Record<SubmenuTitle, ShortcutLoggingInfo>> = {
  공지사항: {
    event_name: 'DA2',
    value: '공지사항',
    header: 'board__header__notice_entry__header_entry__click',
    footer: 'board__footer__notice_entry__footer_entry__click',
  },
  분실물: {
    event_name: 'DA2',
    value: '분실물',
    header: 'board__header__lost_item_entry__header_entry__click',
    footer: 'board__footer__lost_item_entry__footer_entry__click',
  },
  '버스 교통편': {
    event_name: 'DA1',
    value: '버스 교통편',
    header: 'bus__header__route__click',
    footer: 'bus__footer__route__click',
  },
  '버스 시간표': {
    event_name: 'DA1',
    value: '버스 시간표',
    header: 'bus__header__timetable__click',
    footer: 'bus__footer__timetable__click',
  },
  식단: {
    event_name: 'DA1',
    value: '식단',
    header: 'cafeteria__header__cafeteria_entry__header_entry__click',
    footer: 'cafeteria__footer__cafeteria_entry__footer_entry__click',
  },
  시간표: {
    event_name: 'DA1',
    value: '시간표',
    header: 'timetable__header__timetable_entry__header_entry__click',
    footer: 'timetable__footer__timetable_entry__footer_entry__click',
  },
  복덕방: {
    event_name: 'DA1',
    value: '복덕방',
    header: 'real_estate__header__real_estate_entry__header_entry__click',
    footer: 'real_estate__footer__real_estate_entry__footer_entry__click',
  },
  주변상점: {
    event_name: 'DA1',
    value: '주변상점',
    header: 'shop__header__shop_entry__header_entry__click',
    footer: 'shop__footer__shop_entry__footer_entry__click',
  },
  '교내 시설물 정보': {
    event_name: 'DA2',
    value: '교내 시설물 정보',
    header: 'facility__header__facility_entry__header_entry__click',
    footer: 'facility__footer__facility_entry__footer_entry__click',
  },
  '학교 부서 정보': {
    event_name: 'DA2',
    value: '학교 부서 정보',
    header: 'department__header__department_entry__header_entry__click',
    footer: 'department__footer__department_entry__footer_entry__click',
  },
  쪽지: {
    event_name: 'DA2',
    value: '쪽지',
    header: 'chat__header__chat_entry__header_entry__click',
    footer: 'chat__footer__chat_entry__footer_entry__click',
  },
  동아리: {
    event_name: 'DA1',
    value: '동아리',
    header: 'club__header__club_entry__header_entry__click',
    footer: 'club__footer__club_entry__footer_entry__click',
  },
  '팀원 모집': {
    event_name: 'DA1',
    value: '팀원 모집',
    header: 'team_recruit__header__team_recruit_entry__header_entry__click',
    footer: 'team_recruit__footer__team_recruit_entry__footer_entry__click',
  },
};

/** 헤더·푸터 바로가기 클릭 로그. 로깅 대상이 아닌 메뉴면 `null`이다 */
export const getShortcutLog = (
  title: SubmenuTitle,
  position: ShortcutPosition,
): (LoggingTarget & { value: string }) | null => {
  const info = SHORTCUT_LOGGING_MAP[title];
  if (!info) return null;

  return { event_name: info.event_name, event_label: info[position], value: info.value };
};
