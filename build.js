// node build.js -> docs/index.html, one file that works offline.
import { build, transform } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const common = { bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', charset: 'utf8' };
const worker = {
  name: 'worker',
  setup(b) {
    b.onResolve({ filter: /^worker:/ }, (a) => ({ path: resolve(dirname(a.importer), a.path.slice(7)), namespace: 'worker' }));
    b.onLoad({ filter: /.*/, namespace: 'worker' }, async (a) => {
      const r = await build({ ...common, entryPoints: [a.path] });
      return { contents: r.outputFiles[0].text, loader: 'text' };
    });
  },
};
const js = await build({ ...common, entryPoints: ['src/ui/main.js'], plugins: [worker], loader: { '.jpg': 'dataurl' } });
const css = await build({ entryPoints: ['src/ui/style.css'], minify: true, write: false });
const face = (name, file) => `@font-face{font-family:"${name}";src:url(data:font/woff2;base64,${readFileSync(file).toString('base64')}) format("woff2");font-display:block}`;
const safe = (s) => s.replace(/<\/script/gi, '<\\/script');
const parts = {
  FONTS: face('Routed Gothic', 'src/ui/routed-gothic.woff2') + face('Routed Gothic Wide', 'src/ui/routed-gothic-wide.woff2'),
  STYLE: css.outputFiles[0].text,
  SIGNATURE: safe((await transform(readFileSync('src/ui/signature.js', 'utf8'), { minify: true, charset: 'utf8' })).code),
  SCRIPT: safe(js.outputFiles[0].text),
};
const page = readFileSync('src/ui/index.html', 'utf8').replace(/\/\*(FONTS|STYLE|SIGNATURE|SCRIPT)\*\//g, (_, k) => parts[k]);
mkdirSync('docs', { recursive: true });
writeFileSync('docs/index.html', page);
writeFileSync('docs/.nojekyll', '');
console.log(`docs/index.html ${(page.length / 1024).toFixed(0)} KB`);
