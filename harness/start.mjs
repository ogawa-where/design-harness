// 型とテーマを選んで、src/ に書き始めの紙面を置く。すでにあれば上書きしない。
// 使い方: node harness/start.mjs <型> <テーマ | none> [置き場所]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const [pat, theme, to] = process.argv.slice(2);
const pats = JSON.parse(fs.readFileSync(path.join(HERE, 'patterns.json'), 'utf8')).patterns.map(p => p.name);
const themes = fs.readdirSync(path.join(HERE, 'themes')).map(f => f.replace('.css', ''));
if (!pats.includes(pat) || !(theme === 'none' || themes.includes(theme))) { console.error(`型は ${pats.join(' / ')}、テーマは ${themes.join(' / ')} / none（色のない骨組み）`); process.exit(2); }
const dir = path.resolve(to || path.join(ROOT, 'src')), file = path.join(dir, 'index.html');
if (fs.existsSync(file)) { console.error(`すでにある: ${file}。上書きしない`); process.exit(2); }
const rel = path.relative(dir, HERE).split(path.sep).join('/') + '/';
const motif = fs.readFileSync(path.join(HERE, 'parts', 'kendama-landed.html'), 'utf8').trimEnd();
const paper = motif.replaceAll('LINE1', 'm-line').replaceAll('LINE2', 'm-line-soft').replaceAll('HOLE', 'm-paper');
const deep = motif.replaceAll('LINE1', 'm-line-on-deep').replaceAll('LINE2', 'm-line-on-deep').replaceAll('HOLE', 'm-ink');
const html = fs.readFileSync(path.join(HERE, 'examples', pat + '.html'), 'utf8').replaceAll('../../harness/', rel)
  .replace('THEME\n', theme === 'none' ? '' : `<link rel="stylesheet" href="${rel}themes/${theme}.css">\n`).replace('MOTIF_PAPER', paper).replace('MOTIF_DEEP', deep)
  .replace('</head>', '<link rel="stylesheet" href="page.css">\n</head>');
fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, html);
if (!fs.existsSync(path.join(dir, 'page.css'))) fs.writeFileSync(path.join(dir, 'page.css'), '/* 配置と余白だけを書く。値は var(--sp-N) と決まった語だけ */\n');
if (!fs.existsSync(path.join(dir, 'claims.json'))) fs.writeFileSync(path.join(dir, 'claims.json'), '{"claims":[]}\n');
console.log(`置いた: ${file}（型 ${pat}、テーマ ${theme}）。文は枠の説明なので、本人の言葉に置き換える`);
