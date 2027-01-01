import { parse } from 'parse5';

/** @typedef {import('parse5').DefaultTreeAdapterTypes.Node} Node */
/** @typedef {import('parse5').DefaultTreeAdapterTypes.Element} Element */

const ORIGIN = 'https://portal.koreatech.ac.kr';
const PATH = '/ctt/bb/bulletin';
/** @type {Map<number, [number, string]>} */
const BOARDS = new Map([
  [5, [14, '일반공지사항']],
  [6, [15, '장학공지사항']],
  [7, [16, '학사공지사항']],
]);
const SAFE_TAGS = new Set(
  'a abbr b blockquote br caption center col colgroup dd del div dl dt em font h1 h2 h3 h4 h5 h6 hr i img ins li ol p pre s small span strike strong sub sup table tbody td tfoot th thead tr u ul'.split(
    ' ',
  ),
);
const DROP_TAGS = new Set(
  'script style iframe frame object embed form input button select textarea svg math video audio canvas link meta base template noscript'.split(
    ' ',
  ),
);
const VOID_TAGS = new Set(['br', 'hr', 'img', 'col']);
const SAFE_ATTRS = new Set(
  'alt title class align valign width height colspan rowspan border cellspacing cellpadding scope face size color'.split(
    ' ',
  ),
);

/** @param {Node} node @returns {node is Element} */
function element(node) {
  return 'tagName' in node;
}

/** @param {Node} node @returns {Node[]} */
function children(node) {
  return 'childNodes' in node ? node.childNodes : [];
}

/** @param {Element} node @param {string} name */
function attr(node, name) {
  return node.attrs.find((a) => a.name === name)?.value ?? '';
}

/** @param {Element} node @param {string} name */
function hasClass(node, name) {
  return attr(node, 'class').split(/\s+/).includes(name);
}

/** @param {Node} root @param {(node: Element) => boolean} predicate @returns {Element[]} */
function all(root, predicate) {
  /** @type {Element[]} */ const found = [];
  /** @param {Node} node */ function visit(node) {
    if (element(node) && predicate(node)) found.push(node);
    for (const child of children(node)) visit(child);
  }
  visit(root);
  return found;
}

/** @param {Node} root @param {(node: Element) => boolean} predicate */
function one(root, predicate) {
  const matches = all(root, predicate);
  if (matches.length !== 1) throw new Error(`Expected one portal element, got ${matches.length}`);
  return matches[0];
}

/** @param {Node} node @returns {string} */
function text(node) {
  if ('value' in node) return node.value;
  return children(node).map(text).join('');
}

/** @param {string} value */
function positive(value) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error(`Invalid positive integer: ${value}`);
  return Number(value);
}

/** @param {string} value */
function count(value) {
  const trimmed = value.trim();
  if (
    !/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(trimmed) ||
    !Number.isSafeInteger(Number(trimmed.replaceAll(',', '')))
  )
    throw new Error(`Invalid count: ${value}`);
  return Number(trimmed.replaceAll(',', ''));
}

/** @param {string} value */
function validDate(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) throw new Error(`Invalid date: ${value}`);
  const [year, month, day] = value.split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day)
    throw new Error(`Invalid date: ${value}`);
  return value;
}

/** @param {number} boardId */
function board(boardId) {
  const result = BOARDS.get(boardId);
  if (!result) throw new Error(`Unsupported board: ${boardId}`);
  return result;
}

/** @param {number} boardId */
export function listUrl(boardId) {
  return `${ORIGIN}${PATH}?b=${board(boardId)[0]}&ls=60&dm=m`;
}

/** @param {number} boardId @param {number} post */
export function detailUrl(boardId, post) {
  if (!Number.isSafeInteger(post) || post <= 0) throw new Error('Invalid post');
  return `${ORIGIN}${PATH}?b=${board(boardId)[0]}&ls=60&ln=1&dm=r&p=${post}`;
}

