import assert from 'node:assert/strict';
import { createDecipheriv, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

import { sentryVitePlugin } from '@sentry/vite-plugin';
import { build } from 'vite';

import { stageSourceMaps } from '../scripts/stage-maps.mjs';

test('stage는 Sentry가 코드를 삽입한 최종 위치를 복원하고 원문과 평문 맵을 배포하지 않는다', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'koin-stage-maps-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const commit = 'abc1234567'.repeat(4);
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const input = join(root, 'entry.js');
  writeFileSync(
    input,
    `function fail() {
  throw new Error('broken');
}
new Worker(new URL('./worker.js', import.meta.url));
import url from './static.js?url&no-inline';
console.log(url);
fail();`,
  );
  writeFileSync(join(root, 'worker.js'), "self.postMessage('ready');");
  writeFileSync(join(root, 'static.js'), 'console.log(42);');
  mkdirSync(join(root, 'public', 'tiles.map'), { recursive: true });
  writeFileSync(join(root, 'public', 'tiles.map', 'data.json'), '{}');
  writeFileSync(join(root, 'public', 'extra.css.map'), '{}');
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    build: { minify: false, sourcemap: 'hidden', rolldownOptions: { input } },
    plugins: [
      sentryVitePlugin({
        silent: true,
        telemetry: false,
        release: { name: commit, create: false, finalize: false, setCommits: false },
        sourcemaps: { disable: 'disable-upload' },
      }),
      stageSourceMaps(commit, publicKey),
    ],
  });

  const dist = join(root, 'dist');
  const files = readdirSync(dist, { recursive: true, encoding: 'utf8' });
  assert.deepEqual(
    files.filter((file) => file.endsWith('.map') && file !== 'tiles.map'),
    [],
  );
  const script = files.find((file) => basename(file).startsWith('entry-') && file.endsWith('.js'));
  const worker = files.find((file) => basename(file).startsWith('worker-') && file.endsWith('.js'));
  assert.ok(script && worker);
  assert.equal(readFileSync(join(dist, 'tiles.map', 'data.json'), 'utf8'), '{}');
  const asset = files.find((file) => basename(file).startsWith('static-') && file.endsWith('.js'));
  assert.ok(asset && !files.includes(`${asset}.kmap`));
  const code = readFileSync(join(dist, script), 'utf8');
  assert.match(code, /sentry-dbid-/);
  assert.doesNotMatch(code, /sourceMappingURL/);
  function openMap(path: string) {
    const bytes = readFileSync(join(dist, `${path}.kmap`));
    const key = privateDecrypt({ key: privateKey, oaepHash: 'sha256' }, bytes.subarray(0, 384));
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(384, 396));
    cipher.setAAD(Buffer.from(`${commit}\n/${path.replaceAll('\\', '/')}`));
    cipher.setAuthTag(bytes.subarray(396, 412));
    const map = JSON.parse(gunzipSync(Buffer.concat([cipher.update(bytes.subarray(412)), cipher.final()])).toString());
    assert.equal(map.version, 3);
    assert.ok(!('sourcesContent' in map));
    return map;
  }

  assert.match(openMap(worker).sources[0], /worker\.js$/);
  const lines = code.split('\n');
  const index = lines.findIndex((line) => line.includes('throw new Error'));
  const entry = new SourceMap(openMap(script)).findEntry(index, lines[index].indexOf('throw'));
  assert.ok('originalSource' in entry);
  assert.match(entry.originalSource, /entry\.js$/);
  assert.equal(entry.originalLine, 1);
});
