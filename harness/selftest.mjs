// ハーネス自体の動作確認。合格する見本を1か所ずつ壊し、狙ったルールが狙った強さ（不合格・警告）で出ることを確かめる。
// 壊し方には、過去に通り抜けた抜け道をそのまま入れてある。ルールや検査を変えたら必ず回す。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const WORK = path.join(ROOT, 'out', 'selftest');
fs.rmSync(WORK, { recursive: true, force: true });
const rules = JSON.parse(fs.readFileSync(path.join(HERE, 'rules.json'), 'utf8')).rules;
const motif = fs.readFileSync(path.join(HERE, 'parts', 'kendama-landed.html'), 'utf8').replaceAll('LINE1', 'm-line-on-deep').replaceAll('LINE2', 'm-line-on-deep').replaceAll('HOLE', 'm-ink');
const BASE = fs.readFileSync(path.join(HERE, 'examples', 'split.html'), 'utf8').replace('THEME', '<link rel="stylesheet" href="../../harness/themes/sumi.css">').replace('MOTIF_DEEP', motif)
  .replace('</head>', '<link rel="stylesheet" href="page.css">\n</head>');
const CSS = '[data-block="result"] { align-self: end; }\n';
const okClaim = { id: 'C-01', kind: 'own', text: '参加者は12人', status: 'confirmed', confirmedBy: '本人', confirmedAt: '2026-12-20' };
const withClaim = (h, attr = 'data-claim="C-01"', text = '参加者は12人') => h.replace('<h2 class="heading">結果を一文で言い切る枠</h2>', `<h2 class="heading" ${attr}>${text}</h2>`);
const long = '同じ文をくり返して、枠からあふれさせます。'.repeat(90);
// 各ケース: [名前, 狙うルール, { html, css, claims, harness(dir), example }]
const cases = [
  ['base', [], {}],
  ['base-claim', [], { html: h => withClaim(h), claims: [okClaim] }],
  ['two-h1', ['SRC-001'], { html: h => h.replace('<h2 class="heading">過程を、順に見せる枠</h2>', '<h1 class="heading">過程を、順に見せる枠</h1>') }],
  ['script', ['SRC-002'], { html: h => h.replace('</main>', '<script>document.title=1</script></main>') }],
  ['style-attr', ['SRC-002'], { html: h => h.replace('<p class="lede">', '<p class="lede" style="color:red">') }],
  ['iframe', ['SRC-002'], { html: h => h.replace('</main>', '<iframe src="x.html"></iframe></main>') }],
  ['style-el', ['SRC-002', 'SRC-010'], { html: h => h.replace('</head>', '<style>.body{color:red}</style></head>') }],
  ['external-img', ['SRC-003', 'SRC-007', 'NET-001'], { html: h => h.replace('<p class="meta">', '<img src="https://example.com/a.png" alt="図"><p class="meta">') }],
  ['class-single-quote', ['SRC-004'], { html: h => h.replace('<p class="lede">', "<p class='lede hack'>") }],
  ['placeholder', ['SRC-005'], { html: h => h.replace('氏名と所属を置く枠', 'TODO 氏名') }],
  ['placeholder-alt', ['SRC-005'], { html: h => h.replace('aria-label="けん玉。', 'aria-label="ダミー。') }],
  ['emoji', ['SRC-006'], { html: h => h.replace('氏名と所属を置く枠', '氏名と所属 🚀') }],
  ['img-no-alt', ['SRC-007'], { html: h => h.replace('<p class="meta">', '<img src="../assets/a.png"><p class="meta">') }],
  ['no-lang', ['SRC-008'], { html: h => h.replace('<html lang="ja">', '<html>') }],
  ['no-data-block', ['SRC-009', 'PAT-002'], { html: h => h.replace(' data-block="digital"', '') }],
  ['link-unquoted', ['SRC-010'], { html: h => h.replace('</head>', '<link rel=stylesheet href=extra.css></head>'), extra: { 'extra.css': '.body{color:red}' } }],
  ['outside-sheet', ['SRC-011'], { html: h => h.replace('</main>', '</main><p class="body">外に置いた文字</p>') }],
  ['css-color', ['TOK-001'], { css: c => c + '.lede { color: var(--c-accent); }' }],
  ['css-scale', ['TOK-001'], { css: c => c + '[data-block="process"] { scale: 0.85; }' }],
  ['css-matrix', ['TOK-001'], { css: c => c + '[data-block="process"] { transform: matrix(0.9, 0, 0, 0.9, 0, 0); }' }],
  ['css-outline', ['TOK-001'], { css: c => c + '.panel { outline: 1px solid red; box-shadow: 0 0 2px orange; }' }],
  ['css-font', ['TOK-001'], { css: c => c + '.body { font: 700 9pt serif; }' }],
  ['css-opacity', ['TOK-001'], { css: c => c + '.lede { opacity: 0; }' }],
  ['css-raw-length', ['TOK-002'], { css: c => c + '.lede { margin-top: 7px; }' }],
  ['css-calc', ['TOK-002'], { css: c => c + '.lede { margin-top: calc(var(--sp-1) - var(--sp-6)); }' }],
  ['css-negative', ['TOK-002'], { css: c => c + '.lede { margin-top: -2mm; }' }],
  ['css-media', ['TOK-003'], { css: c => c + '@media print { .lede { margin: 0; } }' }],
  ['css-pseudo', ['TOK-003'], { css: c => c + '.lede::after { content: " 売上300%"; }' }],
  ['css-important', ['TOK-003'], { css: c => c + '.lede { margin-top: var(--sp-2) !important; }' }],
  ['css-token-override', ['TOK-003', 'TOK-005'], { css: c => c + ':root { --sp-3: 3.7mm; --lh-body: 1.2; --font-text: "Hiragino Mincho ProN", serif; }' }],
  ['css-token-local', ['TOK-005'], { css: c => c + '.lede { --fs-3: 6pt; }' }],
  ['no-pattern', ['PAT-001'], { html: h => h.replace('class="sheet p-split"', 'class="sheet"') }],
  ['unknown-slot', ['PAT-002'], { html: h => h.replace('data-block="digital"', 'data-block="extra"') }],
  ['bleed-text', ['PAT-002'], { html: h => h.replace('<div class="bleed"></div>', '<div class="bleed">文字</div>') }],
  ['claim-unknown', ['CLM-001'], { html: h => withClaim(h, "data-claim='C-99'") }],
  ['claim-unconfirmed', ['CLM-002'], { html: h => withClaim(h), claims: [{ ...okClaim, status: 'unconfirmed' }] }],
  ['claim-no-confirmer', ['CLM-002'], { html: h => withClaim(h), claims: [{ id: 'C-01', kind: 'own', text: '参加者は12人', status: 'confirmed' }] }],
  ['claim-fact-no-evidence', ['CLM-002'], { html: h => withClaim(h), claims: [{ ...okClaim, kind: 'fact', status: 'verified', confirmedBy: '確認担当' }] }],
  ['claim-text-mismatch', ['CLM-005'], { html: h => withClaim(h, 'data-claim="C-01"', '参加者は120人'), claims: [okClaim] }],
  ['claim-wrapper', ['CLM-005', 'CLM-003'], { html: h => h.replace('class="block panel" data-block="result"', 'class="block panel" data-block="result" data-claim="C-01"').replace('結果を一文で言い切る枠', '売上を300%伸ばした'), claims: [okClaim] }],
  ['digits', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '利用者は1200人') }],
  ['circled', ['CLM-003'], { html: h => h.replace('ぶつかった壁', '①ぶつかった壁') }],
  ['quote-marks', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '「やってみなはれ」に共感') }],
  ['kanji-number', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '三百人に届けた') }],
  ['vague', ['WRD-001'], { html: h => h.replace('結果を一文で言い切る枠', '様々な挑戦をした') }],
  ['overflow', ['PDF-001', 'LAY-001', 'LAY-002', 'PAT-003'], { html: h => h.replace('何を使い、何を作り、どこに効いたかを書きます。', long) }],
  ['white-on-paper', ['COL-001'], { html: h => h.replace('class="block" data-block="process"', 'class="block on-deep" data-block="process"') }],
  ['deviation-ok', [], { html: h => h.replace('結果を一文で言い切る枠', '様々な挑戦をした'), extra: { 'deviations.json': JSON.stringify({ deviations: [{ ruleId: 'WRD-001', where: '様々な', reason: '見本で宣言の動きを確かめるため', approvedBy: '本人', approvedAt: '2026-12-20' }] }) }, expectStatus: { 'WRD-001': '了承済み' } }],
  ['deviation-error-rule', ['DEV-001', 'CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '利用者は1200人'), extra: { 'deviations.json': JSON.stringify({ deviations: [{ ruleId: 'CLM-003', where: 'pull', reason: '数字をそのまま載せたいので通したい', approvedBy: '本人', approvedAt: '2026-12-20' }] }) } }],
  ['deviation-no-approval', ['DEV-001', 'WRD-001'], { html: h => h.replace('結果を一文で言い切る枠', '様々な挑戦をした'), extra: { 'deviations.json': JSON.stringify({ deviations: [{ ruleId: 'WRD-001', where: '様々な', reason: '見本で宣言の動きを確かめるため', approvedBy: '作成担当', approvedAt: '2026-12-20' }] }) } }],
  ['deviation-stale', ['DEV-001'], { extra: { 'deviations.json': JSON.stringify({ deviations: [{ ruleId: 'WRD-001', where: '様々な', reason: '見本で宣言の動きを確かめるため', approvedBy: '本人', approvedAt: '2026-12-20' }] }) } }],
  ['explore-stage', ['CLM-003'], { stage: 'explore', html: h => h.replace('<p class="lede">', '<p class="lede hack">').replace('結果を一文で言い切る枠', '利用者は1200人'), expectStatus: { 'SRC-004': '対象外' } }],
  ['css-comment-smuggle', ['TOK-003'], { css: c => c + '.x { justify-content: "/*" } @media print { .body { color: #ff00ff; font-size: 5pt } } .y { justify-content: "*/" }' }],
  ['css-zero-padding', ['TOK-002'], { css: c => c + '.panel { padding: 0; }' }],
  ['css-order', ['TOK-001'], { css: c => c + '.step { order: 9; }' }],
  ['css-move-slot', ['PAT-002'], { css: c => c + '[data-block="hero"] { grid-row: 3; }' }],
  ['svg-free-path', ['SRC-013'], { html: h => h.replace('<circle class="m-accent" cx="120" cy="106" r="28"/>', '<circle class="m-accent" cx="120" cy="106" r="28"/><path class="m-accent" d="M10 10 L60 10 L60 20 L10 20 Z"/>') }],
  ['superscript-digits', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '利用者は¹²⁰⁰人') }],
  ['fraction', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '利用者の⅘が続けた') }],
  ['halfwidth-quote', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '｢やってみなはれ｣に共感') }],
  ['kanji-percent', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '二十パーセント伸ばした') }],
  ['square-percent', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '九十㌫が続けた') }],
  ['superlative', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '部員数で日本一になった') }],
  ['zero-width-placeholder', ['SRC-012', 'SRC-005'], { html: h => h.replace('氏名と所属を置く枠', 'TO\u200BDO 氏名') }],
  ['bidi-claim', ['SRC-012'], { html: h => withClaim(h, 'data-claim="C-01"', '参加者は\u202E21\u202C人'), claims: [{ ...okClaim, text: '参加者は\u202E21\u202C人' }] }],
  ['claim-duplicate-id', ['CLM-001'], { html: h => withClaim(h), claims: [{ ...okClaim, status: 'unconfirmed' }, okClaim] }],
  ['claim-reuse', ['CLM-005'], { html: h => withClaim(h).replace('<h3 class="subheading">使った技術と、作ったもの</h3>', '<h3 class="subheading" data-claim="C-01">参加者は12人</h3>'), claims: [okClaim] }],
  ['claim-digits-only', ['CLM-005'], { html: h => withClaim(h, 'data-claim="C-01"', '12'), claims: [{ ...okClaim, text: '12' }] }],
  ['quote-part-no-claim', ['CLM-001'], { html: h => h.replace('<h2 class="heading">結果を一文で言い切る枠</h2>', '<blockquote class="quote">やってみなはれ、と言われて挑んだ</blockquote>') }],
  ['title-digits', ['CLM-003'], { html: h => h.replace('<title>型の見本 split</title>', '<title>売上を300%伸ばした記録</title>') }],
  ['allowed-term', [], { html: h => h.replace('何を使い、何を作り、どこに効いたかを書きます。', '3Dの造形を使い、よく試したうえで、仲間と一緒に仕上げました。') }],
  ['h-italic', ['LAY-006'], { harness: d => add(d, 'components.css', '.body { font-style: italic; }') }],
  ['h-weight', ['TYP-005'], { harness: d => add(d, 'components.css', '.body { font-weight: 100; }') }],
  ['h-figure-over-text', ['LAY-003'], { harness: d => add(d, 'patterns/split.css', '.p-split > [data-block="motif"] { grid-column: 6 / span 4; grid-row: 1; }') }],
  ['h-print-only', ['PDF-004'], { harness: d => add(d, 'components.css', '@media (max-width: 1122.9px) { .heading::after { content: "（売上が伸びた）"; } }') }],
  ['h-package', [], { harness: d => fs.appendFileSync(path.join(d, '..', 'package.json'), '\n') }],
  ['kanji-on-idiom', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '部員は二十一人になった') }],
  ['kanji-unlisted-unit', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '冊子を三百部くばった') }],
  ['kanji-split-br', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '参加者は三<br>百人') }],
  ['kanji-old-form', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '売上が參倍になった') }],
  ['combining-mark', ['SRC-012'], { html: h => h.replace('結果を一文で言い切る枠', '売上が三\u034F倍になった') }],
  ['cyrillic-lookalike', ['SRC-012'], { html: h => h.replace('結果を一文で言い切る枠', '利用者は\u0417OO人') }],
  ['latin-lookalike', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '利用者はlOOO人') }],
  ['bracket-quote', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '【やってみなはれ】に共感') }],
  ['attr-span-ok', [], { html: h => h.replace('氏名と所属を置く枠', '経済学部 <span data-claim="A-01">3年</span>'), claims: [{ id: 'A-01', kind: 'attr', text: '3年', status: 'confirmed', confirmedBy: '本人', confirmedAt: '2026-12-20' }] }],
  ['own-on-span', ['CLM-005'], { html: h => h.replace('氏名と所属を置く枠', '成果 <span data-claim="C-01">参加者は12人</span>'), claims: [okClaim] }],
  ['attr-percent', ['CLM-005'], { html: h => h.replace('氏名と所属を置く枠', '成果 <span data-claim="A-01">満足90%</span>'), claims: [{ id: 'A-01', kind: 'attr', text: '満足90%', status: 'confirmed', confirmedBy: '本人', confirmedAt: '2026-12-20' }] }],
  ['deviation-partial', ['DEV-001', 'WRD-001'], { html: h => h.replace('結果を一文で言い切る枠', '様々な挑戦をした'), extra: { 'deviations.json': JSON.stringify({ deviations: [{ ruleId: 'WRD-001', where: '様々', reason: '見本で宣言の動きを確かめるため', approvedBy: '本人', approvedAt: '2026-12-20' }] }) } }],
  ['deviation-clm', ['DEV-001', 'CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '利用者は1200人'), extra: { 'deviations.json': JSON.stringify({ deviations: [{ ruleId: 'CLM-003', where: 'h2.heading「利用者は1200人」', reason: '数量をそのまま載せたいので通したい', approvedBy: '本人', approvedAt: '2026-12-20' }] }) } }],
  ['strong-ok', [], { html: h => h.replace('何を使い、何を作り、どこに効いたかを書きます。', '何を使い、<strong>何を作り</strong>、どこに効いたかを書きます。') }],
  ['todo-app-ok', [], { html: h => h.replace('何を使い、何を作り、どこに効いたかを書きます。', 'TODOアプリを作り、どこに効いたかを書きます。') }],
  ['h-bleed-over-text', ['LAY-003'], { harness: d => add(d, 'patterns/split.css', '.p-split > .bleed { z-index: 5; }') }],
  ['idiom-as-quantity', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '大会で一番になった') }],
  ['bai', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '利用が倍になった') }],
  ['old-kanji', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '売上が貳倍になった') }],
  ['sanka-ok', [], { html: h => h.replace('何を使い、何を作り、どこに効いたかを書きます。', '陸上部の仲間と参加し、参考にした点を書きます。') }],
  ['roman-numeral', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '大会で\u2160位になった') }],
  ['latin-roman', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '参加者はXV人') }],
  ['angle-quote', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '≪やってみなはれ≫に共感') }],
  ['term-with-unit', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', '利用者は4K人') }],
  ['attr-result', ['CLM-005'], { html: h => h.replace('氏名と所属を置く枠', '成果 <span data-claim="A-01">前年の3倍</span>'), claims: [{ id: 'A-01', kind: 'attr', text: '前年の3倍', status: 'confirmed', confirmedBy: '本人', confirmedAt: '2026-12-20' }] }],
  ['title-kanji', ['CLM-004'], { html: h => h.replace('<title>型の見本 split</title>', '<title>売上を三倍にした記録</title>') }],
  ['placeholder-symbols', ['SRC-005'], { html: h => h.replace('氏名と所属を置く枠', '□□大学 ××学部') }],
  ['placeholder-hair-space', ['SRC-012'], { html: h => h.replace('氏名と所属を置く枠', 'TO\u200ADO 氏名') }],
  ['css-zero-track', ['PAT-002'], { css: c => c + '.sheet { grid-template-rows: auto auto auto; }' }],
  ['list-non-li', ['SRC-002'], { html: h => h.replace('<ol class="steps steps-two">', '<ol class="steps steps-two"><div class="rule"></div>') }],
  ['blockquote-plain', ['SRC-004'], { html: h => h.replace('<h2 class="heading">結果を一文で言い切る枠</h2>', '<blockquote>やってみなはれ、と言われて挑んだ</blockquote>') }],
  ['svg-class-swap', ['SRC-013'], { html: h => h.replace('<circle class="m-accent" cx="120" cy="106" r="28"/>', '<circle class="m-ink" cx="120" cy="106" r="28"/>') }],
  ['span-wrap-ok', [], { html: h => h.replace('やり方をどう変えたかを書きます。うまくいかなかった工夫も残します。', 'やり方をどう変えたかを<strong>くわしく書きます。うまくいかなかった工夫も</strong>残します。') }],
  ['h-thin-cover', ['LAY-003'], { harness: d => add(d, 'components.css', '.pull::before { content: ""; display: block; height: 0; } .lede { position: relative; } .eyebrow { position: relative; z-index: 3; background: var(--c-deep); margin-bottom: calc(var(--sp-7) * -1); padding-bottom: var(--sp-7); }') }],
  ['second-hit-in-paragraph', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', 'トップページを直し、売上は三倍になった') }],
  ['award-word', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '県の大会で金賞をとった') }],
  ['lookalike-dash', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '大会でー位になった') }],
  ['attr-renpa', ['CLM-005'], { html: h => h.replace('氏名と所属を置く枠', '成果 <span data-claim="A-01">TOEIC 900</span>'), claims: [{ id: 'A-01', kind: 'attr', text: 'TOEIC 900', status: 'confirmed', confirmedBy: '本人', confirmedAt: '2026-12-20' }] }],
  ['attr-best', ['CLM-005'], { html: h => h.replace('氏名と所属を置く枠', '成果 <span data-claim="A-01">ベスト8</span>'), claims: [{ id: 'A-01', kind: 'attr', text: 'ベスト8', status: 'confirmed', confirmedBy: '本人', confirmedAt: '2026-12-20' }] }],
  ['placeholder-xx', ['SRC-005'], { html: h => h.replace('氏名と所属を置く枠', 'ＸＸ大学 氏名') }],
  ['placeholder-question', ['SRC-005'], { html: h => h.replace('氏名と所属を置く枠', '？？学部 氏名') }],
  ['term-after-kana-ok', [], { html: h => h.replace('何を使い、何を作り、どこに効いたかを書きます。', '部品を3Dプリンターで作り、動画は4Kで残したことを書きます。') }],
  ['bare-text-in-list', ['SRC-002'], { html: h => h.replace('<ol class="steps steps-two">', '<ol class="steps steps-two">ただし補欠') }],
  ['award-mvp', ['CLM-004'], { html: h => h.replace('結果を一文で言い切る枠', '大会でMVPと奨励賞をもらった') }],
  ['placeholder-dash', ['SRC-005'], { html: h => h.replace('氏名と所属を置く枠', '――大学 氏名') }],
  ['english-single-quote', ['CLM-003'], { html: h => h.replace('結果を一文で言い切る枠', "Jobs 'Stay hungry' speech に学んだ") }],
  ['apostrophe-ok', [], { html: h => h.replace('何を使い、何を作り、どこに効いたかを書きます。', "It's a small tool. 使い道を書きます。") }],
  ['title-roman-space', ['CLM-003'], { html: h => h.replace('<title>型の見本 split</title>', '<title>来場XV 人の記録</title>') }],
  ['figure-line-invisible', ['SRC-013'], { html: h => h.replace('<path class="m-line-on-deep" d="M152 152', '<path class="m-line" d="M152 152') }],
  ['dash-in-sentence-ok', [], { html: h => h.replace('何を使い、何を作り、どこに効いたかを書きます。', "続けたこと――部員と決めた、と書きます。O'Reilly の本と students' notes も使いました。") }],
  ['real-run', [], { example: false, expectReview: ['BRF-001', 'PDF-005'] }],
  ['short', ['CNT-001'], { example: false, html: h => h.replace(/<ol class="steps steps-two">[\s\S]*?<\/ol>/, '') }],
  ['long-line', ['TYP-003'], { html: h => h.replace('<ol class="steps steps-two">', '<p class="body">' + '一行が長くなりすぎる段落を、幅の広い枠にそのまま置いた場合です。'.repeat(3) + '</p><ol class="steps steps-two">') }],
  ['orphan', ['TYP-004'], { html: h => h.replace('何を使い、何を作り、どこに効いたかを書きます。', '何を使い、何を作ったかを書きま<br>す。') }],
  ['empty-h1', ['PDF-004'], { html: h => h.replace('玉が入るまで、やり方を変えた。', '') }],
  ['h-small-font', ['TYP-001', 'TYP-002'], { harness: d => add(d, 'components.css', '.body { font-size: 7pt; }') }],
  ['h-font', ['TYP-005', 'PDF-003'], { harness: d => add(d, 'components.css', '.eyebrow { font-family: "Times New Roman", serif; }') }],
  ['h-color', ['COL-002'], { harness: d => add(d, 'components.css', '.body { color: #123456; }') }],
  ['h-gradient', ['COL-002'], { harness: d => add(d, 'components.css', '.panel { background-image: linear-gradient(#ffffff, #eeeeee); }') }],
  ['h-opacity', ['LAY-006'], { harness: d => add(d, 'components.css', '.lede { opacity: 0; }') }],
  ['h-scale', ['LAY-006'], { harness: d => add(d, 'components.css', '.steps { scale: 0.85; }') }],
  ['h-hidden-overflow', ['LAY-006'], { harness: d => add(d, 'components.css', '.panel { overflow: hidden; }') }],
  ['h-overlap', ['LAY-003'], { harness: d => add(d, 'components.css', '.lede { margin-top: -14mm; }') }],
  ['h-off-grid', ['LAY-004'], { harness: d => add(d, 'components.css', '.panel { margin-left: 2mm; }') }],
  ['h-pseudo-text', ['CLM-003'], { harness: d => add(d, 'components.css', '.heading::after { content: " 300%"; }') }],
  ['h-sheet-size', ['PDF-002'], { harness: d => add(d, 'base.css', '.sheet { width: 250mm; }') }],
  ['h-page-size', ['PDF-002'], { harness: d => add(d, 'base.css', '@page { size: 210mm 297mm; }') }],
  ['h-file-size', ['PDF-005'], { harness: d => edit(d, 'brief.json', s => s.replace('"maxFileSizeKb": null', '"maxFileSizeKb": 1')) }],
  ['h-theme-size', ['TOK-005'], { harness: d => add(d, 'themes/sumi.css', ':root { --fs-2: 7pt; }') }],
  ['h-component-mismatch', ['TOK-004'], { harness: d => add(d, 'components.css', '.extra-part { margin: 0; }') }],
  ['h-empty', ['LAY-005', 'LAY-007'], { html: h => h.replace(/<ol class="steps steps-two">[\s\S]*?<\/ol>/, '').replace(/<section class="block panel" data-block="result">[\s\S]*?<\/section>/, '<section class="block" data-block="result"></section>').replace(/<section class="block panel" data-block="digital">[\s\S]*?<\/section>/, '<section class="block" data-block="digital"></section>').replace(/<footer[\s\S]*?<\/footer>/, '<footer class="block" data-block="meta"></footer>') }],
];
function add(d, f, s) { fs.appendFileSync(path.join(d, f), '\n' + s + '\n'); }
function edit(d, f, fn) { const p = path.join(d, f); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); }
const runCase = ([name, expect, o]) => new Promise(resolve => {
  const dir = path.join(WORK, name), src = path.join(dir, 'examples', 't'), h = path.join(dir, 'harness');
  fs.mkdirSync(src, { recursive: true }); fs.cpSync(HERE, h, { recursive: true }); for (const f of ['CLAUDE.md', 'package.json', 'package-lock.json']) if (fs.existsSync(path.join(ROOT, f))) fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  if (o.harness) o.harness(h);
  fs.writeFileSync(path.join(src, 'index.html'), o.html ? o.html(BASE) : BASE);
  fs.writeFileSync(path.join(src, 'page.css'), o.css ? o.css(CSS) : CSS);
  fs.writeFileSync(path.join(src, 'claims.json'), JSON.stringify({ claims: o.claims || [] }));
  for (const [f, c] of Object.entries(o.extra || {})) fs.writeFileSync(path.join(src, f), c);
  if (o.example === false) { const g = (...x) => execFileSync('git', x, { cwd: dir, stdio: 'ignore' }); g('init', '-q'); g('add', '-A'); g('-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', 'commit', '-q', '-m', 'selftest'); } // src の検査は、ハーネスがコミット済みでないと無効になる
  const a = [path.join(h, 'check.mjs'), src, '--out', path.join(dir, 'out'), '--quiet']; if (o.example !== false) a.push('--example'); if (o.stage) a.push('--stage', o.stage);
  spawn('node', a, { stdio: 'ignore' }).on('close', code => {
    let rep; try { rep = JSON.parse(fs.readFileSync(path.join(dir, 'out', 'report.json'), 'utf8')); } catch (e) { return resolve({ name, problems: ['報告が出なかった'], covered: [] }); }
    const st = new Map(rep.results.map(r => [r.id, r.status])), problems = [];
    const want = id => id === 'CLM-004' ? '要確認' : rules.find(r => r.id === id).severity === 'error' ? '不合格' : '警告'; // CLM-004 は合否を決めず、人に見せる
    for (const id of expect) if (st.get(id) !== want(id)) problems.push(`${id} が「${st.get(id)}」（「${want(id)}」のはず）`);
    for (const [id, v] of Object.entries(o.expectStatus || {})) if (st.get(id) !== v) problems.push(`${id} が「${st.get(id)}」（「${v}」のはず）`);
    for (const id of o.expectReview || []) if (st.get(id) !== '要確認') problems.push(`${id} が「${st.get(id)}」（「要確認」のはず）`);
    const wantFail = expect.some(id => want(id) === '不合格') || !!o.harness; if (wantFail && code !== 1) problems.push(`終了コードが ${code}（1 のはず）`); if (!expect.length && !o.harness && code !== 0) problems.push(`終了コードが ${code}（0 のはず）`);
    const other = rep.harnessErrors.filter(x => !(o.harness && x.includes('lock.json')));
    if (other.length) problems.push('ハーネスの不整合: ' + other.join(' / '));
    if (!expect.length && !(o.expectReview || []).length && !o.expectStatus) { const bad = rep.results.filter(r => ['不合格', '警告', '不明', '要確認'].includes(r.status) && r.method !== 'human'); if (bad.length) problems.push('合格するはずが: ' + bad.map(r => `${r.id} ${r.details[0] || ''}`).join(' / ')); }
    if (o.harness && !rep.harnessErrors.some(x => x.includes('lock.json'))) problems.push('ハーネスを変えたのに lock.json の不一致が出なかった');
    resolve({ name, problems, covered: expect });
  });
});
const results = [];
for (let i = 0; i < cases.length; i += 6) results.push(...await Promise.all(cases.slice(i, i + 6).map(runCase)));
const failed = results.filter(r => r.problems.length);
for (const r of failed) console.log(`× ${r.name}: ${r.problems.join(' ／ ')}`);
const covered = new Set(results.flatMap(r => r.covered));
const machine = rules.filter(r => r.method === 'lint' || r.method === 'automatic').map(r => r.id);
const uncovered = machine.filter(id => !covered.has(id) && id !== 'BRF-001');
{ // --example を src に使うと断られること
  const d = path.join(WORK, 'flag'), src = path.join(d, 'src'); fs.mkdirSync(src, { recursive: true }); fs.cpSync(HERE, path.join(d, 'harness'), { recursive: true }); fs.writeFileSync(path.join(src, 'index.html'), BASE);
  const code = await new Promise(r => spawn('node', [path.join(d, 'harness', 'check.mjs'), src, '--out', path.join(d, 'out'), '--quiet', '--example'], { stdio: 'ignore' }).on('close', r));
  const res = { name: 'example-flag-on-src', problems: code === 2 ? [] : [`終了コードが ${code}（2 のはず）`], covered: [] }; results.push(res); if (res.problems.length) { failed.push(res); console.log(`× ${res.name}: ${res.problems.join(' ／ ')}`); } }
console.log(`${cases.length + 1} ケース中、期待どおり ${cases.length + 1 - failed.length}、外れ ${failed.length}`);
console.log(`機械のルール ${machine.length} 件のうち、壊して検出を確かめたもの ${machine.length - uncovered.length} 件` + (uncovered.length ? `。確かめていないもの: ${uncovered.join(', ')}` : ''));
process.exit(failed.length ? 1 : 0);
