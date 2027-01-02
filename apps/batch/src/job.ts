import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { sanitizeContent, type ArticleData } from './portal.ts';

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];

export const JOB_BOARD = 8;
export const JOB_ORIGIN = 'https://job.koreatech.ac.kr';
export const JOB_NOTICE_START_DATE = '2026-09-28';
const LIST_PATH = '/Community/Notice/NoticeList.aspx';
const DETAIL_PATH = '/Community/Notice/NoticeView.aspx';
const DOWNLOAD_PATH = '/App/System/Common/DownLoadAction.aspx';
const MAX_PAGES = 6;
const PAGE_SIZE = 10;

function element(node: Node): node is Element {
  return 'tagName' in node;
}

function children(node: Node): Node[] {
  return 'childNodes' in node ? node.childNodes : [];
}

function attr(node: Element, name: string): string {
  return node.attrs.find((value) => value.name === name)?.value ?? '';
}

function all(root: Node, predicate: (node: Element) => boolean): Element[] {
  const found: Element[] = [];
  function visit(node: Node): void {
    if (element(node) && predicate(node)) found.push(node);
    for (const child of children(node)) visit(child);
  }
  visit(root);
  return found;
}

function one(root: Node, predicate: (node: Element) => boolean): Element {
  const matches = all(root, predicate);
  if (matches.length !== 1) throw new Error(`Expected one job element, got ${matches.length}`);
  return matches[0];
}

function text(node: Node): string {
  if ('value' in node) return node.value;
  return children(node).map(text).join('');
}

function positive(value: string): number {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error(`Invalid positive integer: ${value}`);
  return Number(value);
}

function validDate(value: string): string {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) throw new Error(`Invalid date: ${value}`);
  const [year, month, day] = value.split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day)
    throw new Error(`Invalid date: ${value}`);
  return value;
}

export function listUrl(page: number): string {
  if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PAGES) throw new Error('Invalid job page');
  return `${JOB_ORIGIN}${LIST_PATH}?rp=${page}`;
}

export { MAX_PAGES, PAGE_SIZE };

export function detailUrl(post: number): string {
  if (!Number.isSafeInteger(post) || post <= 0) throw new Error('Invalid job post');
  return `${JOB_ORIGIN}${DETAIL_PATH}?nnum=${post}`;
}

function detailPost(value: string): number {
  let url;
  try {
    url = new URL(value, JOB_ORIGIN);
  } catch {
    throw new Error('Invalid job notice URL');
  }
  if (
    url.origin !== JOB_ORIGIN ||
    url.username ||
    url.password ||
    url.pathname !== DETAIL_PATH ||
    url.hash ||
    url.searchParams.size !== 1 ||
    url.searchParams.getAll('nnum').length !== 1
  )
    throw new Error('Wrong job notice URL');
  return positive(url.searchParams.get('nnum') ?? '');
}

export function parseList(html: string): { post: number; date: string }[] {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const table = one(doc, (node) => node.tagName === 'table' && attr(node, 'id') === 'tbody_list1');
  const body = one(table, (node) => node.tagName === 'tbody');
  if (!table.sourceCodeLocation?.endTag || !body.sourceCodeLocation?.endTag)
    throw new Error('Incomplete job notice list');
  const rows = all(body, (node) => node.tagName === 'tr');
  if (!rows.length || rows.length > 30) throw new Error('Incomplete job notice list');
  const entries = new Map<number, { post: number; date: string }>();
  for (const row of rows) {
    if (!row.sourceCodeLocation?.endTag) throw new Error('Malformed job notice row');
    const anchors = all(row, (node) => node.tagName === 'a' && attr(node, 'onclick') !== '');
    if (!anchors.length) continue;
    const onclick = attr(anchors[0], 'onclick');
    if (!onclick.startsWith('openw(')) continue;
    const match = onclick.match(/^openw\('([^']+)'/);
    if (!match) throw new Error('Malformed job notice link');
    const post = detailPost(match[1]);
    const cells = all(row, (node) => node.tagName === 'td').map((node) => text(node).trim());
    const dates = cells.filter((value) => /^\d{4}-\d\d-\d\d$/.test(value));
    if (dates.length !== 1) throw new Error('Missing or ambiguous job notice date');
    const date = validDate(dates[0]);
    if (date < JOB_NOTICE_START_DATE) continue;
    const previous = entries.get(post);
    if (previous) {
      if (previous.date !== date) throw new Error(`Conflicting duplicate job post ${post}`);
      continue;
    }
    entries.set(post, { post, date });
  }
  return [...entries.values()];
}

export function jobAttachmentUrl(href: string): string | null {
  let url;
  try {
    url = new URL(href, JOB_ORIGIN);
  } catch {
    return null;
  }
  if (
    url.origin !== JOB_ORIGIN ||
    url.username ||
    url.password ||
    url.pathname !== DOWNLOAD_PATH ||
    url.href.includes('#') ||
    !url.search.startsWith('?fN=') ||
    /&|%(?![0-9a-f]{2})/i.test(url.search) ||
    !(url.searchParams.get('fN') ?? '').trim() ||
    url.href.length > 2048
  )
    return null;
  return url.href;
}

export function parseDetail(post: number, html: string): ArticleData {
  const base = detailUrl(post);
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const titleNode = one(doc, (node) => attr(node, 'id') === 'title');
  const authorNode = one(doc, (node) => attr(node, 'id') === 'wuser');
  const dateNode = one(doc, (node) => attr(node, 'id') === 'wdate');
  const contentNode = one(doc, (node) => attr(node, 'id') === 'content');
  if (!contentNode.sourceCodeLocation?.endTag) throw new Error('Incomplete job notice body');
  const title = text(titleNode).trim();
  if (!title) throw new Error('Missing job notice title');
  const author = text(authorNode).trim();
  if (!author) throw new Error('Missing job notice author');
  const rawDate = text(dateNode).trim();
  let registeredAt;
  if (/^\d{4}-\d\d-\d\d$/.test(rawDate)) registeredAt = `${validDate(rawDate)}T00:00:00`;
  else {
    const match = rawDate.match(/^(\d{4}-\d\d-\d\d)[ T]((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)$/);
    if (!match) throw new Error('Invalid job notice timestamp');
    registeredAt = `${validDate(match[1])}T${match[2]}`;
  }
  const lists = all(doc, (node) => attr(node, 'id') === 'Downloader_fileList');
  if (lists.length > 1) throw new Error('Ambiguous job attachments');
  const attachments: ArticleData['attachments'] = [];
  if (lists.length) {
    for (const anchor of all(lists[0], (node) => node.tagName === 'a')) {
      const name = text(anchor).trim();
      if (!name) throw new Error('Missing job attachment name');
      const url = jobAttachmentUrl(attr(anchor, 'href'));
      if (!url) throw new Error('Wrong job attachment identity');
      attachments.push({ name, url });
    }
  }
  return {
    title,
    author,
    hit: 0,
    registeredAt,
    content: `<html><head></head>${sanitizeContent(contentNode, base)}</html>`,
    attachments,
  };
}

export function postVisibility(post: number, html: string): 'visible' | 'withdrawn' {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const content = one(doc, (node) => attr(node, 'id') === 'content');
  if (!text(content).trim()) return 'withdrawn';
  detailUrl(post);
  return 'visible';
}
