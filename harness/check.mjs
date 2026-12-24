// 検証の層: lint（構造と書き方を読む）→ automatic（描画して測る）。AIレビューと本人の確認は、この後に行う。
// 使い方: node harness/check.mjs <ソースのフォルダ> [--out <出力先>] [--quiet] [--example]
// 構造は、文字列の照合ではなく、描画したページの DOM で読む。使える要素・属性・CSS プロパティは許可リストで決める。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hashHarness } from './hash.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const args = process.argv.slice(2);
const flagVal = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
const srcDir = path.resolve(positional[0] || 'src');
const outDir = path.resolve(flagVal('--out') || path.join(ROOT, 'out'));
const quiet = args.includes('--quiet');
const isExample = args.includes('--example'); // 型の見本。要件の未確認と総字数だけを見ない
const stage = flagVal('--stage') || 'converge'; // explore: 骨組みを比べる段階。用紙・はみ出し・最小の文字など、壊れていないことだけを見る
const EXPLORE_ONLY = ['SRC-001', 'SRC-003', 'SRC-011', 'PDF-001', 'PDF-002', 'PDF-004', 'NET-001', 'LAY-001', 'LAY-002', 'LAY-003', 'TYP-001', 'CLM-003'];
if (isExample && !(fs.existsSync(srcDir) && (fs.realpathSync(srcDir) + path.sep).startsWith(path.join(fs.realpathSync(ROOT), 'examples') + path.sep))) { console.error('--example は examples/ の下の見本にだけ使える'); process.exit(2); }
if (!['explore', 'converge'].includes(stage)) { console.error('--stage は explore か converge'); process.exit(2); }
const read = p => fs.readFileSync(p, 'utf8');
const json = p => JSON.parse(read(p));
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

const ruleFile = json(path.join(HERE, 'rules.json'));
const rules = ruleFile.rules;
const brief = json(path.join(HERE, 'brief.json'));
const comps = json(path.join(HERE, 'components.json')).components;
const patterns = json(path.join(HERE, 'patterns.json')).patterns;
const tokensCss = stripComments(read(path.join(HERE, 'tokens.css')));
const componentsCss = stripComments(read(path.join(HERE, 'components.css')));

// ---------- 許可リスト ----------
const TAGS = { html: ['lang'], head: [], meta: ['charset'], title: [], link: ['rel', 'href'], body: [], main: [], header: [], footer: [], section: [], article: [], div: [], p: [], h1: [], h2: [], h3: [], ul: [], ol: [], li: [], span: [], strong: [], em: [], br: [], figure: [], figcaption: [], blockquote: [], img: ['src', 'alt'],
  svg: ['viewBox', 'xmlns'], g: ['transform'], path: ['d', 'transform'], circle: ['cx', 'cy', 'r', 'transform'], ellipse: ['cx', 'cy', 'rx', 'ry', 'transform'], rect: ['x', 'y', 'width', 'height', 'rx', 'ry', 'transform'], line: ['x1', 'y1', 'x2', 'y2', 'transform'], polyline: ['points', 'transform'], polygon: ['points', 'transform'] };
const GLOBAL_ATTRS = ['class', 'id', 'data-block', 'data-claim', 'role', 'aria-label', 'aria-hidden'];
const PAGE_CSS = { // page.css に書けるプロパティと、値に使える語
  place: { props: ['grid-column', 'grid-row', 'grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end', 'align-self', 'justify-self', 'align-items', 'justify-items', 'align-content', 'justify-content', 'text-align', 'grid-auto-flow'],
    value: /^(\d{1,2}|span|\/|start|end|center|stretch|baseline|space-between|left|right|row|column|dense|auto)$/ },
  space: { props: ['margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'gap', 'row-gap', 'column-gap'],
    value: /^(auto|var\(--sp-[1-7]\))$/ },
  tracks: { props: ['grid-template-columns', 'grid-template-rows', 'grid-auto-rows', 'grid-auto-columns'],
    value: /^(auto|min-content|max-content|\d{1,2}fr|repeat\(\d{1,2},|minmax\(0(px)?,|\d{1,2}fr\)|auto\)|\d{1,2}fr\)\)|auto\)\))$/ },
};

// ---------- 結果の入れ物 ----------
const results = new Map(rules.map(r => [r.id, { details: [], review: [] }]));
const implemented = new Set();
const hit = (id, msg) => { implemented.add(id); results.get(id).details.push(msg); };
const note = (id, msg) => { implemented.add(id); results.get(id).review.push(msg); }; // 機械では決められず、人が確かめること
const mark = (...ids) => ids.forEach(id => implemented.add(id));
const harnessErrors = [];

// ---------- トークン ----------
const parseTokens = css => { const m = new Map(); for (const d of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) m.set(d[1], d[2].trim()); return m; };
const baseTokens = parseTokens(tokensCss);
const htmlPath = path.join(srcDir, 'index.html');
if (!fs.existsSync(htmlPath)) { console.error('index.html がない: ' + htmlPath); process.exit(2); }
const html = read(htmlPath);
const themeName = (html.match(/harness\/themes\/([a-z0-9-]+)\.css/i) || [])[1] || null;
const themePath = themeName ? path.join(HERE, 'themes', themeName + '.css') : null;
const themeTokens = themePath && fs.existsSync(themePath) ? parseTokens(stripComments(read(themePath))) : new Map();
const tokens = new Map([...baseTokens, ...themeTokens]);
const tokNum = n => parseFloat(tokens.get('--' + n));
mark('TOK-005');
for (const f of fs.readdirSync(path.join(HERE, 'themes'))) {
  for (const name of parseTokens(stripComments(read(path.join(HERE, 'themes', f)))).keys()) {
    if (!baseTokens.has(name)) hit('TOK-005', `${f}: tokens.css にない名前 ${name}`);
    else if (!/^--(c-|font-|fw-)/.test(name)) hit('TOK-005', `${f}: テーマでは変えられない ${name}`);
  }
}

// ---------- page.css の検査（TOK-001〜003、TOK-005） ----------
mark('TOK-001', 'TOK-002', 'TOK-003');
const pageCssPath = path.join(srcDir, 'page.css');
const pageCssRaw = fs.existsSync(pageCssPath) ? read(pageCssPath) : '';
{
  const css = stripComments(pageCssRaw);
  if (/\\/.test(css)) hit('TOK-003', 'エスケープ（\\）がある');
  if (/@/.test(css)) hit('TOK-003', '@ 規則がある');
  if (/!\s*important/i.test(css)) hit('TOK-003', '!important がある');
  let rest = css; var pageRuleCount = 0;
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    rest = rest.replace(m[0], ''); pageRuleCount++;
    const sel = m[1].trim();
    if (/::|:before|:after|:root|:host|\*|(^|[\s,>+~])(html|body)\b/i.test(sel)) hit('TOK-003', `使えないセレクタ: ${sel}`);
    for (const d of m[2].split(';').map(s => s.trim()).filter(Boolean)) {
      const i = d.indexOf(':');
      const prop = i < 0 ? d : d.slice(0, i).trim().toLowerCase(), val = i < 0 ? '' : d.slice(i + 1).trim();
      if (prop.startsWith('--')) { hit('TOK-005', `page.css でトークンを定義している: ${prop}`); continue; }
      const group = Object.values(PAGE_CSS).find(g => g.props.includes(prop));
      if (!group) { hit('TOK-001', `${sel} { ${prop} }`); continue; }
      const bad = val.toLowerCase().split(/\s+/).filter(Boolean).filter(t => !group.value.test(t));
      if (!val || bad.length) hit('TOK-002', `${sel} { ${prop}: ${val} }`);
    }
  }
  if (rest.trim()) hit('TOK-003', `読めない書き方（入れ子など）: ${rest.trim().slice(0, 40)}`);
}

// ---------- 部品の定義の一致（TOK-004） ----------
mark('TOK-004');
{
  const inCss = new Set([...componentsCss.matchAll(/\.([a-z][a-z0-9-]*)/gi)].map(m => m[1])); inCss.add('sheet');
  const inJson = new Set(comps.map(c => c.class));
  for (const c of inJson) if (!inCss.has(c)) hit('TOK-004', `components.css にない: ${c}`);
  for (const c of inCss) if (!inJson.has(c)) hit('TOK-004', `components.json にない: ${c}`);
}

