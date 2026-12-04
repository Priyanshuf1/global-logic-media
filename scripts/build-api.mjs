import { build } from 'esbuild';

await build({
  entryPoints: ['server/app.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  outfile: 'api/_app.mjs',
  sourcemap: false,
});

console.log('Bundled api/_app.mjs successfully.');
