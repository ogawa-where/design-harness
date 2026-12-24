// AI レビューの資料を作り（pack）、返ってきた結果の形を確かめる（check）。
// レビューは2回に分ける。1回目はルールを渡さず、読み手として引っかかる所だけを挙げる。2回目でルールごとに判定する。
// 使い方: node harness/review.mjs pack | check [--out <検査の出力先>]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const oi = process.argv.indexOf('--out'); const OUT = path.resolve(oi >= 0 ? process.argv[oi + 1] : path.join(ROOT, 'out')); // 見本で試すときは --out で場所を変える
const json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16);
const rules = json(path.join(HERE, 'rules.json')).rules.filter(r => r.method === 'ai-review');
const brief = json(path.join(HERE, 'brief.json'));
const patterns = json(path.join(HERE, 'patterns.json')).patterns;
const png = path.join(OUT, 'form.png'), gray = path.join(OUT, 'form-gray.png'), reportPath = path.join(OUT, 'report.json');
const fail = msg => { console.error(msg); process.exit(1); };
if (!fs.existsSync(reportPath) || !fs.existsSync(png)) fail('先に npm run check を回す');
const report = json(reportPath);
const cmd = process.argv[2];
const reportOk = () => { if (report.summary.不合格 || report.summary.不明 || report.harnessErrors.length) fail('機械の検査に不合格が残っている。先に直す（前の段で落ちたものを後ろへ回さない）'); if (report.stage !== 'converge') fail('探索の段階の結果では AI レビューに進まない'); };
if (cmd === 'pack') {
  if (report.summary.不合格 || report.summary.不明 || report.harnessErrors.length) fail('機械の検査に不合格が残っている。先に直す（前の段で落ちたものを後ろへ回さない）');
  if (report.stage !== 'converge') fail('探索の段階の結果では AI レビューに進まない');
  const dir = path.join(OUT, 'review'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'fresh.md'), `# 1回目のレビュー（ルールを渡さない）

あなたは、選考の書類を1日に何十枚も読む人です。次の画像1枚だけを見てください。ほかの資料は読まないでください。作った人の説明はありません。

- 画像: ${png}

次の JSON だけを ${path.join(OUT, 'review-fresh.json')} に書いてください。

{"png": "${sha(png)}", "firstRead": "3秒で読み取れた主張を1文で。読み取れなければ「読み取れない」", "order": ["目が動いた順に、見た場所を短い言葉で"], "snags": [{"where": "紙面のどこ", "note": "読み手として引っかかったこと"}], "remember": "1時間後に覚えていそうなことを1つ"}

- 事実かどうかは判定しない。直し方は書かなくてよい。
- 褒める必要はない。引っかかる所がなければ snags は空でよい。
`);
  fs.writeFileSync(path.join(dir, 'rules.md'), `# 2回目のレビュー（ルールごとの判定）

作った担当とは別の担当が行う。作った担当の説明や意図は受け取らない。この資料と画像だけで判定する。

- 画像: ${png}
- 白黒にした画像: ${gray}

## 手順

1. 画像を3秒だけ見たつもりで、読み取れた主張を1文で書く（threeSecondClaim）。
2. この資料の最後にある「作り手が意図した主張」を読み、1で書いた文と合うかを判定する（AIR-001）。
3. 残りのルールを1件ずつ判定する。verdict は「合格」「不合格」「要確認」のどれか。where に紙面のどこを見たかを書く。
4. ルールにない観点で気になったことは、判定に混ぜず outOfRules に書く。

## 守ること

- 事実かどうかは判定しない。本人しか確かめられない。
- 好みで不合格にしない。ルールの文に照らして判定する。迷ったら「要確認」。
- 合格は、書かれたルールに反していないという意味で、出してよいという意味ではない。採否は本人が決める。

## 型が意図した読む順（AIR-002 で使う）

${(patterns.find(p => p.name === report.pattern) || { readingOrder: [] }).readingOrder.map(n => { const sl = patterns.find(p => p.name === report.pattern).slots.find(x => x.name === n); return `${n}（${sl ? sl.purpose : ''}）`; }).join(' → ')}

白黒の画像は、元の画像より粗い。色がなくても区別がつくかを見るためのもので、細かい文字の読みやすさは元の画像で見る。

## ルール

${rules.map(r => `### ${r.id} ${r.title}\n\n${r.desc}\n\n確かめ方と直し方: ${r.fix}`).join('\n\n')}

## 返す形

次の JSON だけを ${path.join(OUT, 'review.json')} に書く。findings には、上のルールをすべて1件ずつ入れる。

{"png": "${sha(png)}", "threeSecondClaim": "", "findings": [{"ruleId": "AIR-001", "verdict": "合格", "where": "", "note": ""}], "outOfRules": [{"where": "", "note": ""}]}

## 作り手が意図した主張（手順2で読む）

${brief.mainClaim == null ? '（未確定。AIR-001 は「要確認」とする）' : brief.mainClaim}
`);
  console.log(`資料を作った: ${path.join(dir, 'fresh.md')}（1回目）、${path.join(dir, 'rules.md')}（2回目）。別々の担当に渡す`);
} else if (cmd === 'check') {
  reportOk();
  const problems = [], cur = sha(png);
  const freshPath = path.join(OUT, 'review-fresh.json'), revPath = path.join(OUT, 'review.json');
  let fresh = null, rev = null;
  try { fresh = json(freshPath); } catch (e) { problems.push('1回目の結果（review-fresh.json）を読めない'); }
  try { rev = json(revPath); } catch (e) { problems.push('2回目の結果（review.json）を読めない'); }
  if (fresh) { if (fresh.png !== cur) problems.push('1回目の結果が、今の紙面のものでない（紙面を変えたらやり直す）'); if (!fresh.firstRead || !Array.isArray(fresh.order) || !Array.isArray(fresh.snags)) problems.push('1回目の結果の形が違う'); }
  const bad = [];
  if (rev) {
    if (rev.png !== cur) problems.push('2回目の結果が、今の紙面のものでない（紙面を変えたらやり直す）');
    if (!rev.threeSecondClaim) problems.push('threeSecondClaim がない');
    const f = Array.isArray(rev.findings) ? rev.findings : [];
    for (const r of rules) { const hits = f.filter(x => x.ruleId === r.id); if (hits.length !== 1) { problems.push(`${r.id} の判定が ${hits.length} 件`); continue; } const x = hits[0];
      if (!['合格', '不合格', '要確認'].includes(x.verdict)) problems.push(`${r.id} の verdict が違う`);
      if (!x.where || [...x.where].length < 2) problems.push(`${r.id} の where がない`);
      if (x.verdict !== '合格' && (!x.note || [...x.note].length < 5)) problems.push(`${r.id} の note がない`);
      if (x.verdict !== '合格') bad.push(`[${x.verdict}] ${r.id} ${r.title}: ${x.where} — ${x.note}`); }
    for (const x of f) if (!rules.some(r => r.id === x.ruleId)) problems.push(`ルールにない番号: ${x.ruleId}`);
  }
  for (const p of problems) console.log('形の不備: ' + p);
  if (fresh) { console.log(`1回目に読み取られた主張: ${fresh.firstRead}`); for (const s of fresh.snags) console.log(`  引っかかり: ${s.where} — ${s.note}`); }
  for (const b of bad) console.log(b);
  if (rev) for (const o of rev.outOfRules || []) console.log(`  ルールにない観点: ${o.where} — ${o.note}`);
  console.log(problems.length ? '形の不備がある。レビューをやり直す' : `AI レビュー ${rules.length} 件: 不合格 ${bad.filter(b => b.startsWith('[不合格]')).length}、要確認 ${bad.filter(b => b.startsWith('[要確認]')).length}。引っかかりとルールにない観点は feedback/log.md に書く`);
  process.exit(problems.length || bad.some(b => b.startsWith('[不合格]')) ? 1 : 0);
} else fail('pack か check を渡す');
