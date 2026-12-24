# 検査を通った紙面（out/form.pdf）を、応募先が配った様式（template/presentation-form.pdf）に重ねて out/submit.pdf を作る。
# 様式は作り直さず、配られたファイルをそのまま上に重ねる。使い方: python3 harness/compose.py [紙面のPDF] [出力先]
import sys, os, json, logging; logging.disable(logging.CRITICAL)
from pypdf import PdfReader, PdfWriter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = [a for a in sys.argv[1:] if not a.startswith('--')]
src = args[0] if len(args) > 0 else os.path.join(ROOT, 'out', 'form.pdf')
dst = args[1] if len(args) > 1 else os.path.join(ROOT, 'out', 'submit.pdf')
tpl = os.path.join(ROOT, 'template', 'presentation-form.pdf')
for p in (src, tpl):
    if not os.path.exists(p): sys.exit(f'ない: {p}')
rep = os.path.join(os.path.dirname(src), 'report.json')
if os.path.exists(rep):
    r = json.load(open(rep, encoding='utf-8'))
    if r.get('summary', {}).get('不合格'): sys.exit('検査に不合格がある。直してから重ねる')
    if r.get('summary', {}).get('無効') and '--draft' not in sys.argv: sys.exit('検査が無効。ハーネスをコミットして検査し直す（下書きを見るだけなら --draft）')
    if r.get('pattern') not in ('form', 'pair'): sys.exit('様式に重ねられるのは、型 form と型 pair の紙面だけ')
page = PdfReader(src).pages[0]
t = PdfReader(tpl).pages[0]; t.transfer_rotation_to_content()
pw, ph, tw, th = float(page.mediabox.width), float(page.mediabox.height), float(t.mediabox.width), float(t.mediabox.height)
if abs(pw - tw) > 2 or abs(ph - th) > 2: sys.exit(f'大きさが合わない: 紙面 {pw:.0f}x{ph:.0f}、様式 {tw:.0f}x{th:.0f}')
# 様式には白い地が塗ってあるので、様式を下に敷き、紙面を上に重ねる。紙面は、様式の表題と設問文にかからないよう、空ける帯（上 53mm）より下で、枠の線の内側だけを切り抜いて載せる。
from pypdf.generic import DecodedStreamObject, NameObject
MM = 72 / 25.4; clip_h = ph - 53 * MM
w = PdfWriter(); w.add_page(page); cp = w.pages[0]
st = DecodedStreamObject(); st.set_data(b"q %.2f %.2f %.2f %.2f re W n\n" % (8.6 * MM, 8.2 * MM, pw - (8.6 + 9.2) * MM, clip_h - 8.2 * MM) + cp.get_contents().get_data() + b"\nQ")
cp[NameObject('/Contents')] = w._add_object(st)
out = PdfWriter(); out.add_page(t); base = out.pages[0]; base.merge_page(cp)
# 様式の ID 欄に、src/form-id.txt の応募者ID（英数字だけ）を書き入れる。なければ空のまま。
idf = os.path.join(ROOT, 'src', 'form-id.txt')
if os.path.exists(idf):
    import re
    from pypdf.generic import DictionaryObject
    fid = open(idf, encoding='utf-8').read().strip()
    if not re.fullmatch(r'[A-Za-z0-9-]{1,20}', fid): sys.exit('src/form-id.txt は英数字とハイフンだけ、20字まで')
    iw = PdfWriter(); ip = iw.add_blank_page(width=tw, height=th)
    font = DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})
    ip[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/FID'): iw._add_object(font)})})
    ist = DecodedStreamObject(); ist.set_data(b"BT /FID 16 Tf 0 g %.2f %.2f Td (%s) Tj ET" % (12.5 * MM, th - 22.4 * MM, fid.encode('ascii')))
    ip[NameObject('/Contents')] = iw._add_object(ist)
    base.merge_page(ip)
with open(dst, 'wb') as f: out.write(f)
print(f'様式に重ねた: {dst}')
