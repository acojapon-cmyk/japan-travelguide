# 日本 地域別観光ガイド / Japan Regional Travel Guide

外国人旅行者と、その地域に不慣れな人のための観光ガイドサイトです。
各スポットを **日本語・英語・スペイン語** で同じページに表示します。スマートフォンでの利用を想定しています。

- 公開ページ: https://acojapon-cmyk.github.io/japan-travelguide/
- 元データ: Word資料「地域別観光地ガイド資料_三言語_A4縦」（2026年12月4日版）から変換

---

## 情報を更新する方法（パソコンでもスマホでも可）

ファイルを保存すると、**1〜2分で自動的にサイトに反映**されます。特別なソフトは要りません。

### 1. 既存のスポットを直す

1. GitHub でこのリポジトリを開き、`content` → `spots` → 地域のフォルダ（例: `tokyo`）を開きます。
2. 直したいスポットのファイル（例: `tokyo-tower.md`）をクリックします。
3. 右上の **鉛筆アイコン（Edit this file）** を押します。
4. 文章を書き換えます。
5. 右上の緑の **Commit changes...** を押し、もう一度 **Commit changes** を押して保存します。

### 2. 新しいスポットを追加する

1. `docs/スポットのひな形.md` を開き、中身を全部コピーします。
2. 追加したい地域のフォルダ（例: `content/spots/kyoto`）を開き、右上の **Add file → Create new file** を押します。
3. ファイル名を **半角英小文字とハイフン** で付けます（例: `fushimi-inari.md`）。最後は必ず `.md` にします。
4. コピーした中身を貼り付け、名前や説明を書き換えて保存します。

### 3. スポットを削除する

ファイルを開き、右上の「…」メニュー → **Delete file** → **Commit changes** で削除できます。

---

## スポットファイルの書き方

```
---
name_ja: 東京タワー            ← 日本語の名前
name_en: Tokyo Tower           ← 英語の名前
name_es: Torre de Tokio        ← スペイン語の名前
region: tokyo                  ← 地域（下の表の「地域の記号」）
order: 5                       ← 一覧での並び順（小さいほど上）
kids: 子ども・若者              ← 対象の印。「子ども・若者」「若者」「子ども」「家族」「若者・家族」「子ども・家族」のどれか。無ければ空のまま
---

## 主な見どころ                ← 無くてもOK。行頭に「- 」で箇条書き
## Highlights
## Lugares destacados
（それぞれの本文）

## 歴史・背景
（日本語の本文）

## History & background
（英語の本文）

## Historia y contexto
（スペイン語の本文）

## 外国人向けの説明ポイント
## Points to explain to foreign visitors
## Puntos de explicación para visitantes extranjeros
（それぞれの本文）
```

守ってほしいこと:

- 一番上の `---` から `---` までの部分は、`項目名: 内容` の形を崩さないでください。
- `## ` で始まる見出しの文字は変えないでください（この見出しで言語を見分けています）。
- 本文の中では、空行で段落が分かれます。行の頭に `- ` を付けると箇条書きになります。`**太字**` も使えます。
- 新しい見出し（例: `## アクセス`）を追加すると、その内容もページの下の方に表示されます。

### 地域の記号

| 地域 | 記号 | 地域 | 記号 |
|---|---|---|---|
| 北海道 | `hokkaido` | 大阪 | `osaka` |
| 東北 | `tohoku` | 京都 | `kyoto` |
| 北関東 | `kita-kanto` | 奈良 | `nara` |
| 東京 | `tokyo` | 和歌山 | `wakayama` |
| 横浜 | `yokohama` | 中国地方 | `chugoku` |
| 箱根・伊豆 | `hakone-izu` | 四国 | `shikoku` |
| 北陸 | `hokuriku` | 東海 | `tokai` |
| 埼玉 | `saitama` | 千葉 | `chiba` |
| 新潟 | `niigata` | 山梨 | `yamanashi` |
| 長野 | `nagano` | 滋賀 | `shiga` |
| 兵庫 | `hyogo` | 徳島 | `tokushima` |
| 香川 | `kagawa` | 愛媛 | `ehime` |
| 高知 | `kochi` | 青森 | `aomori` |
| 岩手 | `iwate` | 宮城 | `miyagi` |
| 秋田 | `akita` | 山形 | `yamagata` |
| 福島 | `fukushima` | 茨城 | `ibaraki` |
| 栃木 | `tochigi` | 群馬 | `gunma` |
| 福岡 | `fukuoka` | | |
| 佐賀 | `saga` | 長崎 | `nagasaki` |
| 熊本 | `kumamoto` | 大分 | `oita` |
| 宮崎 | `miyazaki` | 鹿児島 | `kagoshima` |
| 沖縄 | `okinawa` | | |
| 鳥取 | `tottori` | 島根 | `shimane` |
| 岡山 | `okayama` | 広島 | `hiroshima` |
| 山口 | `yamaguchi` | | |

地域のテーマ・歴史・補足は `content/regions/` の中のファイルで直せます。書き方はスポットと同じです（歴史の見出しは「## 歴史・成り立ち」「## History & origins」「## Historia y orígenes」）。
地図で色を付ける都道府県は、`prefectures:` の行に「東京都, 神奈川県」のように書きます。

---

## 反映されないときは

保存後、リポジトリの **Actions** タブを開きます。

- 緑のチェック ✅ … 反映済みです。ブラウザを再読み込みしてください。
- 赤いバツ ❌ … ファイルの書き方に問題があります。赤い行をクリックし、「サイトを組み立てる」の中を見ると、**どのファイルのどこが問題か日本語で表示**されています。そこを直して保存し直してください。問題がある間は、前の正常なサイトがそのまま表示され続けます。

---

## フォルダの構成（参考）

| 場所 | 中身 |
|---|---|
| `content/spots/` | 観光スポット（地域ごとのフォルダに1スポット1ファイル） |
| `content/onsen/` | 全国の温泉地（1か所1ファイル。`prefectures:` で地図の県を指定） |
| `content/food/` | 名物料理（地域ごとのフォルダに1品1ファイル。地域の記号は `data/site.json` の foodAreas） |
| `content/regions/` | 地域の名前・テーマ・歴史・補足・地図で色を付ける都道府県 |
| `content/pages/` | 「この資料の使い方」ページの内容 |
| `docs/` | 新規追加用のひな形 |
| `data/` | サイト名、地方の分類と色、日本地図のデータ |
| `site/assets/` | デザイン（色・文字の大きさ）と検索の仕組み |
| `scripts/build.mjs` | サイトを組み立てるプログラム（通常は触らなくてOK） |

温泉と名物料理はトップページ下部の「テーマ別」から開けます。書き方はスポットと同じです（名物料理の見出しは「由来・背景」「外国人向けの説明・注意点」）。各フォルダの `_intro.md` は一覧ページの最初に出る説明文です。

地図出典: 地球地図日本（国土地理院）を加工して作成