// ---------- 台帳 ----------
const claimsPath = path.join(srcDir, 'claims.json');
let claims = [];
try { if (fs.existsSync(claimsPath)) claims = json(claimsPath).claims || []; } catch (e) { harnessErrors.push('claims.json を読めない: ' + e.message); }
mark('CLM-001', 'CLM-005', 'SRC-012');
{ const seenIds = new Set(); for (const c of claims) { if (seenIds.has(c.id)) hit('CLM-001', `台帳に同じ番号が2件: ${c.id}`); seenIds.add(c.id);
    if (/[\p{Cf}\p{Mn}\p{Me}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(String(c.text || '').normalize('NFC'))) hit('SRC-012', `台帳 ${c.id} の文に、見えない文字か紛らわしい字がある`);
    const t = String(c.text || '').replace(/\s+/g, ''); if ([...t].length < (c.kind === 'attr' ? 2 : 5) || !/[^\p{N}\p{P}\p{S}]/u.test(t)) hit('CLM-005', `台帳 ${c.id} の文が短すぎる（文脈ごと登録する）`);
    if (c.kind === 'attr') { const a = t.normalize('NFKC').trim(), shapes = [/^\d{4}年(\d{1,2}月)?(\d{1,2}日)?$/, /^(.{0,10}(大学|大学院|高校|中学|学部|学科|修士|博士)\s?)?\d年(生|次)?$/, /^(Ver\.?|v|V)\s?\d+(\.\d+)*$/, /^[A-Za-z][\w .+-]*\s?\d+(\.\d+)*[a-z]?$/, /^第\d+(回|期|版)$/, /^(毎日|毎週|毎月|週に?|月に?)?\d+(回|度|分|時間|か月|日|週間|年間)$/];
      if ([...a].length > 20 || !shapes.some(r => r.test(a)) || /^(TOEIC|TOEFL|IELTS|GPA|IQ|No|NO|Top|TOP|Best|BEST|Rank|RANK)(?![A-Za-z])/.test(a)) hit('CLM-005', `台帳 ${c.id}: 種類 attr に登録できるのは、年月・学年・版や製品の番号・第n回・頻度と時間の形だけ。成績、順位、人数、金額、割合、引用は、文ごと own か fact で登録する`); } } }
const lockFiles0 = fs.existsSync(path.join(HERE, 'lock.json')) ? json(path.join(HERE, 'lock.json')).files : null;
const sha0 = p => fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16) : null;
const before = { html: sha0(htmlPath), css: sha0(pageCssPath), claims: sha0(claimsPath) };
const partsDir = path.join(HERE, 'parts');
const parts = fs.existsSync(partsDir) ? fs.readdirSync(partsDir).filter(f => f.endsWith('.html')).map(f => read(path.join(partsDir, f))) : [];

