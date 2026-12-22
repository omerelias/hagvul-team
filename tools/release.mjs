// Builds the app and puts it in the menu repository's team/ folder, which Vercel publishes on push.
//   node tools/release.mjs [path to maafiat-hagvul-menu]     (default: next to this repository)
// Only copies files; committing and pushing the menu repository stays a deliberate step.
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const menu = process.argv[2] || join(ROOT, '../maafiat-hagvul-menu');
const target = join(menu, 'team');
if (!existsSync(join(menu, 'vercel.json')) || !existsSync(join(menu, 'translations.json'))) { console.error(`זה לא מאגר התפריט: ${menu}`); process.exit(1); }

const { out, version, files } = await buildApp();
// the site is public: nothing but the app itself may be in it
const extra = files.filter(f => !/^(index\.html|manifest\.webmanifest|icons\/[\w-]+\.(png|svg)|assets\/[\w-]+\.(js|css))$/.test(f));
if (extra.length) { console.error('קבצים לא צפויים בבנייה:', extra); process.exit(1); }

for (const f of readdirSync(target, { withFileTypes: true })) rmSync(join(target, f.name), { recursive: true });
cpSync(out, target, { recursive: true });
const from = execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD']).toString().trim();
writeFileSync(join(target, 'version.txt'), `${version} · hagvul-team ${from}\nנבנה אוטומטית. לא עורכים כאן: המקור במאגר hagvul-team.\n`);
console.log(`team/ מוכן · גרסה ${version} · נשאר: git add team && git commit && git push במאגר התפריט`);
if (readFileSync(join(target, 'index.html'), 'utf8').includes('js/main.js')) { console.error('index.html לא נבנה כמו שצריך'); process.exit(1); }
