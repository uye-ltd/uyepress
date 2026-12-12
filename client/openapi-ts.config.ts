import { defineConfig } from '@hey-api/openapi-ts';
import type { UserConfig } from '@hey-api/openapi-ts';

/** Generator settings, also used by `pnpm api:check` with a temporary output directory. */
export const apiClientConfig: {
  input: string;
  output: { path: string };
  plugins: UserConfig['plugins'];
} = {
  input: './openapi/openapi.json',
  output: { path: './src/shared/api/generated' },
  plugins: [
    '@hey-api/client-fetch',
    '@hey-api/typescript',
    {
      name: 'zod',
      // Binary strings (multipart uploads) are `Blob | File` in the types; validate them as blobs, not text.
      '~resolvers': {
        string: (ctx) =>
          ctx.schema.format === 'binary'
            ? ctx.$(ctx.plugin.imports.z).attr('instanceof').call(ctx.$('Blob'))
            : undefined,
      },
    },
    { name: '@hey-api/sdk', validator: true },
  ],
};

export default defineConfig(apiClientConfig);