// ---------- 描画 ----------
fs.mkdirSync(outDir, { recursive: true });
const pdfPath = path.join(outDir, 'form.pdf'), pngPath = path.join(outDir, 'form.png');
const MM = 96 / 25.4, PT = 96 / 72;
const hexToRgb = h => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).join(','); };
const palette = [...tokens].filter(([k]) => k.startsWith('--c-')).map(([, v]) => hexToRgb(v));
const normFont = s => s.replace(/["'\s]/g, '').toLowerCase();
const fontStacks = ['--font-text', '--font-display', '--font-latin'].map(k => normFont(tokens.get(k)));
const fontNames = [...new Set(['--font-text', '--font-display', '--font-latin'].flatMap(k => tokens.get(k).split(',').map(s => s.replace(/["']/g, '').trim())))].filter(n => !/^(serif|sans-serif|monospace)$/.test(n));
const expectedSheets = [path.join(HERE, 'tokens.css'), ...(themeName ? [path.join(HERE, 'themes', themeName + '.css')] : []), path.join(HERE, 'base.css'), path.join(HERE, 'components.css')];

let m = null, requests = [], chromeVersion = null;
const autoIds = rules.filter(r => r.method === 'automatic').map(r => r.id);
const lintDomIds = ['SRC-013', 'SRC-001', 'SRC-002', 'SRC-003', 'SRC-004', 'SRC-005', 'SRC-006', 'SRC-007', 'SRC-008', 'SRC-009', 'SRC-010', 'SRC-011', 'PAT-001', 'PAT-002', 'CLM-001', 'CLM-002', 'CLM-005', 'WRD-001'];
try {
  const puppeteer = (await import('puppeteer-core')).default;
  const exe = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--font-render-hinting=none', '--allow-file-access-from-files'] /* page.css を、ブラウザが読んだ結果（CSSOM）で確かめるために要る */ });
  try {
    chromeVersion = await browser.version();
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    // 検査が読んだ中身と、ブラウザが描画に使う中身を同じにする。入力は最初に読んだものを渡し、ハーネスのファイルは渡すときに lock と照合する
    const served = new Map([[pathToFileURL(htmlPath).href, html]]); if (fs.existsSync(pageCssPath)) served.set(pathToFileURL(pageCssPath).href, pageCssRaw);
    page.on('request', req => { const u = req.url().split('#')[0].split('?')[0];
      if (!u.startsWith('file:')) { requests.push(u.slice(0, 80)); return req.abort(); }
      if (served.has(u)) return req.respond({ status: 200, contentType: u.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/html; charset=utf-8', body: served.get(u) });
      let fp; try { fp = fileURLToPath(u); } catch (e) { return req.abort(); }
      if (fp.startsWith(HERE + path.sep)) { if (!fs.existsSync(fp)) return req.abort(); const buf = fs.readFileSync(fp), rel = path.relative(ROOT, fp);
        if (lockFiles0 && lockFiles0[rel] !== crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)) harnessErrors.push(`描画に使われた ${rel} が lock.json と違う`);
        return req.respond({ status: 200, contentType: 'text/css; charset=utf-8', body: buf }); }
      req.continue(); });
    await page.setViewport({ width: Math.round(brief.page.widthMm * MM), height: Math.round(brief.page.heightMm * MM), deviceScaleFactor: 2 });
    await page.emulateMediaType('print');
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
    await page.setJavaScriptEnabled(true); // ここから先は検査用のスクリプトだけが動く。ページ自身のスクリプトは動かない
    m = await page.evaluate((cfg) => {
      const H = {}; const hit = (id, msg) => { (H[id] = H[id] || []).push(msg); };
      const out = { H, needsReview: [], chars: 0, density: 0, bottomGap: 1, h1: '', slotChars: {} };
      const label = el => { let s = el.tagName.toLowerCase(); const c = el.getAttribute && el.getAttribute('class'); if (c) s += '.' + c.trim().split(/\s+/).join('.'); const t = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 16); return t ? `${s}「${t}」` : s; };
      const flat = s => (s || '').replace(/\s+/g, '');
      const INVIS0 = /[\p{Cf}\p{Mn}\p{Me}\p{Script=Cyrillic}\p{Script=Greek}\u2000-\u200A\u202F\u205F]/u, INVIS = { test: v => INVIS0.test((v || '').normalize('NFC')) }; // 見えない字（結合文字、異体字の指定を含む）と、ラテン文字に似た別の文字
      const norm = s => (s || '').normalize('NFKC').replace(/[\p{Cf}\p{Mn}\p{Me}]/gu, ''); // 見た目が同じ字をそろえ、見えない字を除く
      const all = [...document.querySelectorAll('*')];
      const sheets = [...document.querySelectorAll('main.sheet')]; out.pattern = null;
      const sheet = sheets[0] || null;

      // --- 構造 ---
      const h1s = document.querySelectorAll('h1'); if (h1s.length !== 1) hit('SRC-001', `h1 が ${h1s.length} 個`);
      out.h1 = flat(h1s[0]?.textContent);
      for (const el of all) {
        const tag = el.tagName.toLowerCase();
        if (!(tag in cfg.tags)) { hit('SRC-002', `使えない要素: <${tag}>`); continue; }
        for (const a of el.attributes) if (!cfg.tags[tag].includes(a.name) && !cfg.globalAttrs.includes(a.name)) hit('SRC-002', `<${tag}> に使えない属性: ${a.name}`);
        for (const a of el.attributes) if (/^(https?:|\/\/|data:|javascript:|ftp:)/i.test(a.value.trim()) && a.name !== 'xmlns') hit('SRC-003', `<${tag} ${a.name}>: ${a.value.slice(0, 50)}`);
        for (const a of el.attributes) if (INVIS.test(a.value)) hit('SRC-012', `<${tag} ${a.name}> に見えない文字`);
      }
      if (document.documentElement.getAttribute('lang') !== 'ja') hit('SRC-008', 'lang="ja" がない');
      if (!flat(document.querySelector('head > title')?.textContent)) hit('SRC-008', 'title がない');
      for (const el of document.head.children) if (!['meta', 'title', 'link'].includes(el.tagName.toLowerCase())) hit('SRC-002', `head に置けない要素: <${el.tagName.toLowerCase()}>`);
      const bodyKids = [...document.body.children];
      if (sheets.length !== 1 || bodyKids.length !== 1 || bodyKids[0] !== sheet) hit('SRC-011', `body の中身: ${bodyKids.map(e => label(e)).join(', ') || 'なし'}`);
      for (const n of document.body.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) hit('SRC-011', `sheet の外に文字: ${n.nodeValue.trim().slice(0, 20)}`);
      for (const el of document.querySelectorAll('img')) { if (!flat(el.getAttribute('alt'))) hit('SRC-007', 'alt がない'); if (!/^(\.\.\/)*assets\//.test(el.getAttribute('src') || '') || !el.src.startsWith(cfg.assetsUrl)) hit('SRC-007', `置き場所が assets でない: ${el.getAttribute('src')}`); out.hasImg = true; }
      for (const l of document.querySelectorAll('ul, ol')) for (const k of l.children) if (k.tagName.toLowerCase() !== 'li') hit('SRC-002', `リストの直下に li でない要素: ${label(k)}`);
      for (const l of document.querySelectorAll('ul, ol, main, section, figure, svg')) for (const n of l.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) hit('SRC-002', `文字を、段落や見出しの要素に入れずに置いている: ${n.nodeValue.trim().slice(0, 12)}`);
      for (const q of document.querySelectorAll('blockquote')) if (!q.classList.contains('quote')) hit('SRC-004', 'blockquote は .quote の部品として使う');

      // --- 図は部品だけ ---
      { const normSvg = el => { const c = el.cloneNode(true); for (const n of [c, ...c.querySelectorAll('*')]) { n.removeAttribute('class'); n.removeAttribute('aria-label'); } return c.outerHTML.replace(/\s+/g, ' ').replace(/> </g, '><').trim(); };
        const tpl = document.createElement('template'); const known = cfg.parts.map(h => { tpl.innerHTML = h; const v = tpl.content.querySelector('svg'); return v ? normSvg(v) : ''; });
        const SLOT = { LINE1: ['m-line', 'm-line-on-deep', 'm-line-accent'], LINE2: ['m-line-soft', 'm-line-on-deep'], HOLE: ['m-paper', 'm-ink'] };
        const partEls = cfg.parts.map(h => { tpl.innerHTML = h; const v = tpl.content.querySelector('svg'); return v ? [v, ...v.querySelectorAll('*')].map(n => (n.getAttribute('class') || '').split(/\s+/).filter(Boolean)) : []; });
        for (const v of document.querySelectorAll('svg')) { const idx = known.indexOf(normSvg(v));
          if (idx < 0) hit('SRC-013', `部品（harness/parts）と違う図: ${label(v)}`);
          else { const want = partEls[idx]; [v, ...v.querySelectorAll('*')].forEach((n, i) => { const have = (n.getAttribute('class') || '').split(/\s+/).filter(Boolean), w = want[i] || [];
              const ok = have.length === w.length && w.every((t, k) => SLOT[t] ? SLOT[t].includes(have[k]) : t === have[k]); if (!ok) hit('SRC-013', `図の色の class が、部品の決めた候補と違う: ${have.join(' ') || 'なし'}`); }); }
          if (v.parentElement.closest('svg')) hit('SRC-013', '図の入れ子'); } }

      // --- 読み込む CSS ---
      const links = [...document.querySelectorAll('link')];
      const hrefs = links.map(l => l.href);
      const pattern = sheet ? cfg.patterns.filter(p => sheet.classList.contains(p.class)) : [];
      const want = [...cfg.expectedSheets, ...(pattern.length === 1 ? [cfg.harnessUrl + pattern[0].css] : [])];
      const got = hrefs.filter(h => h !== cfg.pageCssUrl);
      if (links.some(l => l.getAttribute('rel') !== 'stylesheet')) hit('SRC-010', 'rel が stylesheet でない link がある');
      if (got.join('|') !== want.join('|') || (hrefs.includes(cfg.pageCssUrl) && hrefs[hrefs.length - 1] !== cfg.pageCssUrl) || hrefs.filter(h => h === cfg.pageCssUrl).length > 1)
        hit('SRC-010', `読み込んでいる CSS: ${hrefs.map(h => h.split('/').slice(-2).join('/')).join(', ') || 'なし'}`);
      if (document.styleSheets.length !== links.length) hit('SRC-010', `スタイルシートが ${document.styleSheets.length} 個（link は ${links.length} 個）`);

      // --- page.css を、ブラウザが読んだ結果で確かめる ---
      { const ps = [...document.styleSheets].find(x => x.href === cfg.pageCssUrl);
        const groups = cfg.pageCss.map(g => ({ props: g.props, re: new RegExp(g.re) }));
        const SH = p => p.startsWith('margin-') ? 'margin' : p.startsWith('padding-') ? 'padding' : (p === 'row-gap' || p === 'column-gap') ? 'gap' : p.startsWith('grid-column-') ? 'grid-column' : p.startsWith('grid-row-') ? 'grid-row' : null;
        if (ps) { let rl = []; try { rl = [...ps.cssRules]; } catch (e) { hit('TOK-003', 'page.css を読めない'); }
          if (rl.length !== cfg.pageRuleCount) hit('TOK-003', `ブラウザが読んだ規則は ${rl.length} 件、書かれた規則は ${cfg.pageRuleCount} 件。読み方が食い違う書き方がある`);
          for (const rule of rl) {
            if (rule.constructor.name !== 'CSSStyleRule' || (rule.cssRules && rule.cssRules.length)) { hit('TOK-003', `「セレクタ { 宣言 }」でない規則: ${rule.cssText.slice(0, 40)}`); continue; }
            const sel = rule.selectorText, st = rule.style; let matched = []; try { matched = [...document.querySelectorAll(sel)]; } catch (e) {}
            if (/::|:before|:after|:root|:host|\*|(^|[\s,>+~])(html|body)\b/i.test(sel)) hit('TOK-003', `使えないセレクタ: ${sel}`);
            for (let i = 0; i < st.length; i++) { const prop = st[i];
              if (prop.startsWith('--')) { hit('TOK-005', `page.css でトークンを定義している: ${prop}`); continue; }
              if (st.getPropertyPriority(prop)) hit('TOK-003', `!important: ${sel} { ${prop} }`);
              const g = groups.find(x => x.props.includes(prop)); if (!g) { hit('TOK-001', `${sel} { ${prop} }`); continue; }
              const v = st.getPropertyValue(prop) || (SH(prop) ? st.getPropertyValue(SH(prop)) : '');
              if (!v || v.toLowerCase().split(/\s+/).filter(Boolean).some(t => !g.re.test(t))) hit('TOK-002', `${sel} { ${prop}: ${v} }`);
              if (/^grid-/.test(prop) && sheet && matched.includes(sheet)) hit('PAT-002', `型の行と列の割り方を page.css で変えている: ${sel} { ${prop} }`);
              if (/^grid-(row|column|area)/.test(prop) && sheet && matched.some(e => e.parentElement === sheet)) hit('PAT-002', `型が決めた枠の場所を page.css で動かしている: ${sel} { ${prop} }`);
            } } } }

      // --- 型と部品 ---
      if (pattern.length !== 1) hit('PAT-001', `型の class が ${pattern.length} 個`);
      const pat = pattern[0] || null; out.pattern = pat ? pat.name : null;
      const allowed = new Map(cfg.comps.map(c => [c.class, c])); const count = new Map();
      for (const el of all) for (const c of (el.getAttribute('class') || '').split(/\s+/).filter(Boolean)) count.set(c, (count.get(c) || 0) + 1);
      for (const [c, n] of count) {
        if (cfg.patterns.some(p => p.class === c)) { if (!sheet || n !== 1 || !sheet.classList.contains(c)) hit('PAT-001', `型の class ${c} を sheet 以外に付けている`); continue; }
        if (!allowed.has(c)) hit('SRC-004', `一覧にない class: ${c}`); else if (allowed.get(c).max && n > allowed.get(c).max) hit('SRC-004', `${c} が ${n} 回（上限 ${allowed.get(c).max}）`);
      }
      const seen = new Set();
      for (const el of document.querySelectorAll('.block, [data-block]')) {
        const name = el.getAttribute('data-block');
        if (!el.classList.contains('block')) hit('SRC-009', `data-block があるのに block でない: ${label(el)}`);
        if (!name) { hit('SRC-009', `名前がない: ${label(el)}`); continue; }
        if (seen.has(name)) hit('SRC-009', `同じ名前が2回: ${name}`); seen.add(name);
        if (el.parentElement !== sheet) hit('PAT-002', `sheet の直下にない: ${name}`);
        if (pat && !pat.slots.some(s => s.name === name)) hit('PAT-002', `型 ${pat.name} にない枠: ${name}`);
        out.slotChars[name] = [...flat(el.textContent)].length;
      }
      if (pat) for (const s of pat.slots) if (s.required && !seen.has(s.name)) hit('PAT-002', `必須の枠がない: ${s.name}`);
      if (sheet) {
        const kids = [...sheet.children], bleeds = [...document.querySelectorAll('.bleed')];
        for (const k of kids) if (!k.classList.contains('block') && !k.classList.contains('bleed')) hit('PAT-002', `sheet の直下に、まとまりでも色の面でもない要素: ${label(k)}`);
        bleeds.forEach((b, i) => { if (b.parentElement !== sheet || kids[i] !== b) hit('PAT-002', '色の面（.bleed）は sheet の先頭に置く'); if (flat(b.textContent) || b.children.length) hit('PAT-002', '色の面（.bleed）に中身がある'); });
        if (pat && bleeds.length > (pat.bleed || 0)) hit('PAT-002', `色の面が ${bleeds.length} 個（型 ${pat.name} は ${pat.bleed || 0} 個まで）`);
      }

      // --- 文言 ---
      const attrText = all.flatMap(el => ['alt', 'aria-label'].map(a => el.getAttribute(a) || '')).join(' ');
      const bodyText = norm(document.body.textContent + ' ' + attrText + ' ' + (document.title || ''));
      { let pt = flat(bodyText); for (const x of cfg.placeholderExceptions) pt = pt.replaceAll(flat(x), ''); for (const w of cfg.placeholders) if (pt.includes(flat(w))) hit('SRC-005', `仮の文言: ${w}`); const sym = pt.match(/[□■▢△▲▽×✕●○◯〇◇◆＿_＊*※？?]{2,}|[―─━]{2,}(?=大学|学部|学科|学院|高校|株式会社|会社|[部課年月日円人](?!\p{Script=Han}))/u) || pt.normalize('NFKC').match(/([XYZ])\1(?=[\p{Script=Han}\p{Script=Katakana}])/u); if (sym) hit('SRC-005', `仮の記号の並び: ${sym[0]}`); }
      const emo = bodyText.match(/\p{Emoji_Presentation}/gu); if (emo) hit('SRC-006', `絵文字: ${[...new Set(emo)].join(' ')}`);
      for (const w of cfg.vagueWords) if (norm(document.body.textContent).includes(w)) hit('WRD-001', w);

      // --- 主張の台帳 ---
      const byId = new Map(cfg.claims.map(c => [c.id, c]));
      const QUOTE = /[\p{N}\p{Pi}\p{Pf}\p{Ps}\p{Pe}"'<>≪≫″‶′‵ʹʺʻʼˮ˝〃┌┐└┘┏┓┗┛⌜⌝⌞⌟%‰]|(?<![A-Za-z])[IVXLlOo|○◯]{1,4}\s*(?=人|名|件|倍|割|円|年|回|位|社|個|台|点|歳)/u, PAREN = /[()（）]/g; // 括弧は種類で拾う。丸括弧だけ除く
      const D = '〇一二三四五六七八九十百千万億兆', OLD = '廿卅拾壱弐参參肆伍陸漆捌玖零萬貳壹佰仟兩两◯○', UNIT = '人名件倍割円位回年歳';
      const esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const TERMS = cfg.allowedTerms.length ? new RegExp(`(?<![A-Za-z0-9])(?:${cfg.allowedTerms.map(esc).join('|')})(?![A-Za-z\\p{N}${UNIT}社個台点曲枚本部超票校勝%])`, 'gu') : null, IDIOMS = cfg.numberIdioms.length ? new RegExp(`(?<![${D}])(?:${[...cfg.numberIdioms].sort((a, b) => b.length - a.length).map(esc).join('|')})(?![${D}])`, 'g') : null; // 熟語は、前後に数の字がないときだけ外す
      const strip = t => { let x = t.replace(PAREN, ''); if (TERMS) x = x.replace(TERMS, ''); return x; };
      const apos = t => (t || '').replace(/(?<=[A-Za-z])['’](?=[A-Za-z])|(?<=[A-Za-z]s)['’](?![A-Za-z'’])/g, ''); // 語の中の省略記号と、複数形の所有格だけ外す。空白を消す前に当てる
      const hasQuote = t => QUOTE.test(strip(norm(t))) || QUOTE.test(strip((t || '').normalize('NFC'))); // 正規化の前後の両方で見る（ローマ数字の字など）
      const mask = t => { const x = norm(t); return IDIOMS ? x.replace(IDIOMS, w => '\uE000'.repeat(w.length)) : x; }; // 熟語は当たりから外すだけで、見せる文からは消さない
      const KANJI = new RegExp(`[${D}]+|[${OLD}](?=[${D}${OLD}${UNIT}])|(?<=[${D}${OLD}])[${OLD}]|[ーｰ―‐ニハ](?=[位人倍番等着名件回週日年万百千])|倍|半[分数減]|過半|大半|数割|パーセント|ポイント|過去最|史上|最年少|最多|最速|最高|最大|最優秀|優勝|受賞|入賞|入選|首位|首席|上位|ナンバーワン|トップ|[金銀銅大特]賞|優秀賞|グランプリ|全勝|連勝|連覇|無敗|満点|代表|決勝|ベスト|メダル|表彰|激増|急増|MVP|佳作|奨励賞|皆勤|新人賞|[一-龥]{1,3}賞|[Pp]rize|[Bb]est|[Ww]inner|[Cc]hampion|冠|ふたり|ふたつ|みっつ|よっつ|ひとつ目|ダース|TOP|Top|first|second|third`, 'g'); // 数量や順位に読める言い回し。機械では決めず、前後の文と一緒に人へ見せる
      const kanjiHits = t => { const x = norm(t), m = mask(t), outp = []; let last = -1; for (const k of m.matchAll(KANJI)) { if (k.index < last) continue; const a = Math.max(0, k.index - 8), b = Math.min(x.length, k.index + k[0].length + 8); last = b - 8; outp.push(`…${x.slice(a, k.index)}【${k[0]}】${x.slice(k.index + k[0].length, b)}…`); } for (const k of x.matchAll(/[(（]([^)）]{2,})[)）]/g)) outp.push(`丸括弧の中: …${x.slice(Math.max(0, k.index - 8), k.index)}【（${k[1].slice(0, 30)}）】…`); return outp; };
      const usedClaims = new Set();
      for (const el of document.querySelectorAll('.quote, .stat-value')) if (!el.hasAttribute('data-claim')) hit('CLM-001', `この部品には台帳の番号が要る: ${label(el)}`);
      for (const el of document.querySelectorAll('[data-claim]')) {
        { const tg = el.tagName.toLowerCase(), kd = (byId.get(el.getAttribute('data-claim').trim()) || {}).kind;
          if (tg === 'span') { if (kd !== 'attr') hit('CLM-005', `span に付けられるのは、種類 attr（年月・学年・版の番号など）だけ: ${label(el)}`); }
          else if (!['p', 'li', 'h1', 'h2', 'h3', 'blockquote', 'figcaption'].includes(tg)) hit('CLM-005', `番号は、文をまるごと入れた要素（p、li、見出しなど）に付ける: ${label(el)}`); }
        const ids = el.getAttribute('data-claim').trim().split(/\s+/).filter(Boolean);
        if (ids.length !== 1) hit('CLM-005', `番号が ${ids.length} 個: ${label(el)}`);
        if (el.parentElement.closest('[data-claim]')) hit('CLM-005', `入れ子: ${label(el)}`);
        if ([...el.querySelectorAll('*')].some(c => c.tagName.toLowerCase() !== 'br')) hit('CLM-005', `中に要素がある: ${label(el)}`);
        for (const id of ids) {
          const c = byId.get(id);
          if (!c) { hit('CLM-001', `台帳にない: ${id}`); continue; }
          if (usedClaims.has(id)) hit('CLM-005', `同じ番号を2か所で使っている: ${id}`); usedClaims.add(id);
          if (flat(c.text) !== flat(el.textContent)) hit('CLM-005', `${id}: 紙面「${flat(el.textContent).slice(0, 24)}」と台帳「${flat(c.text).slice(0, 24)}」が違う`);
          const okStatus = (c.kind === 'own' || c.kind === 'attr') ? c.status === 'confirmed' : (c.kind === 'fact' || c.kind === 'quote') ? c.status === 'verified' : false;
          if (!okStatus) hit('CLM-002', `${id}（${c.kind}）が ${c.status}`);
          if (!c.confirmedBy || !/^\d{4}-\d{2}-\d{2}$/.test(c.confirmedAt || '')) hit('CLM-002', `${id}: 確認した人と日付がない`);
          if ((c.kind === 'own' || c.kind === 'attr') && c.confirmedBy !== '本人') hit('CLM-002', `${id}: 本人の経験は本人が確認する`);
          if (c.kind !== 'own' && c.kind !== 'attr' && (!c.source || !c.evidence)) hit('CLM-002', `${id}: 出典と原文の該当箇所がない`);
        }
      }
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const textEls = new Set(), blocks = new Set();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = flat(n.nodeValue); if (!t) continue;
        const el = n.parentElement; textEls.add(el);
        if (sheet && sheet.contains(el)) out.chars += [...t].length; else hit('SRC-011', `sheet の外に文字: ${t.slice(0, 20)}`);
        if (INVIS.test(n.nodeValue)) hit('SRC-012', `見えない文字か、紛らわしい字: ${label(el)}`);
        blocks.add(el.closest('p,li,h1,h2,h3,blockquote,figcaption') || el);
      }
      for (const blk of blocks) { // 文のまとまりごとに見る（span や br で切っても同じ）。台帳の番号が付いた部分は除く
        if (blk.hasAttribute('data-claim')) continue; // 番号は文の要素そのものに付く。外側の要素に付けても、中の文は見る
        const c = blk.cloneNode(true); for (const x of c.querySelectorAll('[data-claim]')) x.remove(); const t = flat(c.textContent);
        if (hasQuote(flat(apos(c.textContent)))) hit('CLM-003', `${label(blk)}`);
        for (const k of kanjiHits(t)) out.needsReview.push(`CLM-004 ${k}`);
      }

      for (const [where, v] of [['title', document.title], ...all.flatMap(el => ['alt', 'aria-label'].filter(a => el.hasAttribute(a)).map(a => [`${a} 属性`, el.getAttribute(a)]))]) { if (hasQuote(apos(v || ''))) hit('CLM-003', `${where} に数字か引用符: ${(v || '').slice(0, 20)}`); for (const k of kanjiHits(v || '')) out.needsReview.push(`CLM-004 ${where}: ${k}`); }
      out.claimCtx = {}; for (const el of document.querySelectorAll('span[data-claim]')) { const b = el.closest('p,li,h1,h2,h3,blockquote,figcaption'); if (b) out.claimCtx[el.getAttribute('data-claim').trim()] = flat(b.textContent).replace(flat(el.textContent), `<${flat(el.textContent)}>`).slice(0, 80); }
      out.domText = norm(flat(document.body.textContent));

      // --- 描画して測る ---
      if (!sheet) return out;
      const sr = sheet.getBoundingClientRect();
      out.sheet = { x: sr.left, y: sr.top, w: sr.width, h: sr.height };
      out.docW = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth); out.docH = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
      const mg = cfg.marginPx, safe = { l: sr.left + mg, t: sr.top + mg, r: sr.right - mg, b: sr.bottom - mg }, e = 0.6;
      if (typeof pat !== 'undefined' && pat && pat.reservedTopMm) safe.t = sr.top + pat.reservedTopMm * cfg.mm; // 様式のために空ける帯は、空きに数えない
      const parse = c => { const a = (c.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number); return { r: a[0], g: a[1], b: a[2], a: a.length > 3 ? a[3] : 1 }; };
      const lum = ({ r, g, b }) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
      const colors = new Map(); const occ = [], figRects = [], lineRects = [], covers = []; const baseFeature = getComputedStyle(sheet).fontFeatureSettings; // 土台（base.css）が決めた値。部分ごとに変えない
      const addColor = (c, where) => { if (!c) return; for (const mm of c.matchAll(/rgba?\([^)]*\)/g)) { const p = parse(mm[0]); if (p.a > 0) { const k = [p.r, p.g, p.b].map(Math.round).join(','); if (p.a < 1) hit('COL-002', `半透明の色: ${where}`); if (!colors.has(k)) colors.set(k, where); } } };
      const isSvg = el => el.namespaceURI === 'http://www.w3.org/2000/svg';
      const pseudoText = (el, pe) => { const c = getComputedStyle(el, pe).content; if (!c || c === 'none' || c === 'normal') return null; return c; };
      for (const el of all) {
        if (!document.body.contains(el) || el === document.body) continue;
        const s = getComputedStyle(el), r = el.getBoundingClientRect(), L = label(el), svg = isSvg(el), tag = el.tagName.toLowerCase();
        if (svg && tag !== 'svg') {
          if (s.fill !== 'none') addColor(s.fill, L); if (s.stroke !== 'none') addColor(s.stroke, L);
          if (r.width > 0 && (r.left < safe.l - e || r.top < safe.t - e || r.right > safe.r + e || r.bottom > safe.b + e)) hit('LAY-001', `図: ${L}`);
          if (r.width > 0 && s.fill !== 'none') { occ.push(r); figRects.push(r); }
          if (r.width > 0 && s.stroke !== 'none' && s.visibility !== 'hidden') { // 図の線が、置いた面の色と同じで消えていないか
            const own = el.ownerSVGElement, br = own.getBoundingClientRect(), under = document.elementsFromPoint(br.left + br.width / 2, br.top + br.height / 2).find(o => !own.contains(o) && parse(getComputedStyle(o).backgroundColor).a > 0);
            if (under) { const a = lum(parse(s.stroke)), b = lum(parse(getComputedStyle(under).backgroundColor)), c = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (c < 1.25) hit('SRC-013', `図の線が、置いた面の色とほぼ同じで見えない（${c.toFixed(2)}）`); } }
          continue;
        }
        // 隠さない・縮めない
        const bad = [];
        if (s.display === 'none') bad.push('display:none'); if (s.visibility !== 'visible') bad.push('visibility'); if (parseFloat(s.opacity) !== 1) bad.push('opacity');
        if (!svg) { if (s.transform !== 'none') bad.push('transform'); if (s.scale && s.scale !== 'none') bad.push('scale'); if (s.rotate && s.rotate !== 'none') bad.push('rotate'); if (s.translate && s.translate !== 'none') bad.push('translate'); }
        if (s.zoom && parseFloat(s.zoom) !== 1) bad.push('zoom'); if (s.filter !== 'none') bad.push('filter'); if (s.clipPath !== 'none') bad.push('clip-path');
        if (s.maskImage && s.maskImage !== 'none') bad.push('mask'); if (s.mixBlendMode !== 'normal') bad.push('blend'); if (s.textShadow !== 'none') bad.push('text-shadow'); if (s.boxShadow !== 'none') bad.push('box-shadow');
        if (!svg && tag !== 'img' && !el.classList.contains('motif') && (s.overflowX !== 'visible' || s.overflowY !== 'visible')) bad.push('overflow');
        if (s.fontStyle !== 'normal') bad.push('font-style'); if (s.textTransform !== 'none') bad.push('text-transform'); if (s.fontFeatureSettings !== baseFeature) bad.push('font-feature-settings'); if (parseFloat(s.wordSpacing) !== 0) bad.push('word-spacing'); if (s.direction !== 'ltr') bad.push('direction'); if (s.fontVariantEastAsian !== 'normal' || s.fontVariantNumeric !== 'normal' || s.fontVariantCaps !== 'normal') bad.push('font-variant'); if (s.position === 'fixed' || s.position === 'sticky') bad.push('position');
        if (parseFloat(s.textIndent) < 0) bad.push('text-indent'); if (parseFloat(s.letterSpacing) < 0) bad.push('letter-spacing'); if (s.fontStretch !== '100%' && s.fontStretch !== 'normal') bad.push('font-stretch');
        if (s.webkitTextStrokeWidth && parseFloat(s.webkitTextStrokeWidth) > 0) bad.push('text-stroke'); if (s.textOverflow !== 'clip') bad.push('text-overflow'); if (s.webkitLineClamp && s.webkitLineClamp !== 'none') bad.push('line-clamp');
        if (s.writingMode !== 'horizontal-tb') bad.push('writing-mode'); if (s.whiteSpace !== 'normal') bad.push('white-space');
        if (tag === 'li' && s.listStyleType !== 'none') hit('CLM-003', `リストの記号: ${L}`);
        if (bad.length) hit('LAY-006', `${L}: ${bad.join(', ')}`);
        // 色
        if (el !== sheet && !el.classList.contains('bleed') && r.width > 0 && (parse(s.backgroundColor).a > 0 || tag === 'img')) occ.push(r);
        if (el !== sheet && r.width > 0 && (parse(s.backgroundColor).a > 0 || tag === 'img')) covers.push({ el, r });
        addColor(s.backgroundColor, L);
        if (s.backgroundImage !== 'none') hit('COL-002', `背景に画像かグラデーション: ${L}`);
        for (const side of ['Top', 'Right', 'Bottom', 'Left']) if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none') addColor(s[`border${side}Color`], L);
        if (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) addColor(s.outlineColor, L + ' の outline');
        if (s.textDecorationLine !== 'none') addColor(s.textDecorationColor, L + ' の下線');
        if (parseFloat(s.columnRuleWidth) > 0 && s.columnRuleStyle !== 'none') addColor(s.columnRuleColor, L);
        if (textEls.has(el)) addColor(s.color, L);
        // 疑似要素
        for (const pe of ['::before', '::after']) {
          const c = pseudoText(el, pe); if (c === null) continue;
          const ps = getComputedStyle(el, pe), pf = parseFloat(ps.fontSize);
          if (flat(c.replace(/counters?\([^)]*\)/g, '').replace(/["']/g, ''))) hit('CLM-003', `疑似要素の文字: ${L}${pe} ${c.slice(0, 20)}`);
          addColor(ps.color, L + pe); addColor(ps.backgroundColor, L + pe);
          if (pf < cfg.minPx - 0.05) hit('TYP-001', `${L}${pe} ${(pf / cfg.pt).toFixed(1)}pt`);
          if (!cfg.scalePx.some(v => Math.abs(v - pf) < 0.06)) hit('TYP-002', `${L}${pe} ${(pf / cfg.pt).toFixed(2)}pt`);
          if (!cfg.fontStacks.includes(ps.fontFamily.replace(/["'\s]/g, '').toLowerCase())) hit('TYP-005', `${L}${pe}: ${ps.fontFamily.slice(0, 30)}`);
        }
        // 配置
        if (r.width === 0 && r.height === 0) continue;
        if (r.left < sr.left - e || r.top < sr.top - e || r.right > sr.right + e || r.bottom > sr.bottom + e) hit('LAY-001', `用紙の外: ${L}`);
        else if (el !== sheet && !el.classList.contains('bleed') && tag !== 'svg' && (r.left < safe.l - e || r.top < safe.t - e || r.right > safe.r + e || r.bottom > safe.b + e)) hit('LAY-001', L);
        if (el !== sheet && s.display !== 'inline' && el.clientWidth > 0 && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) hit('LAY-002', L);
      }
      if (sheet.scrollWidth > sheet.clientWidth + 1 || sheet.scrollHeight > sheet.clientHeight + 1) hit('LAY-002', '用紙から中身があふれている');
      out.colors = [...colors];

      // 文字ごと
      const leaves = []; let textArea = 0;
      for (const el of textEls) {
        if (!sheet.contains(el)) continue;
        const s = getComputedStyle(el), fs = parseFloat(s.fontSize), r = el.getBoundingClientRect(), L = label(el);
        if (r.width === 0 || r.height === 0) { hit('LAY-006', `大きさのない文字: ${L}`); continue; }
        const leaf = { el, r, lines: [] }; leaves.push(leaf);
        if (fs < cfg.minPx - 0.05) hit('TYP-001', `${L} ${(fs / cfg.pt).toFixed(1)}pt`);
        if (!cfg.scalePx.some(v => Math.abs(v - fs) < 0.06)) hit('TYP-002', `${L} ${(fs / cfg.pt).toFixed(2)}pt`);
        if (!cfg.fontStacks.includes(s.fontFamily.replace(/["'\s]/g, '').toLowerCase())) hit('TYP-005', `${L}: ${s.fontFamily.slice(0, 30)}`);
        if (!cfg.weights.includes(parseInt(s.fontWeight))) hit('TYP-005', `${L}: 太さ ${s.fontWeight}`);
        const lh = parseFloat(s.lineHeight); if (lh && lh / fs < 1.15) hit('LAY-006', `行送りが詰まりすぎ: ${L}`);
        const range = document.createRange(); range.selectNodeContents(el);
        const lines = new Map();
        for (const q of range.getClientRects()) {
          if (q.width < 0.5) continue;
          const cy = (q.top + q.bottom) / 2; if (q.left < safe.l - e || q.right > safe.r + e || cy - fs / 2 < safe.t - e || cy + fs / 2 > safe.b + e) hit('LAY-001', `${L} の文字`);
          const k = Math.round(q.top), cur = lines.get(k) || { l: q.left, r: q.right, t: q.top, b: q.bottom }; cur.l = Math.min(cur.l, q.left); cur.r = Math.max(cur.r, q.right); lines.set(k, cur); textArea += q.width * q.height; occ.push(q); lineRects.push({ q, L, el }); leaf.lines.push(q);
        }
        const ls = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(x => x[1]);
        if (ls.length > 1) {
          const maxChars = Math.max(...ls.map(l => (l.r - l.l) / fs));
          if (maxChars > cfg.maxCharsPerLine + 0.5) hit('TYP-003', `${L} 約${Math.round(maxChars)}字`);
          const last = ls[ls.length - 1]; if ((last.r - last.l) / fs <= 2.2 && s.display !== 'inline') hit('TYP-004', L);
        }
        // コントラスト: 文字の真下にある面を、重なりの順に合成する
        if (ls.length) {
          const pts = ls.flatMap(l => [0.2, 0.5, 0.8].map(f => [l.l + (l.r - l.l) * f, (l.t + l.b) / 2])); // 全部の行を見る
          for (const [x, y] of pts) { const top = document.elementFromPoint(x, y); if (top && top !== el && !el.contains(top) && !top.contains(el)) { hit('LAY-003', `文字の上に別のものがかぶさっている: ${L}`); break; } }
          let worst = Infinity, img = false;
          for (const [x, y] of pts) {
            const stack = document.elementsFromPoint(x, y).filter(o => o !== el && !el.contains(o));
            const layers = [];
            for (const o of stack) { const os = getComputedStyle(o); if (os.backgroundImage !== 'none' || o.tagName.toLowerCase() === 'img') img = true; const c = parse(isSvg(o) && o.tagName.toLowerCase() !== 'svg' ? (os.fill === 'none' ? 'rgba(0,0,0,0)' : os.fill) : os.backgroundColor); if (c.a > 0) { layers.push(c); if (c.a === 1) break; } }
            const own = parse(s.backgroundColor); let base = { r: 255, g: 255, b: 255, a: 1 };
            for (const c of layers.reverse()) base = over(c, base); if (own.a > 0) base = over(own, base);
            const fg = over(parse(s.color), base), a = lum(fg), b = lum(base);
            worst = Math.min(worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
          }
          const big = fs >= 24 || (fs >= 18.66 && parseInt(s.fontWeight) >= 600);
          if (img) out.needsReview.push(`COL-001 ${L}: 文字の下に画像があり測れない`);
          else if (worst < (big ? 3 : 4.5)) hit('COL-001', `${L} ${worst.toFixed(2)}`);
        }
      }
      out.density = textArea / ((safe.r - safe.l) * (safe.b - safe.t));
      const lowest = Math.max(...[...sheet.querySelectorAll('.block')].map(b => { const kids = [...b.querySelectorAll('*')].filter(k => k.getBoundingClientRect().height > 0 && !k.children.length); return kids.length ? Math.max(...kids.map(k => k.getBoundingClientRect().bottom)) : 0; }), 0);
      out.bottomGap = (safe.b - lowest) / (safe.b - safe.t);
      { // いちばん大きい空きの長方形（余白の内側を升目に切って探す）
        const GX = 66, GY = 44, cw = (safe.r - safe.l) / GX, ch = (safe.b - safe.t) / GY, full = Array.from({ length: GY }, () => new Uint8Array(GX));
        for (const q of occ) { const x0 = Math.max(0, Math.floor((q.left - safe.l) / cw)), x1 = Math.min(GX - 1, Math.floor((q.right - safe.l - 0.01) / cw)), y0 = Math.max(0, Math.floor((q.top - safe.t) / ch)), y1 = Math.min(GY - 1, Math.floor((q.bottom - safe.t - 0.01) / ch)); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) full[y][x] = 1; }
        const hgt = new Array(GX).fill(0); let best = { a: 0 };
        for (let y = 0; y < GY; y++) { for (let x = 0; x < GX; x++) hgt[x] = full[y][x] ? 0 : hgt[x] + 1; for (let x = 0; x < GX; x++) { let mh = hgt[x]; for (let x2 = x; x2 < GX && mh > 0; x2++) { mh = Math.min(mh, hgt[x2]); const a = mh * (x2 - x + 1); if (a > best.a) best = { a, x, y: y - mh + 1, w: x2 - x + 1, h: mh }; } } }
        out.emptyRect = { ratio: best.a / (GX * GY), xMm: (best.x * cw + cfg.marginPx) / cfg.mm, yMm: (best.y * ch + cfg.marginPx) / cfg.mm, wMm: best.w * cw / cfg.mm, hMm: best.h * ch / cfg.mm };
      }
      const hitRect = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) { // 行ごとの矩形で比べる（行をまたぐ span を誤って拾わない）
        const a = leaves[i], b = leaves[j]; if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (a.lines.some(x => b.lines.some(y => hitRect(x, y)))) hit('LAY-003', `${label(a.el)} × ${label(b.el)}`);
      }
      for (const { q, L } of lineRects) if (figRects.some(f => hitRect(q, f))) hit('LAY-003', `図と文字: ${L}`);
      for (const { q, L, el } of lineRects) for (const c of covers) { // 文字の行に重なる面や画像が、文字より上に描かれていないか
        if (c.el === el || c.el.contains(el) || !hitRect(q, c.r)) continue;
        if (el.contains(c.el)) { if (getComputedStyle(c.el).display.startsWith('inline') && getComputedStyle(c.el).position === 'static') continue; hit('LAY-003', `文字の上に、その中に置いた面や画像がかぶさっている: ${L}`); break; }
        const x = (Math.max(q.left, c.r.left) + Math.min(q.right, c.r.right)) / 2, y = (Math.max(q.top, c.r.top) + Math.min(q.bottom, c.r.bottom)) / 2, st = document.elementsFromPoint(x, y), ic = st.indexOf(c.el), it = st.findIndex(o => o === el || el.contains(o));
        if (ic >= 0 && (it < 0 || ic < it)) { hit('LAY-003', `文字の上に別のものがかぶさっている: ${L}`); break; }
      }
      const inner = safe.r - safe.l, colW = (inner - cfg.gutterPx * (cfg.cols - 1)) / cfg.cols, starts = [], ends = [];
      for (let i = 0; i < cfg.cols; i++) { const x = safe.l + i * (colW + cfg.gutterPx); starts.push(x); ends.push(x + colW); }
      const near = (v, arr) => arr.some(x => Math.abs(x - v) <= 1);
      for (const el of sheet.querySelectorAll('[data-block]')) { const r = el.getBoundingClientRect(); if (!near(r.left, starts) || !near(r.right, ends)) hit('LAY-004', `${el.getAttribute('data-block')}（左 ${((r.left - sr.left) / cfg.mm).toFixed(1)}mm、右 ${((r.right - sr.left) / cfg.mm).toFixed(1)}mm）`); }
      if (pat && pat.maxHeadlineLines) for (const h of document.querySelectorAll('h1')) { const n = new Set([...h.getClientRects()].map(q => Math.round(q.top))).size, r = document.createRange(); r.selectNodeContents(h); const lines = new Set([...r.getClientRects()].map(q => Math.round(q.top / 4))).size; if (Math.max(n, lines) > pat.maxHeadlineLines) hit('PAT-003', `見出しが ${Math.max(n, lines)} 行（この型は ${pat.maxHeadlineLines} 行まで。短くする）`); }
      if (pat) for (const s of pat.slots) if (out.slotChars[s.name] > s.maxChars && s.maxChars > 0) hit('PAT-003', `${s.name}: ${out.slotChars[s.name]}字（目安 ${s.maxChars}字）`);
      return out;
    }, { tags: TAGS, globalAttrs: GLOBAL_ATTRS, comps, patterns, claims, placeholders: brief.placeholders, vagueWords: brief.vagueWords,
      expectedSheets: expectedSheets.map(p => pathToFileURL(p).href), harnessUrl: pathToFileURL(HERE).href + '/', pageCssUrl: pathToFileURL(pageCssPath).href,
      marginPx: tokNum('page-margin') * MM, gutterPx: tokNum('grid-gutter') * MM, cols: tokNum('grid-cols'), mm: MM, pt: PT, minPx: brief.limits.minFontPt * PT,
      scalePx: [...tokens].filter(([k]) => /^--fs-\d+$/.test(k)).map(([, v]) => parseFloat(v) * PT), maxCharsPerLine: brief.limits.maxCharsPerLine, fontStacks, assetsUrl: pathToFileURL(path.join(ROOT, 'assets')).href + '/', placeholderExceptions: brief.placeholderExceptions || [], parts, pageRuleCount, allowedTerms: brief.allowedTerms || [], numberIdioms: brief.numberIdioms || [],
      weights: [...tokens].filter(([k]) => k.startsWith('--fw-')).map(([, v]) => parseInt(v)), pageCss: Object.values(PAGE_CSS).map(g => ({ props: g.props.flatMap(p => ({ margin: ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'], padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'], gap: ['row-gap', 'column-gap'], 'grid-column': ['grid-column-start', 'grid-column-end'], 'grid-row': ['grid-row-start', 'grid-row-end'] }[p] || [p])), re: g.value.source })) });
    await page.screenshot({ path: pngPath, clip: { x: 0, y: 0, width: brief.page.widthMm * MM, height: brief.page.heightMm * MM } });
    await page.pdf({ path: pdfPath, printBackground: true, preferCSSPageSize: true });
  } finally { await browser.close(); }
} catch (e) {
  harnessErrors.push('描画できなかった: ' + e.message.split('\n')[0]);
}

if (m) {
  mark(...lintDomIds, ...autoIds);
  const cap = a => [...new Set(a)].slice(0, 6);
  for (const [id, arr] of Object.entries(m.H)) for (const d of cap(arr)) hit(id, d);
  const sh = (cmd, a) => execFileSync(cmd, a, { encoding: 'utf8' });
  let info = '', fonts = '', text = '';
  try { info = sh('pdfinfo', [pdfPath]); fonts = sh('pdffonts', [pdfPath]); text = sh('pdftotext', [pdfPath, '-']); } catch (e) { harnessErrors.push('PDF を読めない: ' + e.message.split('\n')[0]); }
  try { sh('pdftoppm', ['-gray', '-r', '110', '-png', '-singlefile', pdfPath, path.join(outDir, 'form-gray')]); } catch (e) {}
  const n = Number((info.match(/Pages:\s+(\d+)/) || [])[1]); if (n !== brief.page.pages) hit('PDF-001', `${n} ページ`);
  const ps = info.match(/Page size:\s+([\d.]+) x ([\d.]+) pts/);
  if (!ps) hit('PDF-002', '用紙の寸法を読めない'); else { const w = ps[1] * 25.4 / 72, h = ps[2] * 25.4 / 72; if (Math.abs(w - brief.page.widthMm) > 0.5 || Math.abs(h - brief.page.heightMm) > 0.5) hit('PDF-002', `${w.toFixed(1)}×${h.toFixed(1)}mm`); }
  if (!m.sheet) hit('PDF-002', 'main.sheet がない');
  else if (Math.abs(m.sheet.x) > 0.6 || Math.abs(m.sheet.y) > 0.6 || Math.abs(m.sheet.w - brief.page.widthMm * MM) > 1 || Math.abs(m.sheet.h - brief.page.heightMm * MM) > 1) hit('PDF-002', `sheet の位置か寸法が用紙と違う（${(m.sheet.w / MM).toFixed(1)}×${(m.sheet.h / MM).toFixed(1)}mm）`);
  const rows = fonts.split('\n').slice(2).filter(l => l.trim());
  if (!rows.length) hit('PDF-003', '書体が1つも入っていない');
  const alias = s => s.toLowerCase().replace(/[^a-z0-9]/g, '').replace('hiraginomincho', 'hiramin').replace('hiraginokakugothic', 'hirakaku').replace('hiraginomarugothic', 'hiramaru').replace('hiraginosans', 'hiraginosans');
  const okFonts = fontNames.map(alias);
  for (const l of rows) { const t = l.trim().split(/\s+/); if (t[t.length - 5] !== 'yes') hit('PDF-003', `埋め込まれていない: ${t[0]}`); const name = alias(t[0].replace(/^[A-Z]{6}\+/, '')); if (!okFonts.some(f => name.startsWith(f) || f.startsWith(name.replace(/(w\d|regular|bold|medium|demibold|heavy|light|book)$/, '')))) hit('PDF-003', `トークンにない書体: ${t[0]}`); }
  const pdfText = text.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/\s+/g, '');
  if (!m.h1) hit('PDF-004', 'h1 がない'); else if (!pdfText.includes(m.h1.normalize('NFKC'))) hit('PDF-004', 'PDF から h1 の文を取り出せない');
  { const cnt = new Map(); for (const ch of m.domText || '') cnt.set(ch, (cnt.get(ch) || 0) + 1); const extra = []; for (const ch of pdfText) { const n = cnt.get(ch) || 0; if (n) cnt.set(ch, n - 1); else extra.push(ch); }
    const missing = [...cnt].filter(([, n]) => n > 0).map(([ch, n]) => ch.repeat(n)).join('');
    const extraBad = extra.filter(ch => !/[0-9]/.test(ch)).join(''); // 段の番号（CSS のカウンター）は PDF にだけ出る
    if (extraBad) hit('PDF-004', `PDF にだけある文字: ${extraBad.slice(0, 30)}`); if (missing) hit('PDF-004', `紙面にあって PDF にない文字: ${missing.slice(0, 30)}`);
    if (extra.length - extraBad.length > 24) hit('PDF-004', `PDF にだけある数字が ${extra.length - extraBad.length} 字`); }
  if (sha0(htmlPath) !== before.html || sha0(pageCssPath) !== before.css || sha0(claimsPath) !== before.claims) harnessErrors.push('検査の途中で入力のファイルが変わった。やり直す');
  const kb = fs.existsSync(pdfPath) ? fs.statSync(pdfPath).size / 1024 : 0;
  if (brief.limits.maxFileSizeKb == null) { if (!isExample) note('PDF-005', `上限が未確認（現在 ${kb.toFixed(0)}KB）`); } else if (kb > brief.limits.maxFileSizeKb) hit('PDF-005', `${kb.toFixed(0)}KB（上限 ${brief.limits.maxFileSizeKb}KB）`);
  for (const u of cap(requests)) hit('NET-001', u);
  const H = brief.page.heightMm * MM, W = brief.page.widthMm * MM;
  if (m.docH > H + 1.5) hit('LAY-002', `全体の高さが用紙を ${((m.docH - H) / MM).toFixed(1)}mm 超える`);
  if (m.docW > W + 1.5) hit('LAY-002', `全体の幅が用紙を ${((m.docW - W) / MM).toFixed(1)}mm 超える`);
  for (const [c, where] of (m.colors || [])) if (!palette.includes(c)) hit('COL-002', `rgb(${c}): ${where}`);
  const d = brief.limits.density;
  if (m.density < d.min || m.density > d.max) hit('LAY-005', `文字の面積 ${(m.density * 100).toFixed(0)}%（目安 ${d.min * 100}〜${d.max * 100}%）`);
  if (m.emptyRect && m.emptyRect.ratio > d.maxEmptyRect) hit('LAY-007', `左から ${m.emptyRect.xMm.toFixed(0)}mm・上から ${m.emptyRect.yMm.toFixed(0)}mm に、${m.emptyRect.wMm.toFixed(0)}×${m.emptyRect.hMm.toFixed(0)}mm の空き（余白の内側の ${(m.emptyRect.ratio * 100).toFixed(0)}%、目安 ${d.maxEmptyRect * 100}% まで）`);
  if (m.bottomGap > d.maxBottomGap) hit('LAY-005', `下に ${(m.bottomGap * 100).toFixed(0)}% の空き（目安 ${d.maxBottomGap * 100}% まで）`);
  const t = brief.limits.totalChars; if (!isExample && (m.chars < t.min || m.chars > t.max)) hit('CNT-001', `${m.chars}字（目安 ${t.min}〜${t.max}字）`);
  for (const x of new Set(m.needsReview)) note(x.slice(0, 7), x.slice(8)); // 上限なし。並ばない数量があってはならない
  if (m.hasImg) note('HUM-005', '画像がある。画像の中の数字と文字も、台帳と同じく本人が確かめる。権利も確かめる');
}
mark('BRF-001');
if (!isExample) { for (const u of brief.unknown) note('BRF-001', `未確認: ${u}`); if (brief.limits.maxFileSizeKb == null) note('BRF-001', '未確認: ファイルサイズの上限'); if (brief.mainClaim == null) note('BRF-001', '未確認: 主張（mainClaim）'); }
for (const c of claims) note('HUM-001', `${c.id}（${c.kind}、確認: ${c.confirmedBy || 'なし'} ${c.confirmedAt || ''}）${String(c.text)}${m && m.claimCtx && m.claimCtx[c.id] ? `　文中: ${m.claimCtx[c.id]}` : ''}`);

// ---------- 意図した逸脱の宣言（警告のルールだけ。不合格のルールは宣言しても通らない） ----------
mark('DEV-001');
const devPath = path.join(srcDir, 'deviations.json');
let deviations = [];
try { if (fs.existsSync(devPath)) deviations = json(devPath).deviations || []; } catch (e) { hit('DEV-001', 'deviations.json を読めない'); }
const accepted = new Map();
for (const d of deviations) {
  const rule = rules.find(r => r.id === d.ruleId);
  if (!rule) { hit('DEV-001', `ルールにない番号: ${d.ruleId}`); continue; }
  if (rule.severity !== 'warning' || !['lint', 'automatic'].includes(rule.method) || rule.id === 'BRF-001' || rule.id.startsWith('CLM')) { hit('DEV-001', `${d.ruleId} は宣言で通せない（通せるのは機械が見る警告のルールだけ。台帳のルールは台帳で通す）`); continue; }
  if (!d.where || [...d.where].length < 2 || !d.reason || [...d.reason].length < 10) { hit('DEV-001', `${d.ruleId}: 場所（where）と理由（10字以上）が要る`); continue; }
  if (d.approvedBy !== '本人' || !/^\d{4}-\d{2}-\d{2}$/.test(d.approvedAt || '')) { hit('DEV-001', `${d.ruleId}: 本人の了承と日付が要る`); continue; }
  const res = results.get(d.ruleId), before = res.details.length;
  res.details = res.details.filter(x => x !== d.where); // 指摘の文と完全に同じものだけ
  if (res.details.length === before) hit('DEV-001', `${d.ruleId}: where が、指摘の文（検査が出した1行）と一致しない: 「${d.where}」。古い宣言は消す`);
  else accepted.set(d.ruleId, [...(accepted.get(d.ruleId) || []), `${d.where}: ${d.reason}`]);
}

// ---------- ハーネスの変更の検出 ----------
const lockPath = path.join(HERE, 'lock.json');
const now = hashHarness(HERE);
if (!fs.existsSync(lockPath)) harnessErrors.push('lock.json がない。npm run lock -- --ddr DDR-番号 で作る');
else { const lock = json(lockPath).files; const changed = [...new Set([...Object.keys(now), ...Object.keys(lock)])].filter(k => now[k] !== lock[k]); if (changed.length) harnessErrors.push(`ハーネスが lock.json と違う（${changed.slice(0, 5).join(', ')}）。変えた理由を DDR に書き、本人の了解を得てから npm run lock -- --ddr DDR-番号`); }

// ---------- DDR の形（DDR-0006 以降は、採らなかった案と、覆す条件を書く） ----------
{ const dd = path.join(ROOT, 'context', 'decisions'); if (fs.existsSync(dd)) for (const f of fs.readdirSync(dd)) { const n = Number((f.match(/^DDR-(\d+)/) || [])[1]); if (n >= 7) { const t = read(path.join(dd, f)); for (const k of ['決定', '理由', '採らなかった案', '覆す条件']) if (!t.includes(k)) harnessErrors.push(`${f} に「${k}」がない`); } } }

// ---------- lock.json がコミット済みの版と同じか（本人が見ていない取り直しに気づくため） ----------
const notices = [];
try { const prefix = execFileSync('git', ['rev-parse', '--show-prefix'], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); const head = execFileSync('git', ['show', `HEAD:${prefix}lock.json`], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); if (fs.existsSync(lockPath) && head !== read(lockPath)) (isExample ? notices : harnessErrors).push('lock.json が、コミット済みの版と違う。ハーネスを変えて取り直した後、まだコミットされていない'); } catch (e) {}
if (!isExample) { try { const dirty = execFileSync('git', ['status', '--porcelain', '--', HERE, path.join(ROOT, 'CLAUDE.md'), path.join(ROOT, 'package.json')], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); if (dirty) harnessErrors.push('ハーネスに、コミットされていない変更がある。本人が見てコミットしてから検査する'); const flags = execFileSync('git', ['ls-files', '-v', '--', HERE, path.join(ROOT, 'CLAUDE.md'), path.join(ROOT, 'package.json')], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(l => /^[a-zS] /.test(l)); if (flags.length) harnessErrors.push('ハーネスのファイルに、git が変更を見ない印（assume-unchanged、skip-worktree）が付いている');
    if (!execFileSync('git', ['ls-files', '--', path.join(HERE, 'check.mjs')], { cwd: HERE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()) harnessErrors.push('ハーネスが git で管理されていない');
  } catch (e) { harnessErrors.push('git で確かめられないので、ハーネスがコミット済みの版と同じかが分からない'); }
  for (const v of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) if (process.env[v]) harnessErrors.push(`${v} が設定されている`); }
if (process.env.NODE_OPTIONS) notices.push('NODE_OPTIONS が設定されている');
if (process.env.CHROME_PATH) notices.push('CHROME_PATH で描画に使うブラウザを差し替えている');

// ---------- まとめ ----------
const missing = rules.filter(r => (r.method === 'lint' || r.method === 'automatic') && !implemented.has(r.id)).map(r => r.id);
for (const id of missing) harnessErrors.push(`実装のないルール: ${id}`);
for (const r of rules) {
  const res = results.get(r.id);
  if (r.method === 'ai-review' || r.method === 'human') res.status = res.review.length ? '要確認' : '未実施';
  else if (stage === 'explore' && !EXPLORE_ONLY.includes(r.id)) { res.status = '対象外'; res.details = []; }
  else if (!m && (lintDomIds.includes(r.id) || autoIds.includes(r.id))) res.status = '不明';
  else if (res.details.length) res.status = r.severity === 'error' ? '不合格' : '警告'; // 本物の指摘があれば、要確認より先
  else if (res.review.length) res.status = '要確認';
  else res.status = accepted.has(r.id) ? '了承済み' : '合格';
}
const count = s => rules.filter(r => results.get(r.id).status === s).length;
const sha = p => fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16) : null;
const report = { at: new Date().toISOString(), source: path.relative(ROOT, srcDir), theme: themeName, pattern: m ? m.pattern : null, example: isExample, stage, accepted: Object.fromEntries(accepted),
  inputs: { 'index.html': sha(htmlPath), 'page.css': sha(pageCssPath), 'claims.json': sha(claimsPath) },
  pdf: m ? pdfPath : null, png: m ? pngPath : null, measures: m ? { chars: m.chars, density: +m.density.toFixed(3), bottomGap: +m.bottomGap.toFixed(3), emptyRect: m.emptyRect ? +m.emptyRect.ratio.toFixed(3) : null, slotChars: m.slotChars } : null,
  chrome: chromeVersion, chromePathOverride: !!process.env.CHROME_PATH, notices,
  summary: { 無効: harnessErrors.length > 0, 合格: count('合格'), 了承済み: count('了承済み'), 対象外: count('対象外'), 不合格: count('不合格'), 警告: count('警告'), 要確認: count('要確認'), 未実施: count('未実施'), 不明: count('不明') },
  harnessErrors,
  results: rules.map(r => ({ id: r.id, title: r.title, category: r.category, method: r.method, severity: r.severity, status: results.get(r.id).status, desc: r.desc, details: results.get(r.id).details, review: results.get(r.id).review, fix: r.fix })) };
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
const open = report.results.filter(r => ['不合格', '警告', '要確認'].includes(r.status));
const lines = ['# 直すところ', '', `検査の時刻: ${report.at}`, '', 'ここにある項目だけを直す。harness/ と claims.json の確認欄は変えない。収めるために縮めたり隠したりせず、文章を削る。', ''];
for (const [id, arr] of accepted) for (const x of arr) lines.push(`- [了承済みの逸脱] ${id} ${x}`);
if (accepted.size) lines.push('');
if (harnessErrors.length) lines.push('**この結果は無効。ハーネスの不整合がある（下の最後の行）。先にそれを解く。**', '');
for (const r of open) { lines.push(`## [${r.status}] ${r.id} ${r.title}`, '', r.desc, '', ...r.details.map(x => `- ${x}`), ...r.review.map(x => `- （人が確かめる）${x}`), '', `直し方: ${r.fix}`, ''); }
if (!open.some(r => r.status !== '要確認') && !harnessErrors.length) lines.push('機械の検査で直すところはない。次は AI レビュー（npm run review:pack）と本人の確認。', '');
for (const x of harnessErrors) lines.push(`- ハーネスの不整合: ${x}`);
fs.writeFileSync(path.join(outDir, 'VALIDATION.md'), lines.join('\n'));
if (!isExample) { const dir = path.join(outDir, 'runs', report.at.replace(/[:.]/g, '-')); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2)); }
if (!quiet) {
  for (const r of open) { console.log(`[${r.status}] ${r.id} ${r.title}: ${r.desc}`); for (const x of r.details) console.log(`    - ${x}`); for (const x of r.review) console.log(`    - （人が確かめる）${x}`); console.log(`    直し方: ${r.fix}`); }
  const machine = rules.filter(r => r.method === 'lint' || r.method === 'automatic').length;
  console.log(`\n機械の検査 ${machine} 件${stage === 'explore' ? '（探索の段階。' + report.summary.対象外 + ' 件は対象外）' : ''}: 合格 ${report.summary.合格}、${report.summary.了承済み ? '了承済み ' + report.summary.了承済み + '、' : ''}不合格 ${report.summary.不合格}、警告 ${report.summary.警告}、要確認 ${open.filter(r => r.status === '要確認' && r.method !== 'human' && r.method !== 'ai-review').length}${report.summary.不明 ? '、不明 ' + report.summary.不明 : ''}`);
  console.log(`AIレビューと本人の確認 ${rules.length - machine} 件は、この後に行う（npm run review:pack）`);
  for (const x of harnessErrors) console.log('ハーネスの不整合（この結果は無効）: ' + x);
  for (const x of notices) console.log('注意: ' + x);
  for (const [id, arr] of accepted) for (const x of arr) console.log(`了承済みの逸脱: ${id} ${x}`);
  if (m) console.log(`出力: ${pdfPath}`);
}
process.exit(report.summary.不合格 > 0 || report.summary.不明 > 0 || harnessErrors.length ? 1 : 0);
