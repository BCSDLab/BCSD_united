import { fileURLToPath } from 'node:url';

import { compileString, sassNull } from 'sass';
import { normalizePath } from 'vite';
import type { Plugin } from 'vite';

const tokenModule = 'virtual:koin-design-tokens';
const resolvedTokenModule = `\0${tokenModule}`;
const tokensDirectory = fileURLToPath(new URL('./src/utils/scss/', import.meta.url));

export function designTokens(): Plugin {
  let sources = new Set<string>();

  return {
    name: 'koin-design-tokens',
    resolveId(id) {
      return id === tokenModule ? resolvedTokenModule : null;
    },
    load(id) {
      if (id !== resolvedTokenModule) return null;
      const tokens: Array<{ name: string; kind: string; value: string }> = [];
      const result = compileString(
        `@use "sass:meta";
         @use "tokens";
         @each $name, $value in meta.module-variables("tokens") {
           @if meta.type-of($value) != color {
             $ignored: record-koin-token($name, meta.type-of($value), meta.inspect($value));
           }
         }`,
        {
          loadPaths: [tokensDirectory],
          functions: {
            'record-koin-token($name, $kind, $value)': ([name, kind, value]) => {
              tokens.push({
                name: name.assertString().text,
                kind: kind.assertString().text,
                value: value.assertString().text,
              });

              return sassNull;
            },
          },
        },
      );
      sources = new Set(
        result.loadedUrls.filter((url) => url.protocol === 'file:').map((url) => normalizePath(fileURLToPath(url))),
      );
      sources.forEach((path) => this.addWatchFile(path));

      return `export default ${JSON.stringify(tokens)};`;
    },
    handleHotUpdate({ file, modules, server }) {
      if (!sources.has(normalizePath(file))) return;
      const tokenNode = server.moduleGraph.getModuleById(resolvedTokenModule);

      return tokenNode ? [...modules, tokenNode] : undefined;
    },
  };
}
