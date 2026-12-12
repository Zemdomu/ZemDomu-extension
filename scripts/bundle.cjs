const path = require('node:path');
const esbuild = require('esbuild');

const coverage = process.argv.includes('--coverage');
const typescript = require.resolve('typescript', { paths: [path.dirname(require.resolve('zemdomu'))] });
const options = { bundle: true, platform: 'node', format: 'cjs', minify: !coverage };

Promise.all([
  esbuild.build({
    ...options,
    entryPoints: ['src/extension.ts'],
    outfile: 'dist/extension.js',
    external: ['vscode'],
    sourcemap: coverage,
    plugins: [{
      name: 'defer-typescript',
      setup(build) {
        build.onResolve({ filter: /^typescript$/ }, () => ({
          path: './typescript.js',
          external: true,
        }));
      },
    }],
  }),
  esbuild.build({
    ...options,
    entryPoints: [typescript],
    outfile: 'dist/typescript.js',
  }),
]).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
