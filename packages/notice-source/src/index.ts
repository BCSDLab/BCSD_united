export const DAILY_NEWS_LIFETIME_MS = 20 * 60_000;

/** 아우누리가 매번 바꾸는 head 스크립트만 제외한다. 링크·이미지·표를 포함한 본문 전체는 그대로 비교한다. */
export async function noticeBodyVersion(html: string) {
  const end = html.startsWith('<html><head>') ? html.indexOf('</head>') : -1;
  const start = end >= 0 && html.startsWith('<div class="bc-s-post-ctnt-area">', end + 7) ? end + 7 : 0;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html.slice(start)));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
