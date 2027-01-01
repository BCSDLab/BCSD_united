import { parse, type DefaultTreeAdapterMap } from 'parse5';

/** 아우누리가 매번 바꾸는 head 스크립트만 제외한다. */
function noticeBodyMarkup(html: string) {
  const end = html.startsWith('<html><head>') ? html.indexOf('</head>') : -1;
  return end >= 0 && html.startsWith('<div class="bc-s-post-ctnt-area">', end + 7) ? html.slice(end + 7) : html;
}

async function digest(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

type HtmlNode = DefaultTreeAdapterMap['node'];
const ignored: Record<string, true> = {
  head: true,
  script: true,
  style: true,
  template: true,
  noscript: true,
  nav: true,
  header: true,
  footer: true,
  aside: true,
  form: true,
  iframe: true,
  object: true,
  svg: true,
  del: true,
  s: true,
  strike: true,
};
const blocks: Record<string, true> = {
  address: true,
  article: true,
  blockquote: true,
  br: true,
  dd: true,
  div: true,
  dl: true,
  dt: true,
  h1: true,
  h2: true,
  h3: true,
  h4: true,
  h5: true,
  h6: true,
  hr: true,
  li: true,
  main: true,
  ol: true,
  p: true,
  pre: true,
  section: true,
  table: true,
  tbody: true,
  td: true,
  th: true,
  tr: true,
  ul: true,
};

/** 요약과 웹에서 동일한 본문 영역·공백·포스터 순서를 사용한다. */
function noticeBody(markup: string) {
  const document = parse(markup);
  let region: HtmlNode | undefined;
  let body: HtmlNode | undefined;
  const find = (node: HtmlNode): void => {
    if ('tagName' in node) {
      if (node.tagName === 'body') body = node;
      if (node.attrs.some((attr) => attr.name === 'class' && attr.value.split(/\s+/).includes('bc-s-post-ctnt-area')))
        region ??= node;
    }
    if (!region && 'childNodes' in node) for (const child of node.childNodes) find(child);
  };
  find(document);
  const parts: string[] = [];
  const images = new Set<string>();
  const resources: string[] = [];
  const walk = (node: HtmlNode): void => {
    if (node.nodeName === '#text' && 'value' in node) {
      parts.push(node.value);
      return;
    }
    if ('tagName' in node && ignored[node.tagName]) return;
    if ('tagName' in node && (node.tagName === 'img' || node.tagName === 'source')) {
      const candidates = node.attrs.find((attr) => attr.name === 'srcset')?.value;
      if (candidates) resources.push('srcset', candidates);
    }
    if ('tagName' in node && (node.tagName === 'img' || node.tagName === 'a')) {
      const image = node.tagName === 'img';
      const value = node.attrs.find((attr) => attr.name === (image ? 'src' : 'href'))?.value;
      if (value) resources.push(node.tagName, value);
      if (image) {
        const url = posterUrl(value ?? '');
        if (url) images.add(url);
        return;
      }
    }
    const block = 'tagName' in node && !!blocks[node.tagName];
    if (block) parts.push(' ');
    if ('childNodes' in node) for (const child of node.childNodes) walk(child);
    if (block) parts.push(' ');
  };
  walk(region ?? body ?? document);
  const text = parts
    .join('')
    .normalize('NFC')
    .replace(/[\s\u00a0]+/gu, ' ')
    .trim();
  const posterOnly = !text || (text.length <= 120 && /첨부|붙임|파일|문서|이미지/.test(text));
  return { text, posters: posterOnly ? [...images] : [], resources };
}

export async function noticeSource(title: string, html: string) {
  const markup = noticeBodyMarkup(html);
  const { text, posters, resources } = noticeBody(markup);
  const [bodyVersion, fingerprint] = await Promise.all([
    digest(markup),
    digest([title.normalize('NFC').trim(), text, ...posters].join('\n')),
  ]);
  return { text, posters, bodyVersion, fingerprint, resources };
}

/** 번역에는 원문의 링크와 이미지가 원래 순서대로 보존된다. */
function resourceDigest(resources: string[]) {
  return resources.length ? digest(JSON.stringify(resources)) : null;
}

export async function noticeCacheKeys(title: string, html: string) {
  const { bodyVersion, fingerprint, resources } = await noticeSource(title, html);
  return { bodyVersion, fingerprint, resourceVersion: await resourceDigest(resources) };
}

export function noticeResourceVersion(html: string) {
  return resourceDigest(noticeBody(noticeBodyMarkup(html)).resources);
}

/** Only the public portal's inline-image operation. User links, downloads and other hosts are never fetched. */
export function posterUrl(raw: string): string | null {
  if (raw.length > 2048 || !raw.startsWith('https://portal.koreatech.ac.kr/ctt/bb/bulletin?')) return null;
  const url = new URL(raw);
  const q = url.searchParams;
  if (
    url.hash ||
    q.size !== 4 ||
    q.get('a') !== 'id' ||
    !/^\d+$/.test(q.get('b') ?? '') ||
    !/^\d+$/.test(q.get('p') ?? '')
  )
    return null;
  const name = q.get('fn') ?? '';
  if (!/^[^/\\\p{Cc}]+\.(?:jpe?g|png)$/iu.test(name) || /%(?:2f|5c)/i.test(name)) return null;
  return url.href;
}
