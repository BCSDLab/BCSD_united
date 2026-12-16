import { createCipheriv, createPublicKey, publicEncrypt, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

function encryptMap(source, publicKey, aad) {
  const map = JSON.parse(source);
  delete map.sourcesContent;
  const key = randomBytes(32);
  const wrappedKey = publicEncrypt({ key: publicKey, oaepHash: 'sha256' }, key);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad));
  const ciphertext = cipher.update(gzipSync(JSON.stringify(map)));
  const final = cipher.final();
  return Buffer.concat([wrappedKey, iv, cipher.getAuthTag(), ciphertext, final]);
}

/** @returns {import('vite').Plugin} */
export function stageSourceMaps(
  commit,
  publicKey = createPublicKey(readFileSync(new URL('./stage-maps.pub', import.meta.url))),
) {
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Stage source maps require a full WORKERS_CI_COMMIT_SHA.');
  if (publicKey.asymmetricKeyType !== 'rsa' || publicKey.asymmetricKeyDetails?.modulusLength !== 3072) {
    throw new Error('Stage source maps require an RSA-3072 public key.');
  }

  return {
    name: 'koin-stage-source-maps',
    applyToEnvironment: (environment) => environment.name === 'client',
    // Sentry가 디버그 ID를 넣고 업로드를 마친 뒤, 배포할 청크와 같은 빌드의 맵만 암호화한다.
    writeBundle: {
      order: 'post',
      handler({ dir }, bundle) {
        if (!dir) throw new Error('Stage source maps require a client output directory.');
        try {
          for (const output of Object.values(bundle)) {
            const { fileName } = output;
            if (!fileName.endsWith('.js')) continue;
            // URL 임포트의 원본 JS와 가상 런타임에는 맵이 없다. 변환한 청크는 맵이 반드시 필요하다.
            if (
              !bundle[`${fileName}.map`] &&
              (output.type === 'asset' || output.moduleIds.every((id) => id.startsWith('\0')))
            )
              continue;
            const path = join(dir, fileName);
            const map = readFileSync(`${path}.map`, 'utf8');
            writeFileSync(`${path}.kmap`, encryptMap(map, publicKey, `${commit}\n/${fileName}`));
          }
        } finally {
          // Sentry 토큰이 없어도 CSS와 public 디렉터리에서 복사한 맵까지 지운다.
          for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
            if (!file.isDirectory() && file.name.endsWith('.map')) unlinkSync(join(file.parentPath, file.name));
          }
        }
      },
    },
  };
}