/** @param {number} boardId @param {string} html */
function documentFor(boardId, html) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const title = one(doc, (n) => n.tagName === 'title');
  if (text(title).trim() !== board(boardId)[1]) throw new Error('Wrong board or portal error page');
  return doc;
}

/** @param {string} value @param {number} bulletin @param {number} post */
function assertUrl(value, bulletin, post) {
  const url = new URL(value, ORIGIN + PATH);
  const params = url.searchParams;
  if (
    url.origin !== ORIGIN ||
    url.username ||
    url.password ||
    url.pathname !== PATH ||
    params.get('b') !== String(bulletin)
  )
    throw new Error('Wrong portal board URL');
  if (positive(params.get('p') ?? '') !== post) throw new Error('Wrong portal post URL');
  if (
    url.hash ||
    params.get('dm') !== 'r' ||
    [...params.keys()].some((key) => !['b', 'p', 'dm', 'ls', 'ln'].includes(key) || params.getAll(key).length !== 1)
  )
    throw new Error('Invalid portal detail URL');
}

/** @param {number} boardId @param {string} html @returns {{post:number,hit:number,date:string}[]} */
export function parseList(boardId, html) {
  const doc = documentFor(boardId, html);
  const bulletin = board(boardId)[0];
  const table = one(doc, (n) => n.tagName === 'table' && attr(n, 'id') === 'boardTypeList');
  const rows = all(table, (n) => n.tagName === 'tr' && attr(n, 'data-name') === 'post_list');
  const body = one(table, (n) => n.tagName === 'tbody');
  const bodyRows = children(body).filter((n) => element(n) && n.tagName === 'tr');
  if (
    !table.sourceCodeLocation?.endTag ||
    !body.sourceCodeLocation?.endTag ||
    rows.length !== bodyRows.length ||
    rows.length < 60 ||
    rows.length > 100
  )
    throw new Error('Incomplete or invalid portal list');
  /** @type {Map<number, {entry:{post:number,hit:number,date:string}, signature:string, pinned:boolean, ordinary:boolean}>} */
  const entries = new Map();
  let ordinary = 0;
  for (const row of rows) {
    const cells = children(row).filter((n) => element(n) && n.tagName === 'td');
    if (cells.length !== 6 || !row.sourceCodeLocation?.endTag) throw new Error('Malformed portal list row');
    const post = positive(text(cells[0]).trim());
    assertUrl(attr(row, 'data-url'), bulletin, post);
    const pinned = hasClass(row, 'bc-s-post-notice');
    if (!pinned) ordinary++;
    const entry = { post, hit: count(text(cells[5])), date: validDate(text(cells[3]).trim()) };
    const signature = JSON.stringify([
      text(cells[1]).trim(),
      text(cells[2]).trim(),
      text(cells[4]).trim(),
      entry.date,
      entry.hit,
    ]);
    const previous = entries.get(post);
    if (previous) {
      if (previous.signature !== signature || (pinned ? previous.pinned : previous.ordinary))
        throw new Error(`Conflicting duplicate post ${post}`);
      previous.pinned = previous.ordinary = true;
    } else {
      entries.set(post, { entry, signature, pinned, ordinary: !pinned });
    }
  }
  // Awoonuri counts the pinned rows towards ls=60, not in addition to the page.
  if (!ordinary) throw new Error('Incomplete portal list');
  return [...entries.values()].map((value) => value.entry);
}

/** @param {string} value */
function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** @param {string} value @param {boolean} image @param {string} base */
function safeUrl(value, image, base) {
  if (image && /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value)) return value;
  if (!value.trim() || /\p{Cc}/u.test(value)) return null;
  try {
    const url = new URL(value, base);
    if (
      url.protocol === 'https:' ||
      url.protocol === 'http:' ||
      (!image && (url.protocol === 'mailto:' || url.protocol === 'tel:'))
    )
      return url.href;
  } catch {
    /* Invalid/unsafe links remain readable as text. */
  }
  return null;
}

