// ハーネスの中身のハッシュ。check.mjs と lock.mjs が同じものを使う。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export function hashHarness(harnessDir) {
  const root = path.join(harnessDir, '..'), list = [];
  const walk = d => { for (const f of fs.readdirSync(d).sort()) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f !== 'lock.json') list.push(p); } };
  walk(harnessDir); list.push(path.join(root, 'CLAUDE.md'), path.join(root, 'package.json'), path.join(root, 'package-lock.json'));
  const o = {};
  for (const p of list) if (fs.existsSync(p)) o[path.relative(root, p)] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16);
  return o;
}
