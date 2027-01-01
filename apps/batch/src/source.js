import { createHash } from 'node:crypto';
import { detailUrl, listUrl, parseDetail, parseList } from './portal.js';

const MIB = 1024 * 1024;
const PART_SIZE = 5 * MIB;
const MAX_FILE = 256 * MIB;
const AGENT = 'KOIN-Public-Notices/1.0 (+https://koreatech.in)';

/** Fail closed on bad source data or a rejected request. Only transport failures are retryable. */
export class Rejected extends Error {}

/** @param {Response} response @param {string} service */
export async function requireSuccess(response, service) {
  if (response.status === 200 && !response.redirected && response.body) return response.body;
  await response.body?.cancel();
  const message = `${service}: HTTP ${response.status}`;
  if (response.status >= 500 || response.status === 429 || response.status === 408) throw new Error(message);
  throw new Rejected(message);
}

/** @param {string} url @param {boolean} file */
async function download(url, file) {
  const response = await fetch(url, {
    headers: { Accept: file ? '*/*' : 'text/html', 'User-Agent': AGENT },
    redirect: 'manual',
    signal: AbortSignal.timeout(file ? 120_000 : 25_000),
  });
  const stream = await requireSuccess(response, 'portal');
  const mime = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  const disposition = response.headers.get('content-disposition') ?? '';
  const valid = file
    ? /^attachment(?:;|$)/i.test(disposition) && mime !== 'text/html' && mime !== 'application/xhtml+xml'
    : mime === 'text/html';
  if (!valid || Number(response.headers.get('content-length')) > (file ? MAX_FILE : 8 * MIB)) {
    await stream.cancel();
    throw new Rejected('Unexpected portal document');
  }
  return stream;
}

/** @param {string} url */
export async function readHtml(url) {
  const stream = await download(url, false);
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let size = 0;
  let html = '';
  for await (const chunk of stream) {
    size += chunk.byteLength;
    if (size > 8 * MIB) throw new Rejected('Portal page too large');
    html += decoder.decode(chunk, { stream: true });
  }
  return html + decoder.decode();
}

/** @param {number} board */
export async function listing(board) {
  const html = await readHtml(listUrl(board));
  try {
    return parseList(board, html);
  } catch {
    throw new Rejected(`Invalid list for board ${board}`);
  }
}

/** @param {R2Bucket} bucket @param {number} board @param {number} post */
export async function article(bucket, board, post) {
  const html = await readHtml(detailUrl(board, post));
  let item;
  try {
    item = parseDetail(board, post, html);
  } catch {
    throw new Rejected(`Invalid article ${board}:${post}`);
  }
  const { content, ...metadata } = item;
  const bytes = new TextEncoder().encode(content);
  if (bytes.byteLength > 4 * MIB) throw new Rejected(`Java content limit exceeded for ${board}:${post}`);
  const contentSha256 = createHash('sha256').update(bytes).digest('hex');
  const key = `articles/content/board_${board}/${contentSha256}.txt`;
  if (!(await bucket.head(key))) {
    await bucket.put(key, bytes, {
      sha256: contentSha256,
      onlyIf: { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: 'text/plain; charset=utf-8' },
    });
  }
  return { post, ...metadata, contentSha256 };
}

/** @param {ReadableStream<Uint8Array>} body */
async function fingerprint(body) {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > MAX_FILE) throw new Rejected('Portal attachment too large');
    hash.update(chunk);
  }
  if (!size) throw new Rejected('Empty portal attachment');
  return { size, sha256: hash.digest('hex') };
}

/**
 * The portal sends chunked downloads. Keep one multipart block, not an entire file, in the isolate.
 * Incomplete uploads never replace the last good copy. The public API keeps the original download URL.
 * @param {R2Bucket} bucket @param {number} board @param {number} post @param {{name:string,url:string}} file
 */
export async function attachment(bucket, board, post, file) {
  const slot = new URL(file.url).searchParams.get('fs');
  const key = `attachments/board_${board}/${post}/${slot}`;
  const existing = await bucket.head(key);
  const storedHash = existing?.checksums.toJSON().sha256;
  let expected;
  if (existing && existing.size > PART_SIZE) {
    // 멀티파트 ETag는 파일 전체의 체크섬이 아니다. 같은 슬롯의 변경 여부를 스트림으로 확인한다.
    const current = await fingerprint(await download(file.url, true));
    if (current.size === existing.size) {
      let digest = storedHash ?? existing.customMetadata?.sha256;
      if (!digest) {
        const previous = await bucket.get(key, { onlyIf: { etagMatches: existing.etag } });
        if (!previous || !('body' in previous)) throw new Error('Attachment changed during comparison');
        digest = (await fingerprint(previous.body)).sha256;
      }
      if (digest === current.sha256) return { ...file, sha256: digest };
    }
    // 대용량 파일의 실제 변경 때만 원문을 다시 읽고, 도중에 바뀌면 게시하지 않는다.
    expected = current.sha256;
  }
  const body = await download(file.url, true);
  const hash = createHash('sha256');
  const parts = [];
  let upload;
  let size = 0;
  let used = 0;
  let block = new Uint8Array(0);
  try {
    for await (const chunk of body) {
      size += chunk.byteLength;
      if (size > MAX_FILE) throw new Rejected('Portal attachment too large');
      hash.update(chunk);
      for (let offset = 0; offset < chunk.byteLength;) {
        if (used === PART_SIZE) {
          upload ??= await bucket.createMultipartUpload(key, expected ? { customMetadata: { sha256: expected } } : {});
          parts.push(await upload.uploadPart(parts.length + 1, block));
          used = 0;
        }
        const length = Math.min(PART_SIZE - used, chunk.byteLength - offset);
        if (used + length > block.byteLength) {
          const grown = new Uint8Array(Math.min(PART_SIZE, Math.max(used + length, 64 * 1024, block.byteLength * 2)));
          grown.set(block);
          block = grown;
        }
        block.set(chunk.subarray(offset, offset + length), used);
        offset += length;
        used += length;
      }
    }
    if (!size) throw new Rejected('Empty portal attachment');
    const sha256 = hash.digest('hex');
    if (expected && expected !== sha256) throw new Rejected('Attachment changed during collection');
    const last = block.subarray(0, used);
    if (upload) {
      parts.push(await upload.uploadPart(parts.length + 1, last));
      await upload.complete(parts);
    } else if (existing?.size !== size || storedHash !== sha256) {
      await bucket.put(key, last, { sha256 });
    }
    return { ...file, sha256 };
  } catch (error) {
    if (upload) await upload.abort();
    throw error;
  }
}
