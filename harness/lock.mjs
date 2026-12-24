// ハーネスの現在の中身を lock.json に記録する。変えた理由を書いた DDR の番号が要る。
// 使い方: node harness/lock.mjs --ddr DDR-0006
import fs from 'node:fs';
import path from 'node:path';
import { hashHarness } from './hash.mjs';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const i = process.argv.indexOf('--ddr'); const ddr = i >= 0 ? process.argv[i + 1] : null;
const files = fs.readdirSync(path.join(ROOT, 'context', 'decisions'));
if (!ddr || !files.some(f => f.startsWith(ddr + '-'))) { console.error('変えた理由を書いた DDR の番号を --ddr で渡す（context/decisions/ にあるもの）'); process.exit(2); }
const lockPath = path.join(HERE, 'lock.json');
const prev = fs.existsSync(lockPath) ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : { history: [] };
const now = hashHarness(HERE);
fs.writeFileSync(lockPath, JSON.stringify({ note: 'ハーネスの中身の記録。check.mjs が毎回照合する。手で書き換えない。', files: now, history: [...prev.history, { at: new Date().toISOString().slice(0, 10), ddr }] }, null, 2));
console.log(`lock.json を更新した（${Object.keys(now).length} ファイル、${ddr}）`);