/** @param {Node} node @param {string} base @returns {string} */
function sanitize(node, base) {
  if ('value' in node) return escapeHtml(node.value);
  if (!element(node)) return '';
  if (DROP_TAGS.has(node.tagName) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') return '';
  const inside = children(node)
    .map((child) => sanitize(child, base))
    .join('');
  if (!SAFE_TAGS.has(node.tagName)) return inside;
  const attrs = [];
  for (const { name, value } of node.attrs) {
    if (SAFE_ATTRS.has(name)) attrs.push(` ${name}="${escapeHtml(value)}"`);
    else if ((name === 'href' && node.tagName === 'a') || (name === 'src' && node.tagName === 'img')) {
      const url = safeUrl(value, name === 'src', base);
      if (url) attrs.push(` ${name}="${escapeHtml(url)}"`);
    }
  }
  const open = `<${node.tagName}${attrs.join('')}>`;
  return VOID_TAGS.has(node.tagName) ? open : `${open}${inside}</${node.tagName}>`;
}

/** @param {number} boardId @param {number} post @param {string} html @returns {{title:string,author:string,hit:number,registeredAt:string,content:string,attachments:{name:string,url:string}[]}} */
export function parseDetail(boardId, post, html) {
  const bulletin = board(boardId)[0];
  const base = detailUrl(boardId, post);
  const doc = documentFor(boardId, html);
  const identity = one(doc, (n) => n.tagName === 'input' && attr(n, 'id') === 'postViewUrl');
  assertUrl(attr(identity, 'value'), bulletin, post);
  const table = one(doc, (n) => n.tagName === 'table' && hasClass(n, 'kut-board-title-table'));
  const head = one(table, (n) => n.tagName === 'thead');
  let title = text(one(head, (n) => n.tagName === 'th'))
    .trim()
    .replace(/\s+/g, ' ');
  if (title.startsWith('[일반공지]')) {
    const subject = title.slice('[일반공지]'.length).trim();
    if (boardId === 5 || subject) title = subject;
  }
  if (!title) throw new Error('Missing portal title');
  const body = one(table, (n) => n.tagName === 'tbody');
  if (!table.sourceCodeLocation?.endTag) throw new Error('Incomplete portal detail metadata');
  const cells = all(body, (n) => n.tagName === 'td');
  if (cells.length !== 3) throw new Error('Malformed portal detail metadata');
  const author = text(cells[0]).trim();
  if (!author) throw new Error('Missing portal author');
  const registeredAt = text(cells[1]).trim().replace(' ', 'T');
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(registeredAt))
    throw new Error('Invalid portal timestamp');
  validDate(registeredAt.slice(0, 10));
  const hit = count(text(cells[2]));
  const area = one(doc, (n) => n.tagName === 'div' && hasClass(n, 'bc-s-post-ctnt-area'));
  if (!area.sourceCodeLocation?.endTag) throw new Error('Incomplete portal detail body');
  const attachmentLists = all(doc, (n) => n.tagName === 'ul' && attr(n, 'id') === 'tx_attach_list');
  if (attachmentLists.length > 1) throw new Error('Ambiguous attachments');
  /** @type {{name:string,url:string}[]} */ const attachments = [];
  if (attachmentLists.length) {
    if (!attachmentLists[0].sourceCodeLocation?.endTag) throw new Error('Incomplete attachment list');
    const slots = new Set();
    for (const item of children(attachmentLists[0]).filter((n) => element(n) && n.tagName === 'li')) {
      const nameArea = one(item, (n) => n.tagName === 'dt' && hasClass(n, 'tx-name'));
      const anchors = all(nameArea, (n) => n.tagName === 'a');
      if (!anchors.length) throw new Error('Missing attachment link');
      const name = text(anchors[0]).trim();
      if (!name) throw new Error('Missing attachment name');
      const raw = attr(anchors[0], 'href');
      let url;
      try {
        url = new URL(raw, base);
      } catch {
        throw new Error('Invalid attachment URL');
      }
      const params = url.searchParams;
      if (
        url.origin !== ORIGIN ||
        url.pathname !== PATH ||
        url.hash ||
        params.size !== 4 ||
        params.getAll('b').length !== 1 ||
        params.get('b') !== String(bulletin) ||
        params.getAll('p').length !== 1 ||
        params.get('p') !== String(post) ||
        params.getAll('a').length !== 1 ||
        params.get('a') !== 'fd' ||
        params.getAll('fs').length !== 1
      )
        throw new Error('Wrong attachment identity');
      const fs = positive(params.get('fs') ?? '');
      if (slots.has(fs) || url.username || url.password) throw new Error('Invalid attachment slot');
      slots.add(fs);
      const canonical = `${ORIGIN}${PATH}?b=${bulletin}&p=${post}&a=fd&fs=${fs}`;
      for (const anchor of anchors.slice(1)) {
        const other = new URL(attr(anchor, 'href'), base);
        if (other.href !== url.href) throw new Error('Conflicting attachment links');
      }
      attachments.push({ name, url: canonical });
    }
  }
  return {
    title,
    author,
    hit,
    registeredAt,
    content: `<html><head></head>${sanitize(area, base)}</html>`,
    attachments,
  };
}

