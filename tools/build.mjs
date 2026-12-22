// Builds src/ into dist/: a folder of static files that can be served from anywhere.
//   node tools/build.mjs            production
//   node tools/build.mjs --dev      demo on http://localhost:4300, rebuilt on every page load
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

export async function buildApp({ out = join(ROOT, 'dist'), testApi = '', demo = false, minify = true } = {}) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const r = await build({
    entryPoints: { app: join(SRC, 'js/main.js'), style: join(SRC, 'css/index.css') },
    outdir: join(out, 'assets'), entryNames: '[name]-[hash]', chunkNames: '[name]-[hash]',
    bundle: true, splitting: true, format: 'esm', target: ['es2021', 'safari15'], minify, charset: 'utf8', loader: { '.svg': 'dataurl' },
    metafile: true, logLevel: 'error', define: testApi ? { HG_TEST_API: JSON.stringify(testApi) } : {},
  });
  const outputs = Object.keys(r.metafile.outputs).map(f => relative(out, join(process.cwd(), f)));
  const find = re => outputs.find(f => re.test(f));
  const entry = Object.entries(r.metafile.outputs).find(([, o]) => o.entryPoint && o.entryPoint.endsWith('js/main.js'));
  // fetched together with the page, instead of one after the other
  const early = entry[1].imports.filter(i => i.kind === 'import-statement').map(i => relative(out, join(process.cwd(), i.path)));
  writeFileSync(join(out, 'index.html'), readFileSync(join(SRC, 'index.html'), 'utf8')
    .replace('css/index.css', find(/style-.*\.css$/)).replace('js/main.js', find(/app-.*\.js$/))
    .replace('<!-- early -->', early.map(f => `<link rel="modulepreload" href="${f}">`).join('\n')));
  cpSync(join(SRC, 'icons'), join(out, 'icons'), { recursive: true });
  cpSync(join(SRC, 'manifest.webmanifest'), join(out, 'manifest.webmanifest'));
  // the service worker carries the exact list of files of this version
  const list = walk(out).map(f => relative(out, f)).sort();
  const version = createHash('sha256').update(list.map(f => f + createHash('sha256').update(readFileSync(join(out, f))).digest('hex')).join('\n') + readFileSync(join(SRC, 'sw.js'))).digest('hex').slice(0, 10);
  writeFileSync(join(out, 'sw.js'), readFileSync(join(SRC, 'sw.js'), 'utf8').replace("'__VERSION__'", JSON.stringify(version)).replace("['__FILES__']", JSON.stringify(list)));
  if (demo) cpSync(join(ROOT, 'tools/demo.json'), join(out, 'demo.json'));
  return { out, version, files: list };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--dev')) {
    const { serve } = await import('./serve.mjs');
    const out = join(ROOT, '.dev');
    await serve(out, { port: 4300, before: () => buildApp({ out, demo: true, minify: false }) });
    console.log('הדגמה: http://localhost:4300');
  } else {
    const { version, files, out } = await buildApp();
    console.log(`dist/ מוכן · גרסה ${version} · ${files.length} קבצים · ${Math.round(files.reduce((s, f) => s + statSync(join(out, f)).size, 0) / 1024)}KB`);
  }
}
