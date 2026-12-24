# form/ で作業するときの決まり

この紙面はデザインハーネスの中で作る。地図は `README.md`。

1. 書く前に `harness/rules.json`、`harness/patterns.json`、`harness/components.json`、`harness/tokens.css`、`context/principles.md` を読む。
2. 紙面は `src/index.html` と `src/page.css` に書く。型を1つ選び、まとまりを型の枠に置く。page.css に書けるのは配置と余白だけ。
3. 数字と「」の引用は、`src/claims.json` に登録して確認済みのものだけ書く。確認欄（status、confirmedBy、confirmedAt）は本人が埋める。作る担当は埋めない。本人の経験を推測で書かない。分からなければ本人に聞く。
4. 書いたら `npm run check` を回し、`out/VALIDATION.md` にある項目だけを直す。不合格が0になるまで続ける。収めるために文字を縮めたり隠したりしない。文章を削る。
5. `harness/` と `CLAUDE.md` は、検査を通すために変えない。変える必要があるなら、理由を DDR に書き、本人の了解を得てから `npm run lock`。
6. 警告を残すなら、`src/deviations.json` に場所と理由を書き、本人の了承を得る。了承欄を作る担当が埋めない。
7. `out/form.png` を自分の目で見る。そのうえで `npm run review:pack` の資料を、作った担当とは別の担当に渡す。1回目と2回目は別々に渡す。
8. 指摘は `feedback/log.md` に書く。同じ種類が2回出たら、ルールか検査に書き戻し、壊し方を `harness/selftest.mjs` に足して `npm run selftest` を通す。
9. 検査に通っても完成ではない。採否は本人が決め、`feedback/decisions.md` に残す。提出の前の検査は、本人が自分で回す。

## 終わったときの報告の形

- 検査の結果の行（`npm run check` の最後の2行）をそのまま貼る。言い換えない。
- 変えたファイル。`harness/` を変えたなら、DDR の番号。
- 宣言した逸脱と、台帳で未確認のまま残っているもの。
- 確かめていないこと（AI レビューをまだ回していない、本人がまだ見ていない、など）。