/** Historical posts can have a post-specific permission notice. Never delete them or accept a generic login page.
 * @param {number} boardId @param {number} post @param {string} html
 * @returns {'visible'|'withdrawn'|'restricted'} */
export function postVisibility(boardId, post, html) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const tables = all(doc, (n) => n.tagName === 'table' && hasClass(n, 'kut-board-title-table'));
  const box = all(doc, (n) => n.tagName === 'div' && hasClass(n, 'bc-s-poplayout'));
  const titles = all(doc, (n) => n.tagName === 'title');
  if (!titles.length && !tables.length && box.length === 1 && attr(box[0], 'id') === 'postReadErrDiv') {
    const path = detailUrl(boardId, post).slice(ORIGIN.length);
    if (
      text(one(box[0], (n) => n.tagName === 'h2')).trim() === '권한안내' &&
      text(one(box[0], (n) => n.tagName === 'p' && hasClass(n, 'bc-s-boxgray'))).trim() === 'Access is denied' &&
      all(doc, (n) => n.tagName === 'link' && attr(n, 'href') === '/eXPortal/ctt/css/error.css').length === 1 &&
      all(doc, (n) => n.tagName === 'script' && text(n).includes(`var requestUrl = "${path}";`)).length === 1
    )
      return 'restricted';
  }
  if (titles.length !== 1 || text(titles[0]).trim() !== board(boardId)[1])
    throw new Error('Unconfirmed portal identity');
  if (tables.length === 1 && tables[0].sourceCodeLocation?.endTag) {
    const identity = one(doc, (n) => n.tagName === 'input' && attr(n, 'id') === 'postViewUrl');
    assertUrl(attr(identity, 'value'), board(boardId)[0], post);
    const body = one(doc, (n) => n.tagName === 'div' && hasClass(n, 'bc-s-post-ctnt-area'));
    if (!body.sourceCodeLocation?.endTag) throw new Error('Incomplete portal detail body');
    return 'visible';
  }
  if (
    !tables.length &&
    box.length === 1 &&
    all(box[0], (n) => n.tagName === 'h2' && text(n).trim() === '페이지 접근 안내').length === 1 &&
    all(
      box[0],
      (n) =>
        n.tagName === 'p' &&
        hasClass(n, 'bc-s-boxgray') &&
        text(n).replace(/\s+/g, ' ').trim() === '죄송합니다. 요청하신 페이지는 존재하지 않는 페이지입니다.',
    ).length === 1
  )
    return 'withdrawn';
  throw new Error('Unconfirmed portal withdrawal');
}
