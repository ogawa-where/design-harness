// 型の見本を、型×テーマの組み合わせで examples/ に書き出し、検査にかける。見本の文は、枠の使い方の説明。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const themes = fs.readdirSync(path.join(HERE, 'themes')).map(f => f.replace('.css', ''));
const pats = JSON.parse(fs.readFileSync(path.join(HERE, 'patterns.json'), 'utf8')).patterns.map(p => p.name);
const motif = fs.readFileSync(path.join(HERE, 'parts', 'kendama-landed.html'), 'utf8').trimEnd();
const paper = motif.replaceAll('LINE1', 'm-line').replaceAll('LINE2', 'm-line-soft').replaceAll('HOLE', 'm-paper');
const deep = motif.replaceAll('LINE1', 'm-line-on-deep').replaceAll('LINE2', 'm-line-on-deep').replaceAll('HOLE', 'm-ink');
let bad = 0; const rows = [];
for (const p of pats) for (const t of themes) {
  const dir = path.join(ROOT, 'examples', `${p}-${t}`); fs.mkdirSync(dir, { recursive: true });
  const html = fs.readFileSync(path.join(HERE, 'examples', p + '.html'), 'utf8').replace('THEME', `<link rel="stylesheet" href="../../harness/themes/${t}.css">`).replace('MOTIF_PAPER', paper).replace('MOTIF_DEEP', deep);
  fs.writeFileSync(path.join(dir, 'index.html'), html); fs.writeFileSync(path.join(dir, 'claims.json'), '{"claims":[]}\n');
  const out = path.join(ROOT, 'out', 'examples', `${p}-${t}`);
  spawnSync('node', [path.join(HERE, 'check.mjs'), dir, '--out', out, '--quiet', '--example'], { stdio: 'inherit' });
  const r = JSON.parse(fs.readFileSync(path.join(out, 'report.json'), 'utf8'));
  const open = r.results.filter(x => ['不合格', '警告', '不明'].includes(x.status));
  if (r.summary.不合格 || r.summary.不明) bad++;
  rows.push(`${p}-${t}: 不合格 ${r.summary.不合格}、警告 ${r.summary.警告}` + open.map(x => `\n    [${x.status}] ${x.id} ${x.details.slice(0, 3).join(' / ')}`).join(''));
}
console.log(rows.join('\n'));
process.exit(bad ? 1 : 0);
