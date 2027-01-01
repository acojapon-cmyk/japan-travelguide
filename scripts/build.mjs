// サイトを組み立てるスクリプト（GitHub が自動で実行します。通常は触る必要はありません）
// content/ の Markdown ファイルを読み込み、_site/ に HTML を書き出します。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, '_site');
const LANGS = ['ja', 'en', 'es'];
const LANG_LABEL = { ja: '日本語', en: 'English', es: 'Español' };

const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/site.json'), 'utf8'));
const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/japan-map.json'), 'utf8'));
const errors = [];
// CSS・JS を変えたときにブラウザの古いキャッシュを使わないよう、内容から作った番号を付ける
const assetVer = f => { const b = fs.readFileSync(path.join(ROOT, 'site/assets', f)); let h = 0; for (const x of b) h = (h * 31 + x) >>> 0; return h.toString(36); };

// ---------- 読み込み ----------
function readMd(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) {
    errors.push(`${rel(file)}: 先頭の「---」で囲まれた部分が見つかりません。`);
    return { meta: {}, sections: [] };
  }
  const meta = {};
  for (const line of m[1].split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const i = line.search(/[:：]/);
    if (i < 0) { errors.push(`${rel(file)}: 「${line}」に「:」がありません。`); continue; }
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const sections = [];
  let cur = null;
  for (const line of m[2].split('\n')) {
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) { cur = { heading: h[1], body: '' }; sections.push(cur); continue; }
    if (cur) cur.body += line + '\n';
  }
  sections.forEach(s => (s.body = s.body.trim()));
  return { meta, sections };
}
const rel = f => path.relative(ROOT, f);

// 見出しの言葉から「どの項目の、どの言語か」を判断する
const TOPICS = [
  { key: 'origins', ja: '歴史・成り立ち', en: 'History & origins', es: 'Historia y orígenes',
    match: { ja: /^歴史・成り立ち/, en: /^history (&|and) origins/i, es: /^historia y or[ií]genes/i } },
  { key: 'hist', ja: '歴史・背景', en: 'History & background', es: 'Historia y contexto',
    match: { ja: /^歴史/, en: /^history/i, es: /^historia/i } },
  { key: 'pts', ja: '外国人向けの説明ポイント', en: 'Points to explain to foreign visitors', es: 'Puntos de explicación para visitantes extranjeros',
    match: { ja: /説明ポイント/, en: /^points/i, es: /^puntos/i } },
  { key: 'theme', ja: 'テーマ', en: 'Theme', es: 'Tema',
    match: { ja: /^テーマ/, en: /^theme/i, es: /^tema/i } },
  { key: 'notes', ja: '補足', en: 'Notes', es: 'Notas',
    match: { ja: /^補足/, en: /^notes?$/i, es: /^notas?$/i } },
  { key: 'sights', ja: '主な見どころ', en: 'Highlights', es: 'Lugares destacados',
    match: { ja: /見どころ/, en: /^highlights/i, es: /^lugares destacados/i } },
  { key: 'origin', ja: '由来・背景', en: 'Origin & background', es: 'Origen y contexto',
    match: { ja: /^由来/, en: /^origin/i, es: /^origen/i } },
  { key: 'cautions', ja: '外国人向けの説明・注意点', en: 'Explanation & cautions for foreign guests', es: 'Explicación y precauciones para invitados extranjeros',
    match: { ja: /注意点/, en: /^explanation/i, es: /^explicaci/i } },
];
const T = Object.fromEntries(TOPICS.map(t => [t.key, t]));
function classify(sections) {
  const out = {}; const extra = [];
  for (const s of sections) {
    let hit = null;
    for (const t of TOPICS) for (const l of LANGS) if (!hit && t.match[l].test(s.heading)) hit = [t.key, l];
    if (hit) { (out[hit[0]] ||= {})[hit[1]] = s.body; }
    else extra.push(s);
  }
  return { topics: out, extra };
}

// ---------- かんたん Markdown ----------
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function inline(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function md(text) {
  if (!text) return '';
  const blocks = text.split(/\n\s*\n/);
  return blocks.map(b => {
    const lines = b.split('\n').filter(l => l.trim());
    if (lines.length && lines.every(l => /^\s*[-・*]\s+/.test(l)))
      return '<ul>' + lines.map(l => `<li>${inline(l.replace(/^\s*[-・*]\s+/, '')).replace(/^([^：:<]{1,60}?)(：|: )/, '<strong>$1</strong>$2')}</li>`).join('') + '</ul>';
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('\n');
}
const plain = s => String(s ?? '').replace(/\*\*|\[|\]\([^)]*\)/g, '');

// ---------- 地域 ----------
const prefByName = {};
for (const [id, p] of Object.entries(map.prefs)) {
  prefByName[p.ja] = id;
  prefByName[p.ja.replace(/[都府県]$/, '')] = id;
}
const regions = [];
for (const f of fs.readdirSync(path.join(ROOT, 'content/regions')).filter(f => f.endsWith('.md')).sort()) {
  const file = path.join(ROOT, 'content/regions', f);
  const { meta, sections } = readMd(file);
  const key = f.replace(/\.md$/, '');
  const prefs = (meta.prefectures || '').split(/[,、，]/).map(s => s.trim()).filter(Boolean).map(n => {
    if (!prefByName[n]) errors.push(`${rel(file)}: 都道府県名「${n}」が見つかりません。`);
    return prefByName[n];
  }).filter(Boolean);
  if (!site.areas.find(a => a.key === meta.area)) errors.push(`${rel(file)}: area「${meta.area}」は data/site.json にありません。`);
  regions.push({ key, file, meta, prefs, order: Number(meta.order) || 999, parent: meta.parent || null,
    name: { ja: meta.name_ja, en: meta.name_en, es: meta.name_es }, ...classify(sections), spots: [] });
}
regions.sort((a, b) => a.order - b.order);
const regionByKey = Object.fromEntries(regions.map(r => [r.key, r]));

// ---------- スポット ----------
const spotsDir = path.join(ROOT, 'content/spots');
for (const dir of fs.readdirSync(spotsDir)) {
  const d = path.join(spotsDir, dir);
  if (!fs.statSync(d).isDirectory()) continue;
  for (const f of fs.readdirSync(d).filter(f => f.endsWith('.md'))) {
    const file = path.join(d, f);
    const { meta, sections } = readMd(file);
    const slug = f.replace(/\.md$/, '');
    if (!/^[a-z0-9-]+$/.test(slug)) errors.push(`${rel(file)}: ファイル名は半角英小文字・数字・ハイフン(-)だけにしてください。`);
    const rkey = meta.region || dir;
    const region = regionByKey[rkey];
    if (!region) { errors.push(`${rel(file)}: region「${rkey}」という地域がありません。`); continue; }
    if (!meta.name_ja) errors.push(`${rel(file)}: name_ja（日本語の名前）が空です。`);
    for (const u of String(meta['公式サイト'] || '').split(/[,、，]\s*/).map(x => x.trim()).filter(Boolean))
      if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${rel(file)}: 公式サイトのURL「${u}」は http:// か https:// で始めてください。`);
    // おすすめ印: 「おすすめ: はい」（recommended: yes も可）。名前の最後に「*」「＊」を付けても同じ扱い（* は名前から外す）
    const star = /[*＊]\s*$/.test(meta.name_ja || '');
    const nameJa = (meta.name_ja || '').replace(/\s*[*＊]+\s*$/, '');
    const rec = star || /^(はい|yes|true|○|◯)$/i.test((meta['おすすめ'] || meta.recommended || '').trim());
    region.spots.push({ slug, file, meta, region, order: Number(meta.order) || 999, kids: (meta.kids || '').trim(), rec,
      name: { ja: nameJa, en: meta.name_en, es: meta.name_es }, ...classify(sections) });
  }
}
// 観光スポットは「yomi:」（読み仮名）の五十音順に並べる。yomi が無いときは日本語名で並べる
const jaCollator = new Intl.Collator('ja');
const yomiKey = s => (s.meta.yomi || s.name.ja || '').replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[・\s「」“”"'：:、（）()]/g, '');
// 地域の front matter に「寺社を先に: はい」と書くと、寺院・神社などを一覧の上にまとめる（それぞれのグループの中は五十音順）。
// 判定: 名前の最後が 寺・院・神社・堂・御所・城・神宮（後ろの（ ）や * は無視。「八坂神社・祇園祭」のように・の前でも可）。
// 判定から漏れる／外したいスポットは、スポットの front matter に「寺社: はい」または「寺社: いいえ」と書けば優先される
const SHRINE_TEMPLE_END = /(寺|院|神社|堂|御所|城|神宮)$/;
const isShrineTemple = s => {
  const v = String(s.meta['寺社'] || '').trim();
  if (/^(はい|yes|true|○|◯)$/i.test(v)) return true;
  if (/^(いいえ|no|false|×)$/i.test(v)) return false;
  const base = (s.baseJa || s.name.ja).replace(/\s*[（(][^（）()]*[）)]\s*$/, '').trim();
  return SHRINE_TEMPLE_END.test(base) || SHRINE_TEMPLE_END.test(base.split('・')[0].trim());
};
// エリア（市町村）別: 地域の front matter に「エリア: 横浜 / Yokohama, 川崎 / Kawasaki, 鎌倉 / Kamakura」のように
// 「日本語 / 英語 / スペイン語」（スペイン語を省くと英語と同じ）をカンマ区切りで書き、各スポットに「エリア: 鎌倉」と書く。
// 一覧は書いた順のエリアごとにまとめ（エリアの中は五十音順）、名前の後ろに（鎌倉）(Kamakura) のように地名を付ける。
// 名前の最後の（ ）にすでに地名が入っていれば付けない。エリアを書いていないスポットは最後に「その他」として並ぶ
for (const r of regions) {
  r.spotAreas = String(r.meta['エリア'] || '').split(/[,、，]/).map(x => x.trim()).filter(Boolean).map(x => {
    const [ja, en, es] = x.split(/[/／]/).map(y => y.trim());
    return { ja, en: en || ja, es: es || en || ja };
  });
  for (const s of r.spots) {
    if (!r.spotAreas.length) { s.areaIdx = 0; continue; }
    const a = String(s.meta['エリア'] || '').trim();
    const i = a ? r.spotAreas.findIndex(x => x.ja === a) : -1;
    if (a && i < 0) errors.push(`${rel(s.file)}: エリア「${a}」は地域ファイル content/regions/${r.key}.md の「エリア:」にありません（${r.spotAreas.map(x => x.ja).join('、')}）。`);
    s.areaIdx = i < 0 ? r.spotAreas.length : i;
    s.area = r.spotAreas[i] || null;
    s.baseJa = s.name.ja;
    if (!s.area || /^(いいえ|no|false|×)$/i.test(String(r.meta['エリアを名前に付ける'] || '').trim())) continue;
    for (const [k, open, close] of [['ja', '（', '）'], ['en', ' (', ')'], ['es', ' (', ')']]) {
      const n = s.name[k] || '';
      if (!n) continue;
      const tail = n.match(/[（(]([^（）()]*)[）)]\s*$/);
      if (!(tail && tail[1].includes(s.area[k]))) s.name[k] = n + open + s.area[k] + close;
    }
  }
}
for (const r of regions) {
  // 「寺社を先に: はい」は地域全体。エリアがある地域では「寺社を先に: 鎌倉, 川崎」のようにエリア名を書くと、そのエリアだけ
  // 寺院・神社を「〇〇の寺院・神社」の小見出しでまとめ、残りを「〇〇のその他の見どころ」にする
  const tfv = String(r.meta['寺社を先に'] || r.meta.temples_first || '').trim();
  const tfAll = /^(はい|yes|true|○|◯)$/i.test(tfv);
  const tfAreas = tfAll ? [] : tfv.split(/[,、，]/).map(x => x.trim()).filter(Boolean);
  for (const x of tfAreas) if (!r.spotAreas.some(a => a.ja === x)) errors.push(`${rel(r.file)}: 「寺社を先に」のエリア「${x}」が「エリア:」にありません。`);
  r.templeAreas = tfAreas;
  for (const s of r.spots) s.templeGroup = (tfAll || (s.area && tfAreas.includes(s.area.ja))) && isShrineTemple(s);
  r.spots.sort((a, b) => (a.areaIdx - b.areaIdx) || (b.templeGroup - a.templeGroup)
    || jaCollator.compare(yomiKey(a), yomiKey(b)) || a.slug.localeCompare(b.slug));
}

// ---------- 温泉・名物料理 ----------
function prefIds(file, str) {
  return (Array.isArray(str) ? str : (str || '').split(/[,、，]/)).map(s => s.trim()).filter(Boolean).map(n => {
    if (!prefByName[n]) errors.push(`${rel(file)}: 都道府県名「${n}」が見つかりません。`);
    return prefByName[n];
  }).filter(Boolean);
}
function readItems(dir) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full).filter(f => f.endsWith('.md') && !f.startsWith('_')).map(f => {
    const file = path.join(full, f);
    const { meta, sections } = readMd(file);
    const slug = f.replace(/\.md$/, '');
    if (!/^[a-z0-9-]+$/.test(slug)) errors.push(`${rel(file)}: ファイル名は半角英小文字・数字・ハイフン(-)だけにしてください。`);
    if (!meta.name_ja) errors.push(`${rel(file)}: name_ja（日本語の名前）が空です。`);
    return { slug, file, meta, order: Number(meta.order) || 999, name: { ja: meta.name_ja, en: meta.name_en, es: meta.name_es }, ...classify(sections) };
  }).sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
}
function readIntro(file) {
  const f = path.join(ROOT, file);
  if (!fs.existsSync(f)) return null;
  const { meta, sections } = readMd(f);
  const o = {};
  for (const s of sections) { const l = /^english/i.test(s.heading) ? 'en' : /^espa/i.test(s.heading) ? 'es' : 'ja'; o[l] = s.body; }
  return { title: { ja: meta.title_ja, en: meta.title_en, es: meta.title_es }, body: o };
}
const onsen = readItems('content/onsen');
for (const o of onsen) o.prefs = prefIds(o.file, o.meta.prefectures);
for (const o of onsen) for (const u of String(o.meta['公式サイト'] || '').split(/[,、，]\s*/).map(x => x.trim()).filter(Boolean))
  if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${rel(o.file)}: 公式サイトのURL「${u}」は http:// か https:// で始めてください。`);
// 名物料理（content/food）と全国の銘酒（content/sake）は同じ形: 地域（data/site.json の foodAreas）ごとのフォルダに1品1ファイル
// 地域の中を都道府県順（北から南、JISコード順）に並べる。各ファイルの「prefecture: 大阪」で県を指定（無ければ地域の最後）。同じ県の中は order 順
// 県をまたぐものは「prefecture: 鳥取, 島根」。一覧では書いた県すべての見出しに出る（並び順・前後のページは最初の県）
// front matter のURL欄（複数はカンマ区切り）
function metaUrls(v) { return String(v || '').split(/[,、，]\s*/).map(x => x.trim()).filter(Boolean); }
const readAreaItems = dir => {
  const areas = (site.foodAreas || []).map(a => ({ ...a, prefs: prefIds('data/site.json', a.prefectures), items: readItems(`content/${dir}/${a.key}`) }));
  for (const a of areas) {
    for (const f of a.items) {
      f.prefs = prefIds(f.file, f.meta.prefecture);
      for (const id of f.prefs) if (!a.prefs.includes(id)) errors.push(`${rel(f.file)}: prefecture の県が、このフォルダの地域（${a.ja}）に入っていません。`);
      f.prefNo = Number(f.prefs[0]) || 99;
    }
    a.items.sort((p, q) => p.prefNo - q.prefNo);
  }
  if (fs.existsSync(path.join(ROOT, `content/${dir}`))) for (const d of fs.readdirSync(path.join(ROOT, `content/${dir}`)))
    if (fs.statSync(path.join(ROOT, `content/${dir}`, d)).isDirectory() && !areas.find(a => a.key === d))
      errors.push(`content/${dir}/${d}: この地域の記号は data/site.json の foodAreas にありません。`);
  return areas;
};
const foodAreas = readAreaItems('food');
for (const f of foodAreas.flatMap(a => a.items)) for (const k of ['公式サイト', '店舗一覧']) for (const u of metaUrls(f.meta[k]))
  if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${rel(f.file)}: ${k}のURL「${u}」は http:// か https:// で始めてください。`);
const sakeAreas = readAreaItems('sake');
const SAKE_TITLE = { ja: '全国の銘酒', en: 'Renowned Sake & Drinks of Japan', es: 'Sake y bebidas célebres de Japón' };

if (errors.length) {
  console.error('\n⚠️ ファイルの書き方に問題があります。直してからもう一度保存してください:\n');
  errors.forEach(e => console.error(' - ' + e));
  process.exit(1);
}

// ---------- 日本史年表 ----------
// content/history/timeline.md を読み込む（書き方はファイル先頭の説明を参照）
function readTimeline(file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const KEY = { '日本': ['jp', 'ja'], 'Japan': ['jp', 'en'], 'Japón': ['jp', 'es'], '世界': ['w', 'ja'], 'World': ['w', 'en'], 'Mundo': ['w', 'es'] };
  const eras = []; let era = null, row = null;
  const body = (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, '');
  body.split('\n').forEach((line, n) => {
    let x;
    if ((x = line.match(/^##\s+(.+?)\s*$/)) && !line.startsWith('###')) { era = { name: tri(x[1]), span: null, rows: [] }; eras.push(era); row = null; }
    else if ((x = line.match(/^期間\s*[:：]\s*(.+)$/)) && era) era.span = tri(x[1]);
    else if ((x = line.match(/^###\s+(.+?)\s*$/))) {
      if (!era) { errors.push(`${rel(file)} ${n + 1}行目: 「## 時代名」より前に「###」があります。`); return; }
      row = { year: tri(x[1]), jp: {}, w: {} }; era.rows.push(row);
    } else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/)) && row) {
      if (/^(分類|Category|Categoría)$/i.test(x[1].trim())) { row.cat = x[2].trim(); return; }
      if (/^(表示|Show)$/i.test(x[1].trim())) { row.detailOnly = /くわしく|詳しく|detail/i.test(x[2]); return; }
      if (/^(要点|Key)$/i.test(x[1].trim())) { const v = x[2].trim().match(/^([^|｜]+?)\s*[|｜]\s*(.+)$/); row.key = { year: v ? v[1].trim() : null, text: tri(v ? v[2] : x[2].trim()) }; return; }
      const k = KEY[x[1].trim()];
      if (!k) errors.push(`${rel(file)} ${n + 1}行目: 「${x[1]}」は使えません（日本/Japan/Japón/世界/World/Mundo）。`);
      else row[k[0]][k[1]] = x[2].trim();
    }
  });
  return { title: { ja: meta.title_ja || '日本史年表', en: meta.title_en || 'Timeline of Japanese History', es: meta.title_es || 'Cronología de la historia de Japón' }, eras };
}
const timeline = readTimeline(path.join(ROOT, 'content/history/timeline.md'));
// 明治以降の時代は、年の列と「期間」に和暦（明治元年など）を自動で添える（ユーザー要望 2026-12-18）。
// 改元の年（1912・1926・1989・2019）は、その行が入っている時代の元号で数える（例: 明治の欄の1912は明治45年、大正の欄では大正元年）。
const WAREKI = [{ ja: '明治', ro: 'Meiji', y: 1868 }, { ja: '大正', ro: 'Taishō', y: 1912 }, { ja: '昭和', ro: 'Shōwa', y: 1926 }, { ja: '平成', ro: 'Heisei', y: 1989 }, { ja: '令和', ro: 'Reiwa', y: 2019 }];
function warekiOf(y, ctx) {
  if (y < 1868) return null;
  const i = WAREKI.indexOf(ctx);
  const e = ctx && y >= ctx.y && (i === WAREKI.length - 1 || y <= WAREKI[i + 1].y) ? ctx : [...WAREKI].reverse().find(w => w.y <= y);
  return { e, n: y - e.y + 1 };
}
if (timeline) for (const era of timeline.eras) {
  const ctx = WAREKI.find(w => era.name.ja.startsWith(w.ja));
  if (!ctx) continue;
  const yrs = s => { const m = String(s || '').match(/^(\d{4})\s*(?:[〜～–-]\s*(\d{2,4})?)?\s*$/); if (!m) return null; const a = +m[1]; const b = m[2] ? (m[2].length === 2 ? +(m[1].slice(0, 2) + m[2]) : +m[2]) : null; return { a, b, open: !m[2] && /[〜～–-]/.test(s) }; };
  const label = (s, opts = {}) => {
    const r = yrs(s); if (!r) return null;
    const w1 = warekiOf(r.a, ctx); if (!w1) return null;
    const n = x => x === 1 ? '元' : x;
    if (r.open) return { ja: `${w1.e.ja}${n(w1.n)}年〜`, en: `${w1.e.ro} ${w1.n}–`, es: `${w1.e.ro} ${w1.n}–` };
    if (!r.b) return { ja: `${w1.e.ja}${n(w1.n)}年`, en: `${w1.e.ro} ${w1.n}`, es: `${w1.e.ro} ${w1.n}` };
    const w2 = opts.end ? { e: ctx, n: r.b - ctx.y + 1 } : warekiOf(r.b, ctx);
    return w1.e === w2.e ? { ja: `${w1.e.ja}${n(w1.n)}〜${w2.n}年`, en: `${w1.e.ro} ${w1.n}–${w2.n}`, es: `${w1.e.ro} ${w1.n}–${w2.n}` }
      : { ja: `${w1.e.ja}${n(w1.n)}年〜${w2.e.ja}${n(w2.n)}年`, en: `${w1.e.ro} ${w1.n} – ${w2.e.ro} ${w2.n}`, es: `${w1.e.ro} ${w1.n} – ${w2.e.ro} ${w2.n}` };
  };
  for (const row of era.rows) row.wa = label(row.year.ja);
  if (era.span) { const w = label(era.span.ja, { end: true }); if (w) era.span = { ja: `${era.span.ja}（${w.ja}）`, en: `${era.span.en} (${w.en})`, es: `${era.span.es} (${w.es})` }; }
}

// 時代別の詳しいページ: content/history/eras/<記号>.md（書き方はファイル先頭の説明を参照）
// 「## 見出し / English / Español」の下に「### 日本語」「### English」「### Español」で本文を書く。
function readEraPages(dir) {
  if (!fs.existsSync(dir)) return [];
  const LKEY = { '日本語': 'ja', 'english': 'en', 'español': 'es', 'espanol': 'es' };
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort().map(f => {
    const file = path.join(dir, f);
    const key = f.replace(/\.md$/, '');
    if (!/^[a-z0-9-]+$/.test(key)) errors.push(`${rel(file)}: ファイル名は半角英小文字・数字・ハイフン(-)だけにしてください。`);
    const { meta, sections } = readMd(file);
    if (!meta.era) errors.push(`${rel(file)}: era:（年表の時代名、例「奈良時代」）がありません。`);
    const secs = sections.map(s => {
      const [ja, en, es] = s.heading.split(/\s+\/\s+/).map(x => x.trim());
      const text = {}; let l = null;
      s.body.replace(/<!--[\s\S]*?-->/g, '').split('\n').forEach(line => {
        const h = line.match(/^###\s+(.+?)\s*$/);
        if (h) { l = LKEY[h[1].toLowerCase()] || null; if (!l) errors.push(`${rel(file)}「${ja}」: 「### ${h[1]}」は使えません（### 日本語 / ### English / ### Español）。`); else text[l] = ''; return; }
        if (l) text[l] += line + '\n';
      });
      for (const k in text) text[k] = text[k].trim();
      if (!text.ja) errors.push(`${rel(file)}「${ja}」: 「### 日本語」の本文がありません。`);
      return { title: { ja, en: en || ja, es: es || en || ja }, text };
    });
    const spots = (meta.spots || '').split(/[,、，]/).map(x => x.trim()).filter(Boolean);
    return { key, file, era: meta.era, keepRows: /^(そのまま|全部|rows|full)$/i.test((meta.timeline || '').trim()), title: { ja: meta.title_ja, en: meta.title_en, es: meta.title_es }, lead: { ja: meta.lead_ja, en: meta.lead_en, es: meta.lead_es }, spots, sections: secs };
  });
}
const eraPages = timeline ? readEraPages(path.join(ROOT, 'content/history/eras')) : [];
// 時代の流行ページ: content/history/trends/<key>.md（2026-12-20 ユーザー要望「昭和の流行」）→ /history/trends/<key>/
// 「## 時期 / EN / ES」（- 期間: / 日本語: など）、「### 名前 / EN / ES」（- 年: / 種類: / 世界: / 日本語: / English: / Español: / リンク:）。年表の同じ時代（era:）の見出しにボタンが付く。
const TREND_KINDS = { '食べ物': { k: 'food', ja: '食べ物', en: 'Food & drink', es: 'Comida y bebida', c: '#e65100' }, '音楽': { k: 'music', ja: '音楽', en: 'Music', es: 'Música', c: '#c2185b' }, '映画・テレビ': { k: 'screen', ja: '映画・テレビ・漫画', en: 'Film, TV & manga', es: 'Cine, TV y manga', c: '#5e35b1' }, '発明・技術': { k: 'tech', ja: '発明・技術', en: 'Inventions & tech', es: 'Inventos y tecnología', c: '#00838f' }, '人気商品': { k: 'goods', ja: '人気商品', en: 'Popular products', es: 'Productos populares', c: '#2e7d32' }, 'ファッション・遊び': { k: 'fashion', ja: 'ファッション・遊び', en: 'Fashion & fun', es: 'Moda y ocio', c: '#ad1457' }, 'スポーツ': { k: 'sports', ja: 'スポーツ', en: 'Sports', es: 'Deportes', c: '#1565c0' }, '流行語・できごと': { k: 'words', ja: '流行語・できごと', en: 'Buzzwords & events', es: 'Frases y sucesos', c: '#546e7a' } };
function readTrends(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort().map(f => {
    const file = path.join(dir, f);
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    const meta = {};
    (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
    const LK = { '日本語': 'ja', 'english': 'en', 'español': 'es' };
    const groups = []; let g = null, it = null;
    (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, '').split('\n').forEach((line, n) => {
      let x;
      if ((x = line.match(/^##\s+(.+?)\s*$/)) && !line.startsWith('###')) { g = { name: tri(x[1]), desc: {}, items: [] }; groups.push(g); it = null; }
      else if ((x = line.match(/^###\s+(.+?)\s*$/))) {
        if (!g) { errors.push(`${rel(file)} ${n + 1}行目: 「## 時期」より前に「###」があります。`); return; }
        it = { name: tri(x[1]), desc: {}, links: [] }; g.items.push(it);
      } else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/)) && g) {
        const k = x[1].trim(), v = x[2].trim(), lk = LK[k.toLowerCase()];
        if (lk) (it || g).desc[lk] = v;
        else if (!it && k === '期間') g.span = v;
        else if (it && k === '年') { if (!/^\d{4}(\s*[〜～–-]\s*\d{4})?$/.test(v)) errors.push(`${rel(file)} ${n + 1}行目: 年は「1958」か「1976〜1979」の形で書いてください。`); it.year = v; }
        else if (it && k === '種類') { it.kind = TREND_KINDS[v]; if (!it.kind) errors.push(`${rel(file)} ${n + 1}行目: 種類「${v}」は使えません（${Object.keys(TREND_KINDS).join(' / ')}）。`); }
        else if (it && k === '世界') it.world = tri(v);
        else if (it && /^(リンク|Link|Enlace)$/i.test(k)) it.links = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
        else errors.push(`${rel(file)} ${n + 1}行目: 「${k}」はここでは使えません（年/種類/世界/日本語/English/Español/リンク）。`);
      }
    });
    return { key: f.replace(/\.md$/, ''), file: rel(file), era: meta.era, title: { ja: meta.title_ja, en: meta.title_en, es: meta.title_es }, note: { ja: meta.note_ja, en: meta.note_en, es: meta.note_es }, groups };
  });
}
const trendPages = timeline ? readTrends(path.join(ROOT, 'content/history/trends')) : [];
if (timeline) for (const p of eraPages) if (!timeline.eras.find(e => e.name.ja === p.era)) errors.push(`${rel(p.file)}: era「${p.era}」が年表（content/history/timeline.md）の「## 時代名」に見つかりません。`);

// ---------- 年中行事とお祭りカレンダー ----------
// content/calendar/events.md を読み込む（書き方はファイル先頭の説明を参照）
function readCalendar(file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const months = []; let mon = null, ev = null;
  const body = (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, '');
  body.split('\n').forEach((line, n) => {
    let x;
    if ((x = line.match(/^##\s+(.+?)\s*$/)) && !line.startsWith('###')) { mon = { name: tri(x[1]), events: [] }; months.push(mon); ev = null; }
    else if ((x = line.match(/^###\s+(.+?)\s*$/))) {
      if (!mon) { errors.push(`${rel(file)} ${n + 1}行目: 「## 月」より前に「###」があります。`); return; }
      ev = { name: tri(x[1]), desc: {}, links: [], urls: [] }; mon.events.push(ev);
    } else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/)) && ev) {
      const k = x[1].trim(), v = x[2].trim();
      if (/^(日付|Date|Fecha)$/i.test(k)) ev.date = tri(v);
      else if (/^(場所|Place|Lugar)$/i.test(k)) ev.place = tri(v);
      else if (/^(種類|Type|Tipo)$/i.test(k)) ev.type = v;
      else if (k === '日本語') ev.desc.ja = v; else if (/^English$/i.test(k)) ev.desc.en = v; else if (/^Español$/i.test(k)) ev.desc.es = v;
      else if (/^(リンク|Link|Enlace)$/i.test(k)) ev.links = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      else if (/^(公式サイト|Website|Sitio web)$/i.test(k)) { ev.urls = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean); ev.urls.forEach(u => { if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${rel(file)} ${n + 1}行目: 公式サイトのURL「${u}」は http:// か https:// で始めてください。`); }); }
      else errors.push(`${rel(file)} ${n + 1}行目: 「${k}」は使えません（日付/種類/場所/日本語/English/Español/公式サイト/リンク）。`);
    }
  });
  return { title: { ja: meta.title_ja || '年中行事とお祭りカレンダー', en: meta.title_en || 'Calendar of Annual Events & Festivals', es: meta.title_es || 'Calendario de costumbres anuales y festivales' }, months };
}
const calendar = readCalendar(path.join(ROOT, 'content/calendar/events.md'));

// ---------- 日本の宗教 ----------
// content/religion/religions.md を読み込む（書き方はファイル先頭の説明を参照）
function readReligion(file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const GF = { '歴史': 'history', '特徴': 'feature', '信者': 'followers', '地域': 'area', '現状': 'today' };
  const EF = { '系統': 'kind', '開祖': 'founder', '本山': 'head', '寺院数': 'count', 'ボタン': 'btn' };
  const groups = []; let g = null, it = null;
  const body = (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, '');
  body.split('\n').forEach((line, n) => {
    let x;
    if ((x = line.match(/^##\s+(.+?)\s*$/)) && !line.startsWith('###')) { g = { name: tri(x[1]), f: {}, links: [], items: [] }; groups.push(g); it = null; }
    else if ((x = line.match(/^###\s+(.+?)\s*$/))) {
      if (!g) { errors.push(`${rel(file)} ${n + 1}行目: 「## グループ」より前に「###」があります。`); return; }
      it = { name: tri(x[1]), f: {}, desc: {}, links: [] }; g.items.push(it);
    } else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/)) && g) {
      const k = x[1].trim(), v = x[2].trim(), o = it || g;
      if (/^(リンク|Link|Enlace)$/i.test(k)) o.links = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      else if (!it && GF[k]) g.f[GF[k]] = tri(v);
      else if (it && EF[k]) it.f[EF[k]] = tri(v);
      else if (it && k === '日本語') it.desc.ja = v; else if (it && /^English$/i.test(k)) it.desc.en = v; else if (it && /^Español$/i.test(k)) it.desc.es = v;
      else errors.push(`${rel(file)} ${n + 1}行目: 「${k}」はここでは使えません（グループ: 歴史/特徴/信者/地域/現状/リンク、項目: 系統/開祖/本山/寺院数/ボタン/日本語/English/Español/リンク）。`);
    }
  });
  return { title: { ja: meta.title_ja || '日本の宗教', en: meta.title_en || 'Religions in Japan', es: meta.title_es || 'Las religiones en Japón' }, source: { ja: meta.source_ja, en: meta.source_en, es: meta.source_es }, groups };
}
const religion = readReligion(path.join(ROOT, 'content/religion/religions.md'));

// ---------- 日本の神社仏閣 ----------
// content/shrines/shrines.md を読み込む（書き方はファイル先頭の説明を参照）
function readShrines(file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const KIND = { '神社': 'jinja', '寺': 'tera', 'お寺': 'tera', '聖地': 'seichi' };
  const guide = [], items = []; let sec = null, it = null, sub = null;
  const body = (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, '');
  body.split('\n').forEach((line, n) => {
    let x;
    if ((x = line.match(/^##\s+(.+?)\s*$/)) && !line.startsWith('###')) { sec = { name: tri(x[1]), lines: { ja: [], en: [], es: [] } }; guide.push(sec); it = null; }
    else if ((x = line.match(/^###\s+(.+?)\s*$/))) { it = { name: tri(x[1]), desc: {}, links: [], prefs: [], subs: [], line: n + 1 }; items.push(it); sec = null; sub = null; }
    // 「#### 名前」は寺社の中の建物など（例 建長寺の龍王殿）。その寺社の中に小見出しで出る
    else if (it && (x = line.match(/^####\s+(.+?)\s*$/))) { sub = { name: tri(x[1]), desc: {} }; it.subs.push(sub); }
    else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/))) {
      const k = x[1].trim(), v = x[2].trim();
      const lang = k === '日本語' ? 'ja' : /^English$/i.test(k) ? 'en' : /^Español$/i.test(k) ? 'es' : null;
      if (sec && lang) sec.lines[lang].push(v);
      else if (it && lang) (sub || it).desc[lang] = v;
      else if (it && k === '種類') { it.kind = KIND[v]; if (!it.kind) errors.push(`${rel(file)} ${n + 1}行目: 種類「${v}」は 神社 / 寺 / 聖地 のどれかにしてください。`); }
      else if (it && k === '県') { it.prefNames = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean); it.prefs = prefIds(file, it.prefNames); }
      else if (it && k === 'まつる') it.deity = tri(v);
      else if (it && k === 'エリア') it.area = tri(v);
      else if (it && /^(リンク|Link|Enlace)$/i.test(k)) it.links = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      else if (it && k === '公式サイト') { it.official = v; if (!/^https?:\/\/[^\s]+$/.test(v)) errors.push(`${rel(file)} ${n + 1}行目: 公式サイトのURLは http:// か https:// で始めてください。`); }
      else errors.push(`${rel(file)} ${n + 1}行目: 「${k}」はここでは使えません（説明: 日本語/English/Español、神社・寺: 種類/県/まつる/日本語/English/Español/リンク/公式サイト）。`);
    }
  });
  for (const x of items) if (!x.prefs.length) errors.push(`${rel(file)} ${x.line}行目: 「${x.name.ja}」に「- 県:」がありません。`);
  return { title: { ja: meta.title_ja || '日本の神社仏閣', en: meta.title_en || 'Shrines & Temples of Japan', es: meta.title_es || 'Santuarios y templos de Japón' }, guide, items };
}
const shrines = readShrines(path.join(ROOT, 'content/shrines/shrines.md'));
const shrineLinked = new Set((shrines?.items || []).flatMap(x => x.links));

// ---------- 日本の美しい建物 ----------
// content/buildings/buildings.md（書き方はファイル先頭の説明を参照）。地域は「県」から自動（data/site.json の foodAreas）
const BUILDING_TAGS = [
  { k: 'trad', ja: '伝統建築', en: 'Traditional', es: 'Tradicional', color: '#6d4c41' },
  { k: 'west', ja: '洋館・近代', en: 'Western-style & early modern', es: 'Occidental y moderno temprano', color: '#a23b2a' },
  { k: 'modern', ja: '現代建築', en: 'Contemporary', es: 'Contemporáneo', color: '#1565c0' },
  { k: 'museum', ja: '美術館・博物館', en: 'Museums', es: 'Museos', color: '#6a1b9a' },
  { k: 'hall', ja: '図書館・ホール', en: 'Libraries & halls', es: 'Bibliotecas y salas', color: '#00695c' },
  { k: 'prayer', ja: '教会・祈りの場', en: 'Churches & places of prayer', es: 'Iglesias y lugares de oración', color: '#8d6e00' },
  { k: 'tower', ja: '高層ビル・塔', en: 'Skyscrapers & towers', es: 'Rascacielos y torres', color: '#37474f' },
  { k: 'heritage', ja: '世界遺産', en: 'World Heritage', es: 'Patrimonio Mundial', color: '#2e7d32' },
];
function readBuildings(file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const LK = { '日本語': 'ja', 'english': 'en', 'español': 'es' };
  const items = []; let it = null;
  // コメントは行数を変えずに消す（エラーの行番号を合わせるため）
  const text = raw.replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ''));
  const skip = m ? raw.slice(0, raw.length - m[2].length).split('\n').length - 1 : 0;
  text.split('\n').forEach((line, n) => {
    if (n < skip) return;
    let x;
    const where = `${rel(file)} ${n + 1}行目`;
    if ((x = line.match(/^###\s+(.+?)\s*$/))) { it = { name: tri(x[1]), desc: {}, links: [], tags: [], urls: [], line: n + 1 }; items.push(it); }
    else if (/^##\s/.test(line)) errors.push(`${where}: 建物は「### 名前 / 英語 / スペイン語」で書いてください（「##」は使えません）。`);
    else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/))) {
      if (!it) { errors.push(`${where}: 「### 建物の名前」より前に項目があります。`); return; }
      const k = x[1].trim(), v = x[2].trim(), lk = LK[k.toLowerCase()];
      const list = () => v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      if (lk) it.desc[lk] = v;
      else if (k === '県') { it.pref = v; it.prefs = prefIds(file, v); }
      else if (k === '場所') it.place = tri(v);
      else if (k === '設計') it.architect = tri(v);
      else if (k === '完成') { const y = v.match(/^(\d{3,4})年$/); it.year = y ? { ja: v, en: y[1], es: y[1] } : tri(v); }
      else if (k === '見学') it.visit = tri(v);
      else if (k === 'アクセス') it.access = tri(v);
      else if (k === '分類') it.tags = list().map(s => { const t = BUILDING_TAGS.find(t => t.ja === s); if (!t) errors.push(`${where}: 分類「${s}」は使えません（${BUILDING_TAGS.map(t => t.ja).join(', ')}）。`); return t?.k; }).filter(Boolean);
      else if (/^(リンク|Link|Enlace)$/i.test(k)) it.links = list();
      else if (/^(公式サイト|Website|Sitio web)$/i.test(k)) { it.urls = list(); it.urls.forEach(u => { if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${where}: 公式サイトのURL「${u}」は http:// か https:// で始めてください。`); }); }
      else errors.push(`${where}: 「${k}」はここでは使えません（県/場所/設計/完成/分類/見学/アクセス/日本語/English/Español/公式サイト/リンク）。`);
    }
  });
  for (const c of items) if (!c.pref) errors.push(`${rel(file)} ${c.line}行目: 「${c.name.ja}」に「- 県:」がありません。`);
  return { title: { ja: meta.title_ja || '日本の美しい建物', en: meta.title_en || 'Beautiful Buildings of Japan', es: meta.title_es || 'Edificios bellos de Japón' }, items };
}
const buildings = readBuildings(path.join(ROOT, 'content/buildings/buildings.md'));
const buildingLinked = new Set((buildings?.items || []).flatMap(x => x.links));
const buildingAreas = buildings ? (site.foodAreas || []).map(a => ({ ...a, prefs: prefIds('data/site.json', a.prefectures), items: [] })) : [];
if (buildings) {
  for (const c of buildings.items) { const a = buildingAreas.find(a => a.prefs.includes((c.prefs || [])[0])); c.area = a?.key; if (a) a.items.push(c); }
  for (const a of buildingAreas) a.items.sort((p, q) => (Number(p.prefs[0]) || 99) - (Number(q.prefs[0]) || 99));
  buildings.items.forEach((c, i) => { c.id = 'b' + (i + 1); });
}

// ---------- 日本の庭園 ----------
// content/gardens/gardens.md（書き方はファイル先頭の説明を参照）。地域は「県」から自動（data/site.json の foodAreas）
const GARDEN_TAGS = [
  { k: 'pond', ja: '池をめぐる庭', en: 'Pond gardens', es: 'Con estanque', color: '#1565c0' },
  { k: 'dry', ja: '枯山水', en: 'Dry gardens', es: 'Jardines secos', color: '#616161' },
  { k: 'daimyo', ja: '大名庭園', en: 'Daimyō gardens', es: 'De daimyō', color: '#6d4c41' },
  { k: 'moss', ja: '苔の庭', en: 'Moss gardens', es: 'De musgo', color: '#558b2f' },
  { k: 'borrowed', ja: '借景', en: 'Borrowed scenery', es: 'Paisaje prestado', color: '#00695c' },
  { k: 'newer', ja: '明治以降の庭', en: 'Meiji era & later', es: 'Desde la era Meiji', color: '#a23b2a' },
  { k: 'special', ja: '特別名勝', en: 'Special Places of Scenic Beauty', es: 'Lugar Especial de Belleza Escénica', color: '#8d6e00' },
  { k: 'heritage', ja: '世界遺産', en: 'World Heritage', es: 'Patrimonio Mundial', color: '#2e7d32' },
];
function readGardens(file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const LK = { '日本語': 'ja', 'english': 'en', 'español': 'es' };
  const items = []; let it = null;
  // コメントは行数を変えずに消す（エラーの行番号を合わせるため）
  const text = raw.replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ''));
  const skip = m ? raw.slice(0, raw.length - m[2].length).split('\n').length - 1 : 0;
  text.split('\n').forEach((line, n) => {
    if (n < skip) return;
    let x;
    const where = `${rel(file)} ${n + 1}行目`;
    if ((x = line.match(/^###\s+(.+?)\s*$/))) { it = { name: tri(x[1]), desc: {}, links: [], tags: [], urls: [], line: n + 1 }; items.push(it); }
    else if (/^##\s/.test(line)) errors.push(`${where}: 庭園は「### 名前 / 英語 / スペイン語」で書いてください（「##」は使えません）。`);
    else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/))) {
      if (!it) { errors.push(`${where}: 「### 庭園の名前」より前に項目があります。`); return; }
      const k = x[1].trim(), v = x[2].trim(), lk = LK[k.toLowerCase()];
      const list = () => v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      if (lk) it.desc[lk] = v;
      else if (k === '県') { it.pref = v; it.prefs = prefIds(file, v); }
      else if (k === '場所') it.place = tri(v);
      else if (k === '作庭') it.maker = tri(v);
      else if (k === '時期') { const y = v.match(/^(\d{3,4})年$/); it.year = y ? { ja: v, en: y[1], es: y[1] } : tri(v); }
      else if (k === '見学') it.visit = tri(v);
      else if (k === 'アクセス') it.access = tri(v);
      else if (k === '分類') it.tags = list().map(s => { const t = GARDEN_TAGS.find(t => t.ja === s); if (!t) errors.push(`${where}: 分類「${s}」は使えません（${GARDEN_TAGS.map(t => t.ja).join(', ')}）。`); return t?.k; }).filter(Boolean);
      else if (/^(リンク|Link|Enlace)$/i.test(k)) it.links = list();
      else if (/^(公式サイト|Website|Sitio web)$/i.test(k)) { it.urls = list(); it.urls.forEach(u => { if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${where}: 公式サイトのURL「${u}」は http:// か https:// で始めてください。`); }); }
      else errors.push(`${where}: 「${k}」はここでは使えません（県/場所/作庭/時期/分類/見学/アクセス/日本語/English/Español/公式サイト/リンク）。`);
    }
  });
  for (const c of items) if (!c.pref) errors.push(`${rel(file)} ${c.line}行目: 「${c.name.ja}」に「- 県:」がありません。`);
  return { title: { ja: meta.title_ja || '日本の庭園', en: meta.title_en || 'Japanese Gardens', es: meta.title_es || 'Jardines japoneses' }, items };
}
const gardens = readGardens(path.join(ROOT, 'content/gardens/gardens.md'));
const gardenLinked = new Set((gardens?.items || []).flatMap(x => x.links));
const gardenAreas = gardens ? (site.foodAreas || []).map(a => ({ ...a, prefs: prefIds('data/site.json', a.prefectures), items: [] })) : [];
if (gardens) {
  for (const c of gardens.items) { const a = gardenAreas.find(a => a.prefs.includes((c.prefs || [])[0])); c.area = a?.key; if (a) a.items.push(c); }
  for (const a of gardenAreas) a.items.sort((p, q) => (Number(p.prefs[0]) || 99) - (Number(q.prefs[0]) || 99));
  gardens.items.forEach((c, i) => { c.id = 'gd' + (i + 1); });
}

// ---------- 街歩きのテーマページ（ショッピングスポットなど） ----------
// content/<dir>/<dir>.md を読み、地域・種類・客層で絞り込める一覧ページを作る（書き方は各ファイルの先頭）。
// 同じ作りのページを増やすときは、PLACE_THEMES に1つ足して、原稿（<dir>.md と _intro.md）を置く
// 地域ごとに加えて、場所1件ごとにも折りたたむ（閉じた行には名前・市町村・種類が出る）
// 客層の目安（どのページでも同じ区分を使う）
const AUDIENCE_TAGS = [
  { k: 'w-young', ja: '10代・20代', en: 'Teens & 20s', es: 'Jóvenes (10–29)', color: '#d81b60' },
  { k: 'w-adult', ja: '30代以上', en: '30s & over', es: 'Más de 30 años', color: '#4e5d8c' },
  { k: 'w-senior', ja: 'シニア', en: 'Seniors', es: 'Mayores', color: '#7b5e3b' },
  { k: 'w-family', ja: '子ども連れ', en: 'Families with kids', es: 'Familias con niños', color: '#2e7d32' },
  { k: 'w-women', ja: '女性', en: 'Women', es: 'Mujeres', color: '#ad3f8d' },
  { k: 'w-men', ja: '男性', en: 'Men', es: 'Hombres', color: '#1565c0' },
  { k: 'w-visitor', ja: '海外からの旅行者', en: 'Overseas visitors', es: 'Visitantes extranjeros', color: '#b34700' },
];
// ラーメン店では、客層のかわりに「目印」（駅から近い、カード可など）で絞り込む
const RAMEN_MARKS = [
  { k: 'm-near', ja: '駅・電停から歩いて10分以内', en: 'Within 10 min walk of a station or tram stop', es: 'A menos de 10 min a pie de estación o tranvía', color: '#1565c0' },
  { k: 'm-card', ja: 'カード・電子マネー可', en: 'Cards or e-money accepted', es: 'Acepta tarjeta o pago electrónico', color: '#2e7d32' },
  { k: 'm-book', ja: '予約できる', en: 'Takes reservations', es: 'Admite reservas', color: '#6a4c93' },
  { k: 'm-early', ja: '朝9時までに開店', en: 'Open by 9 a.m.', es: 'Abre antes de las 9:00', color: '#b34700' },
  { k: 'm-late', ja: '夜10時以降も営業', en: 'Open after 10 p.m.', es: 'Abierto después de las 22:00', color: '#37474f' },
];
const RAMEN_TAGS = [
  { k: 'shoyu', ja: 'しょうゆ', en: 'Soy sauce', es: 'Soja (shoyu)', color: '#7a3b12' },
  { k: 'shio', ja: '塩', en: 'Salt', es: 'Sal (shio)', color: '#00798c' },
  { k: 'miso', ja: 'みそ', en: 'Miso', es: 'Miso', color: '#b35900' },
  { k: 'tonkotsu', ja: 'とんこつ', en: 'Pork bone (tonkotsu)', es: 'Hueso de cerdo (tonkotsu)', color: '#a23b2a' },
  { k: 'niboshi', ja: '煮干し・魚介', en: 'Dried fish & seafood', es: 'Pescado seco y marisco', color: '#1565c0' },
  { k: 'tori', ja: '鶏', en: 'Chicken', es: 'Pollo', color: '#8d6e00' },
  { k: 'tsuke', ja: 'つけ麺', en: 'Dipping noodles (tsukemen)', es: 'Tsukemen (fideos para mojar)', color: '#6a4c93' },
  { k: 'spicy', ja: '担々麺・辛い', en: 'Tantanmen & spicy', es: 'Tantanmen y picante', color: '#c2185b' },
  { k: 'unique', ja: '牛骨・カレーなど', en: 'Beef bone, curry & more', es: 'Hueso de res, curry y más', color: '#2e7d32' },
];
// パワースポットのページでは、客層のかわりに「ご利益」（言い伝えや信仰によるもの）で絞り込む
const BLESSING_MARKS = [
  { k: 'b-love', ja: '縁結び', en: 'Love & good ties', es: 'Amor y buenos lazos', color: '#c2185b' },
  { k: 'b-money', ja: '金運・商売', en: 'Money & business', es: 'Dinero y negocios', color: '#8d6e00' },
  { k: 'b-ward', ja: '厄よけ・浄化', en: 'Protection & purification', es: 'Protección y purificación', color: '#37474f' },
  { k: 'b-health', ja: '健康・長寿', en: 'Health & long life', es: 'Salud y longevidad', color: '#2e7d32' },
  { k: 'b-win', ja: '勝負・成功', en: 'Victory & success', es: 'Victoria y éxito', color: '#a23b2a' },
  { k: 'b-birth', ja: '安産・子授け', en: 'Children & safe birth', es: 'Hijos y buen parto', color: '#b34700' },
  { k: 'b-travel', ja: '旅・海の安全', en: 'Safe travel & seas', es: 'Viajes y mar seguros', color: '#1565c0' },
  { k: 'b-wish', ja: '願いごと・開運', en: 'Wishes & good fortune', es: 'Deseos y buena suerte', color: '#6a4c93' },
];
// 「全国食べ歩き」の区分。県の中をこの順に見出しで分け、いちばん上のボタンで片方だけにもできる（原稿の「- 区分:」に key を書く）
const DINING_KINDS = [
  { k: 'd-area', key: '飲食街', emoji: '🏮', ja: 'グルメ通り・飲食街', en: 'Food streets & districts', es: 'Calles y zonas gastronómicas', color: '#a23b2a' },
  { k: 'd-shop', key: 'レストラン', emoji: '🍽', ja: 'レストラン', en: 'Restaurants', es: 'Restaurantes', color: '#1b5e8c' },
  // ラーメン店は別の原稿（file）に書く。種類（味）と目印はラーメン店だけのもので、絞り込みも別の枠（🍜）にまとめる（ユーザー要望 2027-01-01 で /ramen/ を統合）
  {
    k: 'd-ramen', key: 'ラーメン店', emoji: '🍜', ja: 'ラーメン店', en: 'Ramen shops', es: 'Locales de ramen', color: '#9c5700', file: 'ramen.md', idp: 'ramen', tags: RAMEN_TAGS,
    words: 'ラーメン らーめん 拉麺 中華そば ramen noodles fideos 食べ歩き 飲食店 restaurantes',
    marks: { key: '目印', tags: RAMEN_MARKS, filter: { ja: '目印で選ぶ', en: 'Filter by feature', es: 'Filtrar por característica' }, head: { ja: '目印', en: 'Good to know', es: 'Datos útiles' } },
    // 市・区ごとの見出しを付ける県（「- 場所:」の名前でまとめ、見出しは原稿で先に出てくる順）。'yomi' は見出しの中を五十音順、'file' は原稿の順（東京は住所順。ユーザー要望 2026-12-24）
    byCity: { 北海道: 'yomi', 東京: 'file' },
    icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff3e6"/><path d="M40 6 27 32M47 8 33 32" stroke="#7a3b12" stroke-width="3" stroke-linecap="round"/><ellipse cx="32" cy="32" rx="25" ry="8" fill="#f3c26b"/><path d="M12 32q5-5 10 0t10 0 10 0 10 0" fill="none" stroke="#c98a2b" stroke-width="2"/><circle cx="21" cy="31" r="5" fill="#fff"/><circle cx="21" cy="31" r="2.4" fill="#f59f1a"/><path d="M7 32h50q-1 17-14 23H21Q8 49 7 32z" fill="#d23c2f"/><path d="M12 41h40" stroke="#fff" stroke-width="2.5" stroke-dasharray="5 4"/></svg>',
  },
];
const PLACE_THEMES = [
  {
    dir: 'shopping', idp: 'shop', emoji: '🛍', what: { ja: 'ショッピング', en: 'Shopping', es: 'Compras' },
    title: { ja: '全国のショッピングスポット', en: 'Shopping Spots across Japan', es: 'Lugares para ir de compras en Japón' },
    words: '買い物 ショッピング 商店街 モール アウトレット shopping mall outlet compras tiendas',
    icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff3e6"/><path d="M22 25v-6a10 10 0 0 1 20 0v6" fill="none" stroke="#7a3b12" stroke-width="3.5" stroke-linecap="round"/><path d="M12 23h40l4 33H8z" fill="#e8743b"/><path d="M12 23h40l1 7H11z" fill="#c95a24"/><circle cx="22" cy="28" r="2.2" fill="#fff"/><circle cx="42" cy="28" r="2.2" fill="#fff"/><path d="M22 40q10 10 20 0" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/></svg>',
    tags: [
      { k: 'mall', ja: 'モール・複合施設', en: 'Malls & complexes', es: 'Centros comerciales', color: '#00695c' },
      { k: 'outlet', ja: 'アウトレット', en: 'Outlets', es: 'Outlets', color: '#6a4c93' },
      { k: 'depart', ja: '百貨店・ファッションビル', en: 'Department stores & fashion buildings', es: 'Grandes almacenes y edificios de moda', color: '#a23b2a' },
      { k: 'arcade', ja: '商店街・アーケード', en: 'Shopping arcades', es: 'Galerías comerciales', color: '#c25e00' },
      { k: 'street', ja: 'ショッピング通り・街', en: 'Shopping streets & districts', es: 'Calles y barrios de compras', color: '#1565c0' },
      { k: 'special', ja: '専門店の街', en: 'Specialist districts', es: 'Barrios especializados', color: '#5d4037' },
      { k: 'local', ja: 'みやげ・特産品', en: 'Souvenirs & local goods', es: 'Recuerdos y productos locales', color: '#8d6e00' },
    ],
  },
  {
    dir: 'dining', idp: 'dine', emoji: '🏮', what: { ja: '食べ歩き', en: 'Food walk', es: 'Paseo gastronómico' },
    title: { ja: '全国食べ歩き', en: 'Food Walks across Japan', es: 'Paseos gastronómicos por Japón' },
    more: [{ href: 'food/', emoji: '🍱', ja: '全国の郷土料理', en: 'Regional Dishes of Japan', es: 'Platos regionales de Japón' }, { href: 'restaurants/kyoto/', emoji: '🍽', ja: '京都のおすすめレストラン', en: 'Where to eat in Kyoto', es: 'Dónde comer en Kioto' }],
    kinds: DINING_KINDS,
    byYomi: true, // 県の中を「- よみ:」の五十音順に並べる（ユーザー要望 2026-12-31）
    words: 'レストラン 飲食店 グルメエリア 飲食街 飲食店街 グルメ街 居酒屋 飲み屋街 横丁 屋台 市場 とんかつ トンカツ tonkatsu pork cutlet 寿司 すし 鮨 sushi food street izakaya alley market restaurantes bares mercado',
    icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff3e6"/><path d="M4 12 Q32 20 60 12" fill="none" stroke="#5d4037" stroke-width="2.5"/><path d="M20 16v5M44 16v5" stroke="#5d4037" stroke-width="2.5"/><rect x="14" y="20" width="12" height="3.5" rx="1" fill="#333"/><rect x="38" y="20" width="12" height="3.5" rx="1" fill="#333"/><ellipse cx="20" cy="33" rx="11" ry="11" fill="#d23c2f"/><ellipse cx="44" cy="33" rx="11" ry="11" fill="#d23c2f"/><path d="M10 29h20M9 33h22M10 37h20M34 29h20M33 33h22M34 37h20" stroke="#a02a20" stroke-width="1.2"/><rect x="14" y="43" width="12" height="3.5" rx="1" fill="#333"/><rect x="38" y="43" width="12" height="3.5" rx="1" fill="#333"/><path d="M22 51h20q-1 8-7 9h-6q-6-1-7-9z" fill="#7a3b12"/></svg>',
    tags: [
      { k: 'yokocho', ja: '横丁・路地', en: 'Yokochō alleys', es: 'Callejones yokochō', color: '#a23b2a' },
      { k: 'yatai', ja: '屋台・屋台村', en: 'Food stalls', es: 'Puestos (yatai)', color: '#c25e00' },
      { k: 'downtown', ja: '繁華街', en: 'Dining & nightlife districts', es: 'Barrios de restaurantes y ocio', color: '#6a4c93' },
      { k: 'fish', ja: '市場・海鮮', en: 'Markets & seafood', es: 'Mercados y marisco', color: '#1565c0' },
      { k: 'world', ja: '中華街・各国料理', en: 'Chinatowns & world food', es: 'Barrios chinos y cocinas del mundo', color: '#8d6e00' },
      { k: 'specialty', ja: 'ご当地グルメ', en: 'Local specialties', es: 'Especialidades locales', color: '#2e7d32' },
      { k: 'stroll', ja: '参道・買い食い', en: 'Snack streets', es: 'Calles para picar', color: '#00695c' },
      { k: 'night', ja: '夜・お酒中心', en: 'Evening & drinks', es: 'Noche y copas', color: '#37474f' },
      { k: 'tonkatsu', ja: 'とんかつ店', en: 'Tonkatsu shops', es: 'Restaurantes de tonkatsu', color: '#b23a00' },
      { k: 'sushi', ja: '寿司店', en: 'Sushi shops', es: 'Restaurantes de sushi', color: '#ad1457' },
    ],
  },
  {
    dir: 'powerspots', idp: 'ps', emoji: '✨', what: { ja: 'パワースポット', en: 'Power spot', es: 'Lugar de energía' },
    title: { ja: '日本のパワースポット', en: 'Power Spots of Japan', es: 'Lugares de energía de Japón' },
    sacred: true, // 一覧と検索では「日本の神社仏閣」の次に置き、買い物・食べ物のページとは互いにボタンを出さない
    more: [{ href: 'shrines/', emoji: '⛩', ja: '日本の神社仏閣', en: 'Shrines & Temples of Japan', es: 'Santuarios y templos de Japón' }, { href: 'hiking/', emoji: '🥾', ja: '日本の登山・トレッキングコース', en: 'Hiking & Trekking Trails of Japan', es: 'Rutas de senderismo y montaña de Japón' }, { href: 'islands/', emoji: '🏝', ja: '日本の島々', en: 'Islands of Japan', es: 'Islas de Japón' }],
    words: 'パワースポット パワスポ 聖地 ご神木 御神木 巨石 磐座 開運 ご利益 power spot sacred energy lugar de energía sagrado',
    descHead: { ja: 'パワースポットといわれる理由', en: 'Why it is called a power spot', es: 'Por qué se considera un lugar de energía' },
    noteLabel: { ja: '気をつけること', en: 'Please note', es: 'Tenga en cuenta' },
    marks: { key: 'ご利益', tags: BLESSING_MARKS, filter: { ja: 'ご利益とされるもので絞り込む', en: 'Filter by what it is said to help with', es: 'Filtrar por lo que se le atribuye' }, head: { ja: 'ご利益とされるもの', en: 'Said to help with', es: 'Se le atribuye' }, help: { ja: '地域・種類・ご利益は組み合わせて選べます。もう一度押すと外れます。ご利益は言い伝えや信仰によるもので、効果を約束するものではありません。', en: 'You can combine region, type and blessings. Tap again to clear. Blessings are a matter of legend and faith, not proven effects.', es: 'Puede combinar región, tipo y favores. Pulse otra vez para quitar el filtro. Los favores son cuestión de leyenda y fe, no efectos demostrados.' } },
    icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#eef3fb"/><path d="M32 4l2.6 7.4L42 14l-7.4 2.6L32 24l-2.6-7.4L22 14l7.4-2.6z" fill="#f2b01e"/><path d="M12 15l1.4 3.6L17 20l-3.6 1.4L12 25l-1.4-3.6L7 20l3.6-1.4zM52 15l1.4 3.6L57 20l-3.6 1.4L52 25l-1.4-3.6L47 20l3.6-1.4z" fill="#f2b01e"/><path d="M13 58q-3-14 6-22 5-7 13-7t13 7q9 8 6 22z" fill="#7d8794"/><path d="M19 36q5-7 13-7-6 9-7 29H13q-3-14 6-22z" fill="#959fab"/><path d="M12 42q20 8 40 0" fill="none" stroke="#e3c077" stroke-width="4.5" stroke-linecap="round"/><path d="M22 47l-3 4h3l-3 5M33 48l-3 4h3l-3 5M44 47l-3 4h3l-3 5" fill="none" stroke="#fff" stroke-width="2"/></svg>',
    tags: [
      { k: 'jisha', ja: '神社・寺', en: 'Shrines & temples', es: 'Santuarios y templos', color: '#b3261e' },
      { k: 'yama', ja: '山・峠', en: 'Mountains & passes', es: 'Montañas y puertos', color: '#5d4037' },
      { k: 'mizu', ja: '滝・水辺・湖', en: 'Waterfalls, springs & lakes', es: 'Cascadas, manantiales y lagos', color: '#00798c' },
      { k: 'ki', ja: '巨木・森', en: 'Great trees & forests', es: 'Grandes árboles y bosques', color: '#2e7d32' },
      { k: 'iwa', ja: '巨石・洞窟', en: 'Rocks & caves', es: 'Rocas y cuevas', color: '#546e7a' },
      { k: 'umi', ja: '海・島・岬', en: 'Sea, islands & capes', es: 'Mar, islas y cabos', color: '#1565c0' },
    ],
  },
];
// 「- 県: 全国」と書いたもの（全国に店があるチェーンなど）は、地域の並びの最初に「全国」としてまとめる
const NATIONAL = { key: 'national', ja: '全国（チェーン）', en: 'Nationwide chains', es: 'Cadenas nacionales', color: '#8a1c1c', prefs: [], prefectures: [] };
const whoTags = th => th.marks?.tags || AUDIENCE_TAGS;
// 1件ごとに使う種類・目印・検索の言葉（区分に専用のものがあれば、そちらを使う。今はラーメン店だけ）
const placeMarks = (th, c) => c.kind?.marks || th.marks;
const placeTags = (th, c) => (c.kind?.tags || th.tags).filter(t => c.tags.includes(t.k));
const placeWho = (th, c) => (placeMarks(th, c)?.tags || AUDIENCE_TAGS).filter(t => c.who.includes(t.k));
const placeWords = (th, c) => c.kind?.words || th.words;
// own: 専用の原稿を持つ区分（DINING_KINDS の file）。そのファイルの項目は、すべてその区分になる
function readPlaces(th, own) {
  const file = path.join(ROOT, `content/${th.dir}/${own ? own.file : `${th.dir}.md`}`), marks = own?.marks || th.marks;
  if (!fs.existsSync(file)) return [];
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const LK = { '日本語': 'ja', 'english': 'en', 'español': 'es' };
  const TRI = { '場所': 'place', '規模': 'size', '客層の手がかり': 'hint', 'アクセス': 'access', 'お知らせ': 'note', '選んだ理由': 'reason', '営業時間': 'hours', '予算': 'budget', '支払い': 'pay' };
  const blank = (name, n) => ({ name: tri(name), desc: {}, links: [], tags: [], who: [], urls: [], shops: [], subs: [], line: n + 1, file: rel(file), ...(own ? { kind: own } : {}) });
  const items = []; let it = null;
  // コメントは行数を変えずに消す（エラーの行番号を合わせるため）
  raw.replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, '')).split('\n').forEach((line, n) => {
    let x;
    const where = `${rel(file)} ${n + 1}行目`;
    if ((x = line.match(/^###\s+(.+?)\s*$/))) { it = blank(x[1], n); items.push(it); }
    // 「#### 店名」は、すぐ上の「###」の中にまとめる店（県・種類・客層は「###」のものを使う）
    else if ((x = line.match(/^####\s+(.+?)\s*$/))) { const top = items.at(-1); if (!top) { errors.push(`${where}: 「####」は「### 名前」の下に書いてください。`); return; } it = blank(x[1], n); it.sub = true; top.subs.push(it); }
    else if (/^##?\s/.test(line)) errors.push(`${where}: 1件ずつ「### 名前 / 英語 / スペイン語」で書いてください（「##」は使えません）。`);
    else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/))) {
      if (!it) { errors.push(`${where}: 「### 名前」より前に項目があります。`); return; }
      const k = x[1].trim(), v = x[2].trim(), lk = LK[k.toLowerCase()];
      const list = () => v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      const pick = tags => list().map(s => { const t = tags.find(t => t.ja === s); if (!t) errors.push(`${where}: ${k}「${s}」は使えません（${tags.map(t => t.ja).join(', ')}）。`); return t?.k; }).filter(Boolean);
      if (it.sub && /^(県|区分|種類|目印|客層|客層の手がかり|旧URL)$/.test(k)) errors.push(`${where}: 「${k}」は「####」の店には書けません（上の「###」に書いてください）。`);
      else if (lk) it.desc[lk] = v;
      else if (k === '県') { it.pref = v; it.national = v === '全国'; it.prefs = it.national ? [] : prefIds(file, v); }
      else if (TRI[k]) it[TRI[k]] = tri(v);
      else if (k === 'アクセス（未確認）') { it.access = tri(v); it.accessCheck = true; }
      else if (k === '種類') it.tags = pick(own?.tags || th.tags);
      else if (k === '区分' && th.kinds && !own) { it.kind = th.kinds.find(d => d.key === v && !d.file); const sep = th.kinds.find(d => d.key === v && d.file); if (!it.kind) errors.push(sep ? `${where}: ${v}は content/${th.dir}/${sep.file} に書いてください。` : `${where}: 区分「${v}」は使えません（${th.kinds.filter(d => !d.file).map(d => d.key).join(' か ')}）。`); }
      else if (k === '旧URL') it.moved = list();
      else if (k === 'よみ') it.yomi = v;
      else if (k === (marks?.key || '客層')) it.who = pick(marks?.tags || AUDIENCE_TAGS);
      else if (k === 'リンク') it.links = list();
      else if (k === '公式サイト' || k === '店舗一覧') { const us = list(); it[k === '店舗一覧' ? 'shops' : 'urls'] = us; us.forEach(u => { if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${where}: ${k}のURL「${u}」は http:// か https:// で始めてください。`); }); }
      else errors.push(`${where}: 「${k}」はここでは使えません（県/場所/種類/規模/${marks?.key || '客層/客層の手がかり'}/選んだ理由/アクセス/アクセス（未確認）/営業時間/予算/支払い/お知らせ/日本語/English/Español/公式サイト/店舗一覧/リンク/よみ/旧URL${th.kinds && !own ? '/区分' : ''}）。`);
    }
  });
  for (const c of items) if (!c.pref) errors.push(`${rel(file)} ${c.line}行目: 「${c.name.ja}」に「- 県:」がありません。`);
  if (th.byYomi) for (const c of items) for (const x of [c, ...c.subs]) if (!/^[ぁ-んー]+$/.test(x.yomi || '')) errors.push(`${rel(file)} ${x.line}行目: 「${x.name.ja}」に「- よみ:」をひらがなだけで書いてください（県の中を五十音順に並べるため）。`);
  if (th.kinds) for (const c of items) if (!c.kind) errors.push(`${rel(file)} ${c.line}行目: 「${c.name.ja}」に「- 区分:」がありません（${th.kinds.filter(d => !d.file).map(d => d.key).join(' か ')}）。`);
  return items;
}
for (const th of PLACE_THEMES) {
  th.items = [undefined, ...(th.kinds || []).filter(d => d.file)].flatMap(own => readPlaces(th, own));
  th.linked = new Set(th.items.flatMap(x => [x, ...x.subs]).flatMap(x => x.links));
  th.areas = [{ ...NATIONAL, items: [] }, ...(site.foodAreas || []).map(a => ({ ...a, prefs: prefIds('data/site.json', a.prefectures), items: [] }))];
  for (const c of th.items) { const a = c.national ? th.areas[0] : th.areas.find(a => a.prefs.includes((c.prefs || [])[0])); c.area = a?.key; if (a) a.items.push(c); }
  const byYomi = (p, q) => jaCollator.compare(p.yomi, q.yomi);
  for (const a of th.areas) a.items.sort((p, q) => (Number(p.prefs[0]) || 99) - (Number(q.prefs[0]) || 99) || (th.byYomi ? byYomi(p, q) : 0));
  if (th.byYomi) for (const c of th.items) c.subs.sort(byYomi);
  const count = {};
  th.items.forEach((c, i) => { const p = c.kind?.idp || th.idp; count[p] = (count[p] || 0) + 1; c.id = p + count[p]; c.n = i; });
}
const placeThemes = PLACE_THEMES.filter(th => th.items.length);

// ---------- 仏教用語と派生語 ----------
// content/religion/buddhist-words.md を読み込む（書き方はファイル先頭の説明を参照）
function readBuddhistWords(file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const WF = { '意味': 'meaning', 'もとの意味': 'orig', '今の意味': 'now', '例': 'ex' };
  const groups = []; let g = null, it = null;
  const body = (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, '');
  body.split('\n').forEach((line, n) => {
    let x;
    if ((x = line.match(/^##\s+(.+?)\s*$/)) && !line.startsWith('###')) { g = { name: tri(x[1]), desc: null, links: [], items: [] }; groups.push(g); it = null; }
    else if ((x = line.match(/^###\s+(.+?)\s*$/))) {
      if (!g) { errors.push(`${rel(file)} ${n + 1}行目: 「## グループ」より前に「###」があります。`); return; }
      it = { name: tri(x[1]), f: {}, links: [] }; g.items.push(it);
    } else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/)) && g) {
      const k = x[1].trim(), v = x[2].trim(), o = it || g;
      if (/^(リンク|Link|Enlace)$/i.test(k)) o.links = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      else if (!it && k === '説明') g.desc = tri(v);
      else if (it && k === '読み') it.yomi = v;
      else if (it && k === '原語') it.src = v;
      else if (it && WF[k]) it.f[WF[k]] = tri(v);
      else errors.push(`${rel(file)} ${n + 1}行目: 「${k}」はここでは使えません（グループ: 説明/リンク、言葉: 読み/原語/意味/もとの意味/今の意味/例/リンク）。`);
    }
  });
  return { title: { ja: meta.title_ja || '仏教用語と派生語', en: meta.title_en || 'Buddhist Terms and Derived Words', es: meta.title_es || 'Términos budistas y palabras derivadas' }, intro: { ja: meta.intro_ja, en: meta.intro_en, es: meta.intro_es }, groups };
}
const bwords = readBuddhistWords(path.join(ROOT, 'content/religion/buddhist-words.md'));

// ---------- おすすめモデルコース ----------
// content/courses/<地域>.md を読み込む（書き方はファイル先頭の説明を参照）
function readCourses(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort().map(f => {
    const file = path.join(dir, f);
    const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    const meta = {};
    (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
    const sections = []; let sec = null, day = null;
    const newBlock = name => ({ name, desc: { ja: [], en: [], es: [] }, steps: [] });
    const body = (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, '');
    body.split('\n').forEach((line, n) => {
      let x;
      if ((x = line.match(/^##\s+(.+?)\s*$/)) && !line.startsWith('###')) { sec = { ...newBlock(tri(x[1])), days: [] }; sections.push(sec); day = null; }
      else if ((x = line.match(/^###\s+(.+?)\s*$/))) {
        if (!sec) { errors.push(`${rel(file)} ${n + 1}行目: 「##」より前に「###」があります。`); return; }
        day = newBlock(tri(x[1])); sec.days.push(day);
      } else if (/^-\s/.test(line) && sec) {
        const o = day || sec;
        if ((x = line.match(/^-\s*(日本語|English|Español)\s*[:：]\s*(.+)$/i))) { o.desc[{ '日本語': 'ja', english: 'en', 'español': 'es' }[x[1].toLowerCase()] || 'ja'].push(x[2].trim()); return; }
        const parts = line.replace(/^-\s*/, '').split(/\s*\|\s*/);
        if (parts.length < 2) { errors.push(`${rel(file)} ${n + 1}行目: 書き方がちがいます（「- 時刻 | 場所 | 一言」か「- 移動 | 手段 | 説明」）。`); return; }
        if (parts[0] === '移動') o.steps.push({ move: parts[1], text: parts[2] ? tri(parts[2]) : null });
        else {
          const p = parts[1];
          o.steps.push({ time: parts[0] === '・' ? '' : parts[0], spot: /^[a-z0-9-]+\/[a-z0-9-]+$/.test(p) ? p : null, name: /^[a-z0-9-]+\/[a-z0-9-]+$/.test(p) ? null : tri(p), note: parts[2] ? tri(parts[2]) : null });
        }
      }
    });
    return { key: meta.region || f.replace(/\.md$/, ''), title: { ja: meta.title_ja || 'おすすめモデルコース', en: meta.title_en || 'Recommended itineraries', es: meta.title_es || 'Itinerarios recomendados' }, sections };
  });
}
const courses = readCourses(path.join(ROOT, 'content/courses'));
const courseBy = Object.fromEntries(courses.map(c => [c.key, c]));

// ---------- おすすめレストラン ----------
// content/restaurants/<地域>.md を読み込む（書き方はファイル先頭の説明を参照）
function readRestaurants(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort().map(f => {
    const file = path.join(dir, f);
    const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    const meta = {};
    (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
    const genres = []; let g = null, it = null;
    const LK = { '日本語': 'ja', 'english': 'en', 'español': 'es' };
    const body = (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, '');
    body.split('\n').forEach((line, n) => {
      let x;
      if ((x = line.match(/^##\s+(.+?)\s*$/)) && !line.startsWith('###')) { g = { name: tri(x[1]), desc: {}, items: [] }; genres.push(g); it = null; }
      else if ((x = line.match(/^###\s+(.+?)\s*$/))) {
        if (!g) { errors.push(`${rel(file)} ${n + 1}行目: 「## ジャンル」より前に「###」があります。`); return; }
        it = { name: tri(x[1]), desc: {}, links: [] }; g.items.push(it);
      } else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/)) && g) {
        const k = x[1].trim(), v = x[2].trim(), lk = LK[k.toLowerCase()];
        if (lk) (it || g).desc[lk] = v;
        else if (it && k === 'エリア') it.area = tri(v);
        else if (it && k === '予算') it.budget = v;
        else if (it && k === '予約') it.booking = tri(v);
        else if (it && /^(リンク|Link|Enlace)$/i.test(k)) it.links = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
        else if (it && /^(公式サイト|Website|Sitio web)$/i.test(k)) { it.urls = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean); it.urls.forEach(u => { if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${rel(file)} ${n + 1}行目: 公式サイトのURL「${u}」は http:// か https:// で始めてください。`); }); }
        else errors.push(`${rel(file)} ${n + 1}行目: 「${k}」はここでは使えません（エリア/予算/予約/日本語/English/Español/公式サイト/リンク）。`);
      }
    });
    return { key: meta.region || f.replace(/\.md$/, ''), title: { ja: meta.title_ja || 'おすすめレストラン', en: meta.title_en || 'Where to eat', es: meta.title_es || 'Dónde comer' }, note: { ja: meta.note_ja, en: meta.note_en, es: meta.note_es }, genres };
  });
}
const restaurants = readRestaurants(path.join(ROOT, 'content/restaurants'));
const restBy = Object.fromEntries(restaurants.map(c => [c.key, c]));

const PREF_ROMA = 'Hokkaido,Aomori,Iwate,Miyagi,Akita,Yamagata,Fukushima,Ibaraki,Tochigi,Gunma,Saitama,Chiba,Tokyo,Kanagawa,Niigata,Toyama,Ishikawa,Fukui,Yamanashi,Nagano,Gifu,Shizuoka,Aichi,Mie,Shiga,Kyoto,Osaka,Hyogo,Nara,Wakayama,Tottori,Shimane,Okayama,Hiroshima,Yamaguchi,Tokushima,Kagawa,Ehime,Kochi,Fukuoka,Saga,Nagasaki,Kumamoto,Oita,Miyazaki,Kagoshima,Okinawa'.split(',');

// ---------- 全国の桜の名所 ----------
// content/sakura/sakura.md（書き方はファイル先頭の説明を参照）。地域は「県」から自動（data/site.json の foodAreas）
const SAKURA_TAGS = [
  { k: 'hyakusen', ja: 'さくら名所100選', en: 'Top 100', es: 'Lista de los 100', color: '#d81b60' },
  { k: 'yozakura', ja: '夜桜', en: 'Night lights', es: 'Iluminación nocturna', color: '#4527a0' },
  { k: 'shiro', ja: '城と桜', en: 'Castles', es: 'Castillos', color: '#6d4c41' },
  { k: 'ippon', ja: '一本桜', en: 'Single old trees', es: 'Árboles centenarios', color: '#2e7d32' },
  { k: 'hayazaki', ja: '早咲き', en: 'Early bloomers', es: 'Floración temprana', color: '#e65100' },
];
// 「3月下旬〜4月上旬」「約1,000本」の形なら英語・スペイン語を自動で作る（それ以外は「日本語 / 英語 / スペイン語」で書く）
const SK_MONTHS = { en: 'January,February,March,April,May,June,July,August,September,October,November,December'.split(','), es: 'enero,febrero,marzo,abril,mayo,junio,julio,agosto,septiembre,octubre,noviembre,diciembre'.split(',') };
const SK_PART = { 上旬: { en: 'early', es: 'principios' }, 中旬: { en: 'mid', es: 'mediados' }, 下旬: { en: 'late', es: 'finales' } };
function sakuraSeason(v) {
  const m = v.match(/^(\d+)月([上中下]旬)(?:\s*[〜～]\s*(\d+)月([上中下]旬))?$/);
  if (!m || +m[1] > 12 || +(m[3] || 1) > 12) return null;
  const en = (mo, d) => `${SK_PART[d].en}${d === '中旬' ? '-' : ' '}${SK_MONTHS.en[mo - 1]}`, es = (mo, d) => `${SK_PART[d].es} de ${SK_MONTHS.es[mo - 1]}`;
  const cap = t => t[0].toUpperCase() + t.slice(1);
  return { ja: v, en: cap(en(m[1], m[2]) + (m[3] ? ` to ${en(m[3], m[4])}` : '')), es: m[3] ? `De ${es(m[1], m[2])} a ${es(m[3], m[4])}` : cap(es(m[1], m[2])) };
}
function sakuraTrees(v) {
  const m = v.match(/^約([\d,]+)本$/);
  return m && { ja: v, en: `About ${m[1]} trees`, es: `Unos ${m[1].replace(/,/g, '.')} árboles` };
}
// 桜と紅葉で共通の読み込み。tags は使える分類、what はエラーに出す呼び名、def はタイトルが無いときの既定
function readSeasonal(file, { tags, what, def }) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const list = v => v.split(/[,、，]\s*/).map(x => x.trim()).filter(Boolean);
  const LK = { '日本語': 'ja', 'english': 'en', 'español': 'es' };
  const items = []; let it = null;
  // コメントは行数を変えずに消す（エラーの行番号を合わせるため）
  const head = m ? m[1].split('\n').length + 2 : 0;
  const body = (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ''));
  body.split('\n').forEach((line, i) => {
    let x;
    const n = head + i + 1, where = `${rel(file)} ${n}行目`;
    if ((x = line.match(/^###\s+(.+?)\s*$/))) { it = { name: tri(x[1]), desc: {}, links: [], tags: [], near: [], urls: [], line: n }; items.push(it); }
    else if (/^##\s/.test(line)) errors.push(`${where}: ${what}は「### 名前 / 英語 / スペイン語」で書いてください（「##」は使えません）。`);
    else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/))) {
      if (!it) { errors.push(`${where}: 「### 名前」より前に項目があります。`); return; }
      const k = x[1].trim(), v = x[2].trim(), lk = LK[k.toLowerCase()];
      if (lk) it.desc[lk] = v;
      else if (k === '県') { it.pref = v; it.prefs = prefIds(file, v); }
      else if (k === '市町村') it.city = tri(v);
      else if (k === '見頃') { it.season = sakuraSeason(v) || tri(v); if (!sakuraSeason(v) && !/\s\/\s/.test(v)) errors.push(`${where}: 見頃は「3月下旬〜4月上旬」の形か、「日本語 / 英語 / スペイン語」で書いてください。`); }
      else if (k === '本数') { it.trees = sakuraTrees(v) || tri(v); if (!sakuraTrees(v) && !/\s\/\s/.test(v)) errors.push(`${where}: 本数は「約1,000本」の形か、「日本語 / 英語 / スペイン語」で書いてください。`); }
      else if (k === '分類') it.tags = list(v).map(t0 => { const t = tags.find(t => t.ja === t0); if (!t) errors.push(`${where}: 分類「${t0}」は使えません（${tags.map(t => t.ja).join('/')}）。`); return t?.k; }).filter(Boolean);
      else if (k === 'アクセス') { it.access = tri(v); if (v.split(' / ').length !== 3) errors.push(`${where}: アクセスは「日本語 / 英語 / スペイン語」で書いてください。`); }
      else if (/^(リンク|Link|Enlace)$/i.test(k)) it.links = list(v);
      else if (k === '周辺') {
        const [nm, ds, lnk] = v.split('|').map(t => t.trim());
        if (!nm || !ds) { errors.push(`${where}: 周辺は「名前 / 英語 / スペイン語 | 説明 / 英語 / スペイン語 | 地域/スポット名」で書いてください（最後は省略可）。`); return; }
        const isKey = /^[a-z0-9-]+\/[a-z0-9-]+$/.test(nm); // 「周辺: 地域/スポット名 | 説明」とも書ける（名前はリンク先のページから）
        it.near.push({ name: isKey ? null : tri(nm), desc: tri(ds), link: isKey ? nm : lnk || '', line: n });
      }
      else if (/^(公式サイト|Website|Sitio web)$/i.test(k)) { it.urls = list(v); it.urls.forEach(u => { if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${where}: 公式サイトのURL「${u}」は http:// か https:// で始めてください。`); }); }
      else errors.push(`${where}: 「${k}」はここでは使えません（県/市町村/見頃/本数/分類/アクセス/日本語/English/Español/公式サイト/リンク/周辺）。`);
    }
  });
  for (const c of items) {
    for (const [f, l] of [['pref', '県'], ['season', '見頃']]) if (!c[f]) errors.push(`${rel(file)} ${c.line}行目: 「${c.name.ja}」に「- ${l}:」がありません。`);
  }
  return { title: { ja: meta.title_ja || def.ja, en: meta.title_en || def.en, es: meta.title_es || def.es }, items };
}
const seasonalAreas = data => {
  if (!data) return [];
  const areas = (site.foodAreas || []).map(a => ({ ...a, prefs: prefIds('data/site.json', a.prefectures), items: [] }));
  for (const c of data.items) { const a = areas.find(a => a.prefs.includes((c.prefs || [])[0])); c.area = a?.key; if (a) a.items.push(c); }
  for (const a of areas) a.items.sort((p, q) => Number(p.prefs[0]) - Number(q.prefs[0]));
  data.items.forEach((c, i) => { c.id = `s${i + 1}`; });
  return areas;
};
const sakura = readSeasonal(path.join(ROOT, 'content/sakura/sakura.md'), { tags: SAKURA_TAGS, what: '桜の名所', def: { ja: '日本の桜の名所', en: 'Cherry Blossom Spots of Japan', es: 'Los mejores lugares para ver cerezos en Japón' } });
const sakuraAreas = seasonalAreas(sakura);
const sakuraLinked = new Set((sakura?.items || []).flatMap(x => x.links));

// ---------- 日本の紅葉名所 ----------
// content/koyo/koyo.md（書き方はファイル先頭の説明を参照）。桜のページと同じ仕組み
const KOYO_TAGS = [
  { k: 'hayai', ja: '早い紅葉', en: 'From September', es: 'Desde septiembre', color: '#ad1457' },
  { k: 'keikoku', ja: '渓谷・滝', en: 'Gorges & waterfalls', es: 'Gargantas y cascadas', color: '#00695c' },
  { k: 'yama', ja: '山・湖', en: 'Mountains & lakes', es: 'Montañas y lagos', color: '#2e7d32' },
  { k: 'jisha', ja: '寺・神社', en: 'Temples & shrines', es: 'Templos y santuarios', color: '#b71c1c' },
  { k: 'teien', ja: '庭園・公園', en: 'Gardens & parks', es: 'Jardines y parques', color: '#6d4c41' },
  { k: 'namiki', ja: 'イチョウ・並木', en: 'Ginkgo & avenues', es: 'Ginkgos y avenidas', color: '#8d6e00' },
  { k: 'light', ja: 'ライトアップ', en: 'Night lights', es: 'Iluminación nocturna', color: '#4527a0' },
];
const koyo = readSeasonal(path.join(ROOT, 'content/koyo/koyo.md'), { tags: KOYO_TAGS, what: '紅葉名所', def: { ja: '日本の紅葉名所', en: 'Autumn Leaves Spots of Japan', es: 'Los mejores lugares para ver el otoño en Japón' } });
const koyoAreas = seasonalAreas(koyo);
const koyoLinked = new Set((koyo?.items || []).flatMap(x => x.links));

// ---------- 日本の城 ----------
// content/castles/castles.md（書き方はファイル先頭の説明を参照）。地域は「県」から自動（data/site.json の foodAreas）
const CASTLE_TAGS = [
  { k: 'kokuho', ja: '国宝', en: 'National Treasure', es: 'Tesoro Nacional', color: '#c62828' },
  { k: 'genson', ja: '現存天守', en: 'Original keep', es: 'Torre original', color: '#6d4c41' },
  { k: 'sekai', ja: '世界遺産', en: 'World Heritage', es: 'Patrimonio Mundial', color: '#1565c0' },
  { k: 'meijo', ja: '日本100名城', en: 'Top 100 Castles', es: '100 castillos', color: '#2e7d32' },
  { k: 'zoku', ja: '続日本100名城', en: 'Continued Top 100', es: '100 castillos (2.ª lista)', color: '#00897b' },
];
function readCastles(file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const LK = { '日本語': 'ja', 'english': 'en', 'español': 'es' };
  const items = []; let it = null;
  const body = (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, '');
  body.split('\n').forEach((line, n) => {
    let x;
    const where = `${rel(file)} ${n + 1}行目`;
    if ((x = line.match(/^###\s+(.+?)\s*$/))) { it = { name: tri(x[1]), desc: {}, links: [], tags: [], line: n + 1 }; items.push(it); }
    else if (/^##\s/.test(line)) errors.push(`${where}: 城は「### 城の名前 / 英語 / スペイン語」で書いてください（「##」は使えません）。`);
    else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/))) {
      if (!it) { errors.push(`${where}: 「### 城の名前」より前に項目があります。`); return; }
      const k = x[1].trim(), v = x[2].trim(), lk = LK[k.toLowerCase()];
      if (lk) it.desc[lk] = v;
      else if (k === '県') { it.pref = v; it.prefs = prefIds(file, v); }
      else if (k === '別名') it.alias = tri(v);
      else if (k === '築城') it.built = tri(v);
      else if (k === '天守') it.keep = tri(v);
      else if (k === '分類') it.tags = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean).map(s => { const t = CASTLE_TAGS.find(t => t.ja === s); if (!t) errors.push(`${where}: 分類「${s}」は使えません（${CASTLE_TAGS.map(t => t.ja).join('/')}）。`); return t?.k; }).filter(Boolean);
      else if (/^(リンク|Link|Enlace)$/i.test(k)) it.links = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      else if (/^(公式サイト|Website|Sitio web)$/i.test(k)) { it.urls = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean); it.urls.forEach(u => { if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${where}: 公式サイトのURL「${u}」は http:// か https:// で始めてください。`); }); }
      else errors.push(`${where}: 「${k}」はここでは使えません（県/別名/築城/天守/分類/日本語/English/Español/公式サイト/リンク）。`);
    }
  });
  for (const c of items) if (!c.pref) errors.push(`${rel(file)} ${c.line}行目: 「${c.name.ja}」に「- 県:」がありません。`);
  return { title: { ja: meta.title_ja || '日本の城', en: meta.title_en || 'Castles of Japan', es: meta.title_es || 'Castillos de Japón' }, items };
}
const castles = readCastles(path.join(ROOT, 'content/castles/castles.md'));
const castleAreas = castles ? (site.foodAreas || []).map(a => ({ ...a, prefs: prefIds('data/site.json', a.prefectures), items: [] })) : [];
if (castles) {
  for (const c of castles.items) { const a = castleAreas.find(a => a.prefs.includes((c.prefs || [])[0])); c.area = a?.key; if (a) a.items.push(c); }
  for (const a of castleAreas) a.items.sort((p, q) => (Number(p.prefs[0]) || 99) - (Number(q.prefs[0]) || 99));
  castles.items.forEach(c => { c.id = 'c' + (castles.items.indexOf(c) + 1); });
}

// ---------- 全国のスキー場 ----------
// content/ski/ski.md（書き方はファイル先頭の説明を参照）。地域は「県」から自動（data/site.json の foodAreas）
const SKI_TAGS = [
  { k: 'large', ja: '大規模', en: 'Large resort', es: 'Estación grande', color: '#1565c0' },
  { k: 'powder', ja: 'パウダー', en: 'Powder snow', es: 'Nieve polvo', color: '#0277bd' },
  { k: 'juhyo', ja: '樹氷', en: 'Snow monsters', es: 'Árboles de hielo', color: '#5e35b1' },
  { k: 'onsen', ja: '温泉', en: 'Hot springs', es: 'Aguas termales', color: '#c62828' },
  { k: 'family', ja: '初心者・家族', en: 'Beginners & families', es: 'Principiantes y familias', color: '#2e7d32' },
  { k: 'expert', ja: '上級者', en: 'Advanced', es: 'Expertos', color: '#424242' },
  { k: 'train', ja: '駅から近い', en: 'Near a station', es: 'Cerca de la estación', color: '#00796b' },
  { k: 'spring', ja: '春スキー', en: 'Spring skiing', es: 'Esquí de primavera', color: '#ad1457' },
  { k: 'olympic', ja: '五輪', en: 'Olympic venue', es: 'Sede olímpica', color: '#8d6e00' },
];
function readSki(file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const LK = { '日本語': 'ja', 'english': 'en', 'español': 'es' };
  const items = []; let it = null;
  // コメントは行数を変えずに消す（エラーの行番号を合わせるため）
  const text = raw.replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ''));
  const skip = m ? raw.slice(0, raw.length - m[2].length).split('\n').length - 1 : 0;
  text.split('\n').forEach((line, n) => {
    if (n < skip) return;
    let x;
    const where = `${rel(file)} ${n + 1}行目`;
    if ((x = line.match(/^###\s+(.+?)\s*$/))) { it = { name: tri(x[1]), desc: {}, links: [], tags: [], urls: [], line: n + 1 }; items.push(it); }
    else if (/^##\s/.test(line)) errors.push(`${where}: スキー場は「### 名前 / 英語 / スペイン語」で書いてください（「##」は使えません）。`);
    else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/))) {
      if (!it) { errors.push(`${where}: 「### スキー場の名前」より前に項目があります。`); return; }
      const k = x[1].trim(), v = x[2].trim(), lk = LK[k.toLowerCase()];
      const list = () => v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      if (lk) it.desc[lk] = v;
      else if (k === '県') { it.pref = v; it.prefs = prefIds(file, v); }
      else if (k === '場所') it.place = tri(v);
      else if (k === '標高') it.elev = v;
      else if (k === 'コース') it.runs = v;
      else if (k === 'アクセス') it.access = tri(v);
      else if (k === '特徴') it.tags = list().map(s => { const t = SKI_TAGS.find(t => t.ja === s); if (!t) errors.push(`${where}: 特徴「${s}」は使えません（${SKI_TAGS.map(t => t.ja).join(', ')}）。`); return t?.k; }).filter(Boolean);
      else if (/^(リンク|Link|Enlace)$/i.test(k)) it.links = list();
      else if (/^(公式サイト|Website|Sitio web)$/i.test(k)) { it.urls = list(); it.urls.forEach(u => { if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${where}: 公式サイトのURL「${u}」は http:// か https:// で始めてください。`); }); }
      else errors.push(`${where}: 「${k}」はここでは使えません（県/場所/標高/コース/特徴/アクセス/日本語/English/Español/公式サイト/リンク）。`);
    }
  });
  for (const c of items) if (!c.pref) errors.push(`${rel(file)} ${c.line}行目: 「${c.name.ja}」に「- 県:」がありません。`);
  return { title: { ja: meta.title_ja || '日本のスキー場', en: meta.title_en || 'Ski Resorts of Japan', es: meta.title_es || 'Estaciones de esquí de Japón' }, items };
}
const ski = readSki(path.join(ROOT, 'content/ski/ski.md'));
const skiLinked = new Set((ski?.items || []).flatMap(x => x.links));
const skiAreas = ski ? (site.foodAreas || []).map(a => ({ ...a, prefs: prefIds('data/site.json', a.prefectures), items: [] })) : [];
if (ski) {
  for (const c of ski.items) { const a = skiAreas.find(a => a.prefs.includes((c.prefs || [])[0])); c.area = a?.key; if (a) a.items.push(c); }
  for (const a of skiAreas) a.items.sort((p, q) => (Number(p.prefs[0]) || 99) - (Number(q.prefs[0]) || 99));
  ski.items.forEach((c, i) => { c.id = 'k' + (i + 1); });
}

// ---------- 日本の登山・トレッキングコース ----------
// content/hiking/hiking.md（書き方はファイル先頭の説明を参照）。地域は「県」から自動（data/site.json の foodAreas）
const HIKE_LEVELS = [
  { k: 'lv1', ja: '初級', en: 'Easy', es: 'Fácil', color: '#2e7d32' },
  { k: 'lv2', ja: '中級', en: 'Moderate', es: 'Medio', color: '#c75b00' },
  { k: 'lv3', ja: '上級', en: 'Hard', es: 'Difícil', color: '#b71c1c' },
];
const HIKE_TAGS = [
  { k: 'hyaku', ja: '百名山', en: '100 Famous Mountains', es: '100 montañas famosas', color: '#5d4037' },
  { k: 'kodo', ja: '歴史の道', en: 'Historic & pilgrim routes', es: 'Rutas históricas', color: '#6a1b9a' },
  { k: 'mizu', ja: '湿原・湖・渓谷', en: 'Marshes, lakes & gorges', es: 'Humedales, lagos y gargantas', color: '#00695c' },
  { k: 'lift', ja: 'ロープウェイ・リフト', en: 'Ropeway or lift', es: 'Teleférico o telesilla', color: '#1565c0' },
  { k: 'hana', ja: '花', en: 'Flowers', es: 'Flores', color: '#ad1457' },
];
// 「往復 約2時間30分・5km」の形なら英語・スペイン語を自動で作る（ほかの言葉が残るときは null）
function hikeTime(v) {
  const words = { en: { 一周: 'Loop:', 往復: 'Round trip:', 片道: 'One way:', 上り: 'Up:', 下り: 'Down:', 約: 'about ' }, es: { 一周: 'Circuito:', 往復: 'Ida y vuelta:', 片道: 'Solo ida:', 上り: 'Subida:', 下り: 'Bajada:', 約: 'aprox. ' } };
  const conv = l => {
    let t = v.replace(/一周|往復|片道|上り|下り|約/g, w => words[l][w]).replace(/時間(?=\d)/g, ' h ').replace(/時間/g, ' h').replace(/分/g, ' min').replace(/(\d)km/g, '$1 km').replace(/、\s*/g, '; ').replace(/・/g, ' · ').replace(/〜/g, '–');
    if (l === 'es') t = t.replace(/(\d)\.(\d)/g, '$1,$2');
    return t.replace(/\s+/g, ' ').trim();
  };
  const en = conv('en');
  return /[ぁ-んァ-ヶ一-龠]/.test(en) ? null : { ja: v, en, es: conv('es') };
}
// 「山頂 1,721m」「最高地点 約400m」の形なら英語・スペイン語を自動で作る
function hikeElev(v) {
  const m = v.match(/^(山頂|最高地点)\s*(約?)\s*([\d,]+)m$/);
  if (!m) return null;
  const top = m[1] === '山頂';
  return { ja: v, en: `${top ? 'Summit' : 'Highest point'} ${m[2] ? 'about ' : ''}${m[3]} m`, es: `${top ? 'Cima' : 'Punto más alto:'} ${m[2] ? 'aprox. ' : ''}${m[3].replace(/,/g, '.')} m` };
}
// 「4月下旬〜11月」「3月〜5月、10月〜11月」「一年中」の形なら英語・スペイン語を自動で作る
function hikeSeason(v) {
  if (v === '一年中') return { ja: v, en: 'All year', es: 'Todo el año' };
  const cap = t => t[0].toUpperCase() + t.slice(1), en = [], es = [];
  for (const p of v.split(/、\s*/)) {
    const m = p.match(/^(\d+)月([上中下]旬)?\s*[〜～]\s*(\d+)月([上中下]旬)?$/);
    if (!m || +m[1] > 12 || +m[3] > 12) return null;
    const e = (mo, d) => (d ? SK_PART[d].en + (d === '中旬' ? '-' : ' ') : '') + SK_MONTHS.en[mo - 1], s = (mo, d) => (d ? SK_PART[d].es + ' de ' : '') + SK_MONTHS.es[mo - 1];
    en.push(`${e(m[1], m[2])} to ${e(m[3], m[4])}`); es.push(`de ${s(m[1], m[2])} a ${s(m[3], m[4])}`);
  }
  return { ja: v, en: cap(en.join(', ')), es: cap(es.join(' y ')) };
}
function readHiking(file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const LK = { '日本語': 'ja', 'english': 'en', 'español': 'es' };
  const items = []; let it = null;
  // コメントは行数を変えずに消す（エラーの行番号を合わせるため）
  const text = raw.replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ''));
  const skip = m ? raw.slice(0, raw.length - m[2].length).split('\n').length - 1 : 0;
  text.split('\n').forEach((line, n) => {
    if (n < skip) return;
    let x;
    const where = `${rel(file)} ${n + 1}行目`;
    if ((x = line.match(/^###\s+(.+?)\s*$/))) { it = { name: tri(x[1]), desc: {}, links: [], tags: [], near: [], urls: [], line: n + 1 }; items.push(it); }
    else if (/^##\s/.test(line)) errors.push(`${where}: コースは「### 名前 / 英語 / スペイン語」で書いてください（「##」は使えません）。`);
    else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/))) {
      if (!it) { errors.push(`${where}: 「### コースの名前」より前に項目があります。`); return; }
      const k = x[1].trim(), v = x[2].trim(), lk = LK[k.toLowerCase()];
      const list = () => v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      const auto = (fn, ex) => { const r = / \/ /.test(v) ? tri(v) : fn(v); if (!r) errors.push(`${where}: ${k}「${v}」は「${ex}」の形か、「日本語 / 英語 / スペイン語」で書いてください。`); return r; };
      if (lk) it.desc[lk] = v;
      else if (k === '県') { it.pref = v; it.prefs = prefIds(file, v); }
      else if (k === '場所') it.place = tri(v);
      else if (k === '難易度') { it.level = HIKE_LEVELS.find(t => t.ja === v); if (!it.level) errors.push(`${where}: 難易度「${v}」は使えません（${HIKE_LEVELS.map(t => t.ja).join('/')}）。`); }
      else if (k === '分類') it.tags = list().map(s => { const t = HIKE_TAGS.find(t => t.ja === s); if (!t) errors.push(`${where}: 分類「${s}」は使えません（${HIKE_TAGS.map(t => t.ja).join(', ')}）。`); return t?.k; }).filter(Boolean);
      else if (k === '標高') it.elev = auto(hikeElev, '山頂 1,721m');
      else if (k === '時間') it.time = auto(hikeTime, '往復 約2時間30分・5km');
      else if (k === '時期') it.season = auto(hikeSeason, '4月下旬〜11月');
      else if (k === 'アクセス' || k === 'アクセス（未確認）') { it.access = tri(v); it.accessCheck = k !== 'アクセス'; }
      else if (k === '注意') it.notice = tri(v);
      else if (/^(リンク|Link|Enlace)$/i.test(k)) it.links = list();
      else if (k === '周辺') {
        const i = v.search(/[|｜]/), head = (i < 0 ? v : v.slice(0, i)).trim();
        const isKey = /^[a-z0-9-]+\/[a-z0-9-]+$/.test(head);
        it.near.push({ key: isKey ? head : null, name: isKey ? null : tri(head), desc: i < 0 ? null : tri(v.slice(i + 1).trim()), where });
      }
      else if (/^(公式サイト|Website|Sitio web)$/i.test(k)) { it.urls = list(); it.urls.forEach(u => { if (!/^https?:\/\/[^\s]+$/.test(u)) errors.push(`${where}: 公式サイトのURL「${u}」は http:// か https:// で始めてください。`); }); }
      else errors.push(`${where}: 「${k}」はここでは使えません（県/場所/難易度/分類/標高/時間/時期/アクセス/アクセス（未確認）/注意/日本語/English/Español/公式サイト/リンク/周辺）。`);
    }
  });
  for (const c of items) {
    if (!c.pref) errors.push(`${rel(file)} ${c.line}行目: 「${c.name.ja}」に「- 県:」がありません。`);
    if (!c.level) errors.push(`${rel(file)} ${c.line}行目: 「${c.name.ja}」に「- 難易度:」がありません。`);
  }
  return { title: { ja: meta.title_ja || '日本の登山・トレッキングコース', en: meta.title_en || 'Hiking & Trekking Trails of Japan', es: meta.title_es || 'Rutas de senderismo y montaña de Japón' }, asOf: meta.as_of ? tri(meta.as_of) : null, items };
}
const hiking = readHiking(path.join(ROOT, 'content/hiking/hiking.md'));
const hikingLinked = new Set((hiking?.items || []).flatMap(x => x.links));
const hikingAreas = hiking ? (site.foodAreas || []).map(a => ({ ...a, prefs: prefIds('data/site.json', a.prefectures), items: [] })) : [];
if (hiking) {
  for (const c of hiking.items) { const a = hikingAreas.find(a => a.prefs.includes((c.prefs || [])[0])); c.area = a?.key; if (a) a.items.push(c); }
  for (const a of hikingAreas) a.items.sort((p, q) => (Number(p.prefs[0]) || 99) - (Number(q.prefs[0]) || 99));
  hiking.items.forEach((c, i) => { c.id = 'h' + (i + 1); });
}

// ---------- 日本のアニメ史 ----------
// content/anime/history.md を読み込む（書き方はファイル先頭の説明を参照）
function readAnime(file, def) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const meta = {};
  (m ? m[1] : '').split('\n').forEach(l => { const i = l.search(/[:：]/); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const tri = t => { const [ja, en, es] = t.split(/\s+\/\s+/); return { ja: ja?.trim(), en: (en || ja)?.trim(), es: (es || en || ja)?.trim() }; };
  const LK = { '日本語': 'ja', 'english': 'en', 'español': 'es' };
  const eras = []; let era = null, w = null;
  const body = (m ? m[2] : raw).replace(/<!--[\s\S]*?-->/g, '');
  body.split('\n').forEach((line, n) => {
    let x;
    if ((x = line.match(/^##\s+(.+?)\s*$/)) && !line.startsWith('###')) { era = { name: tri(x[1]), desc: {}, works: [] }; eras.push(era); w = null; }
    else if ((x = line.match(/^###\s+(.+?)\s*$/))) {
      if (!era) { errors.push(`${rel(file)} ${n + 1}行目: 「## 年代」より前に「###」があります。`); return; }
      w = { name: tri(x[1]), desc: {}, links: [], awards: [], places: [] }; era.works.push(w);
    } else if ((x = line.match(/^-\s*([^:：]+?)\s*[:：]\s*(.+)$/)) && era) {
      const k = x[1].trim(), v = x[2].trim(), lk = LK[k.toLowerCase()];
      if (lk) (w || era).desc[lk] = v;
      else if (w && k === '年') w.year = v;
      else if (w && k === '種類') w.type = v;
      else if (w && k === '対象') w.target = v;
      else if (w && k === '制作') w.studio = tri(v);
      else if (w && k === '海外') w.abroad = tri(v);
      else if (w && k === '監督') w.director = tri(v);
      else if (w && k === '出演') w.cast = tri(v);
      else if (w && k === '公式サイト') { if (!/^https?:\/\//.test(v)) errors.push(`${rel(file)} ${n + 1}行目: 公式サイトは https:// で始まるURLを書いてください。`); w.site = v; }
      else if (w && k === '受賞') w.awards.push(tri(v));
      else if (w && k === '舞台') {
        const [, pn, txt] = v.match(/^(\S+)\s*[|｜]\s*(.+)$/) || [], id = prefByName[pn];
        if (!id) errors.push(`${rel(file)} ${n + 1}行目: 舞台は「- 舞台: 岐阜 | 岐阜県飛騨市 / 英語 / スペイン語」のように、県名と「|」から書き始めてください。`);
        else if (w.places.some(p => p.id === id)) errors.push(`${rel(file)} ${n + 1}行目: 同じ県の舞台が2行あります。1行にまとめてください。`);
        else w.places.push({ id, ...tri(txt) });
      }
      else if (w && k === '観光情報') { if (!/^https?:\/\//.test(v)) errors.push(`${rel(file)} ${n + 1}行目: 観光情報は https:// で始まるURLを書いてください。`); w.tourism = v; }
      else if (w && /^(リンク|Link|Enlace)$/i.test(k)) w.links = v.split(/[,、，]\s*/).map(s => s.trim()).filter(Boolean);
      else errors.push(`${rel(file)} ${n + 1}行目: 「${k}」はここでは使えません（年/種類/対象/制作/監督/出演/受賞/公式サイト/海外/舞台/観光情報/日本語/English/Español/リンク）。`);
    }
  });
  // 並び順: 新しい年代が上（ユーザー要望）。「別枠」で始まる見出しは常に最後。各年代の中も新しい順。
  eras.forEach((e, i) => { e.ci = i; });
  const extra = eras.filter(e => /^別枠/.test(e.name.ja)), main = eras.filter(e => !/^別枠/.test(e.name.ja));
  const sorted = (meta.order || '新しい順') === '古い順' ? eras : [...main.reverse(), ...extra];
  for (const e of sorted) { e.extra = /^別枠/.test(e.name.ja); if ((meta.order || '新しい順') !== '古い順') e.works.reverse(); }
  // 公式サイト（front matter の official_1, official_2 …: 「名前 ja / en / es | URL | 説明 ja / en / es」）
  const officials = Object.keys(meta).filter(k => /^official_\d+$/.test(k)).sort().map(k => {
    const [nm, url, d] = meta[k].split('|').map(x => x.trim());
    if (!/^https?:\/\//.test(url || '')) errors.push(`${rel(file)}: ${k} のURLが正しくありません（名前 | https://… | 説明）。`);
    return { name: tri(nm), url, desc: d ? tri(d) : {} };
  });
  return { kind: meta.kind || 'anime', officials, file: rel(file), title: { ja: meta.title_ja || def.ja, en: meta.title_en || def.en, es: meta.title_es || def.es }, note: { ja: meta.note_ja, en: meta.note_en, es: meta.note_es }, eras: sorted };
}
const anime = readAnime(path.join(ROOT, 'content/anime/history.md'), { ja: '日本のアニメ史', en: 'History of Japanese Anime', es: 'Historia del anime japonés' });
const miyazaki = readAnime(path.join(ROOT, 'content/anime/miyazaki.md'), { ja: '宮崎駿とジブリのアニメ', en: 'Miyazaki Hayao and Studio Ghibli', es: 'Miyazaki Hayao y Studio Ghibli' });
// 日本の映画史（実写）: content/film/history.md（アニメ史と同じ書き方＋「- 監督:」「- 受賞:」）
// 人気アニメの聖地・ロケ地（テーマ別）: content/anime/pilgrimage.md（アニメ史と同じ書き方＋「- 舞台:」「- 観光情報:」）
const pilgrimage = readAnime(path.join(ROOT, 'content/anime/pilgrimage.md'), { ja: '人気アニメの聖地・ロケ地', en: 'Anime Pilgrimage Spots', es: 'Lugares de peregrinación del anime' });
const film = readAnime(path.join(ROOT, 'content/film/history.md'), { ja: '日本の映画史', en: 'History of Japanese Cinema', es: 'Historia del cine japonés' });
if (film) film.kind = 'film';

// ---------- 地図 ----------
const areaColor = Object.fromEntries(site.areas.map(a => [a.key, a.color]));
function prefBox(ids) {
  const nums = ids.flatMap(id => (map.prefs[id]?.d.match(/-?\d+(\.\d+)?/g) || []).map(Number));
  const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
// 対象の県と近隣だけを拡大して表示する地図（地方・県・スポットページの右上用）
function zoomMapSvg(highlight = [], { title = '' } = {}) {
  const hi = new Set(highlight);
  const ids = hi.size > 1 ? [...hi].filter(id => id !== '47') : [...hi];
  if (!ids.length) return mapSvg(highlight, { title });
  // 離島（小さい島）は拡大範囲の計算から外し、本土部分に合わせる
  const polys = ids.flatMap(id => (map.prefs[id]?.d || '').split('M').filter(Boolean).map(seg => {
    const n = (seg.match(/-?\d+(\.\d+)?/g) || []).map(Number), pts = [];
    for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]]);
    let a = 0; pts.forEach(([x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; a += x * y2 - x2 * y; });
    return { id, pts, a: Math.abs(a / 2) };
  }));
  const maxA = {}; polys.forEach(q => { maxA[q.id] = Math.max(maxA[q.id] || 0, q.a); });
  const keep = polys.filter(q => q.a >= maxA[q.id] * 0.3).flatMap(q => q.pts);
  const xs = keep.map(q => q[0]), ys = keep.map(q => q[1]);
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const size = Math.max(Math.max(x1 - x0, y1 - y0) * (ids.length > 1 ? 1.9 : 2.4), 30);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const sw = (1.2 * size / 336 * 1.6).toFixed(2);
  const paths = Object.entries(map.prefs).filter(([id]) => id !== '47' || hi.has(id)).map(([id, p]) =>
    `<path d="${p.d}" fill="${hi.has(id) ? '#d23c2f' : '#d6d6d6'}" stroke="#fff" stroke-width="${sw}" stroke-linejoin="round"><title>${esc(p.ja)} / ${esc(p.en)}</title></path>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(cx - size / 2).toFixed(1)} ${(cy - size / 2).toFixed(1)} ${size.toFixed(1)} ${size.toFixed(1)}" role="img" aria-label="${esc(title)}"><rect x="${(cx - size / 2).toFixed(1)}" y="${(cy - size / 2).toFixed(1)}" width="${size.toFixed(1)}" height="${size.toFixed(1)}" fill="#eef5fa"/>${paths}</svg>`;
}
function mapSvg(highlight = [], { links = null, title = '', marker: useMarker = true, fillAll = false } = {}) {
  const hi = new Set(highlight);
  const [bx, by, bw, bh] = map.okinawaBox;
  const paths = Object.entries(map.prefs).filter(([id]) => id !== '47' || (hi.has(id) && !links)).map(([id, p]) => {
    const fill = links ? (links[id]?.color || '#e3e3e3') : (hi.has(id) || fillAll ? '#d23c2f' : '#dcdcdc');
    const shape = `<path d="${p.d}" fill="${fill}" stroke="#fff" stroke-width="1.2"><title>${esc(p.ja)} / ${esc(p.en)}</title></path>`;
    return links?.[id] ? `<a href="${links[id].href}">${shape}</a>` : shape;
  }).join('');
  let marker = '';
  if (hi.size && !links && useMarker) {
    const mk = hi.size > 1 ? [...hi].filter(id => id !== '47') : [...hi];
    const nums = mk.flatMap(id => (map.prefs[id]?.d.match(/-?\d+(\.\d+)?/g) || []).map(Number));
    const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const r = Math.max(28, Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + 8);
    marker = `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="#d23c2f" stroke-width="5" opacity=".85"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${map.viewBox}" role="img" aria-label="${esc(title)}">` +
    '' + `${paths}${marker}</svg>`;
}

// ---------- ページ部品 ----------
const t3 = (o, cls = '') => LANGS.filter(l => o?.[l]).map(l => `<span class="l-${l} ${cls}" lang="${l}">${esc(o[l])}</span>`).join('');
// 言語ごとの枠。見出し（日本語 / English / Español）を押すと開閉する。最初は日本語だけ開き、英語とスペイン語は閉じておく（ユーザー要望 2026-12-23）
const langBox = (l, html) => `<details class="lb lb-${l}" lang="${l}"${l === 'ja' ? ' open' : ''}><summary class="lt">${LANG_LABEL[l]}</summary>${html}</details>`;
function langBlocks(o) {
  return LANGS.filter(l => o?.[l]).map(l => langBox(l, md(o[l]))).join('');
}
// 地域ごとの折りたたみ（prefSections の fold）: 最初は閉じる。絞り込んだときは残った地域を開き、「すべて」に戻すと閉じる。検索などから項目へ直接来たときは、その地域を開く。件数は、同じ作品（data-w）が2つの県に出ていても1件と数える
const FOLD_JS = `<script>(function(){var ds=[].slice.call(document.querySelectorAll('details.fold'));function all(o){ds.forEach(function(d){d.open=o;});}function sync(){var on=document.querySelector('.regnav button[aria-pressed="true"]:not([data-r="all"])');ds.forEach(function(d){if(!d.querySelector('article.ev'))return;var ids={};d.querySelectorAll('article.ev:not([hidden])').forEach(function(a){ids[a.dataset.w||a.id]=1;});var n=d.querySelector('.foldn b');if(n)n.textContent=Object.keys(ids).length;});all(!!on);}function hash(){var id=decodeURIComponent(location.hash.slice(1)),t=id&&document.getElementById(id);if(!t)return;if(t.closest('[hidden]')){document.querySelectorAll('.regnav button[data-r="all"]').forEach(function(b){b.click();});}var d=t.closest('details.fold')||t.querySelector('details.fold');if(d){d.open=true;t.scrollIntoView({block:'start'});}}document.querySelectorAll('.regnav button,.calprefs button').forEach(function(b){b.addEventListener('click',sync);});document.querySelectorAll('.foldbtns button').forEach(function(b){b.addEventListener('click',function(){all(b.dataset.o==='1');});});window.addEventListener('hashchange',hash);document.querySelectorAll('.eranav a').forEach(function(x){x.addEventListener('click',function(){setTimeout(hash,0);});});sync();hash();})();</script>`;
// 日本語の下に、英語とスペイン語を小さく1行で（同じなら1回だけ）
const foldText = n => `<span class="foldnm"><span lang="ja">${esc(n.ja)}</span><small>${esc(n.en)}${n.es !== n.en ? ` / ${esc(n.es)}` : ''}</small></span>`;
// 作品・行事・場所ごとの折りたたみ（桜・城・アニメ・カレンダー・グルメなど、カードのあるページすべて）: 最初は閉じる。検索などから項目へ直接来たときは、それを開く（絞り込みで隠れていれば「すべて」に戻す）
const WORK_FOLD_JS = `<script>(function(){document.querySelectorAll('.foldbtns button').forEach(function(b){b.addEventListener('click',function(){document.querySelectorAll('details.wfold').forEach(function(d){d.open=b.dataset.o==='1';});});});function hash(){var id=decodeURIComponent(location.hash.slice(1)),t=id&&document.getElementById(id),d=t&&t.querySelector(':scope > details.wfold');if(!d)return;if(t.hidden){var al=document.querySelector('.regnav button[data-r="all"]');if(al)al.click();}d.open=true;t.scrollIntoView({block:'start'});}window.addEventListener('hashchange',hash);hash();})();</script>`;
const foldButtons = () => `<p class="foldbtns"><button type="button" data-o="1">${foldText({ ja: 'すべて開く', en: 'Open all', es: 'Abrir todo' })}</button><button type="button" data-o="0">${foldText({ ja: 'すべて閉じる', en: 'Close all', es: 'Cerrar todo' })}</button></p>`;
// 1件ごとの折りたたみ（WORK_FOLD_JS と一緒に使う）。head: 閉じていても見える所（名前・場所・種類など）、body: 開くと見える所
const itemFold = (head, body) => `<details class="wfold"><summary><div>${head}</div></summary>${body}</details>`;
// 閉じた行に出す短い情報（📍 場所、見頃など）
const infoLine = (icon, o) => o?.ja ? `<p class="small wplace">${icon} ${esc(o.ja)}${o.en && o.en !== o.ja ? ` / ${esc(o.en)}` : ''}</p>` : '';
// 説明文を「説明」の枠に入れて閉じておく
const aboutBox = (html, label = { ja: '説明', en: 'About', es: 'Descripción' }) => html ? `<details class="lb eradesc"><summary class="lt">${foldText(label)}</summary>${html}</details>` : '';
const PERIOD_T = { ja: 'この時期について', en: 'About this period', es: 'Sobre esta época' };
// まとまりごとの折りたたみ（FOLD_JS と一緒に使う）。n: 件数（0 なら出さない）、sub: 見出しの下の小さな行（期間など）
const foldSection = ({ id, cls = 'month relg', attrs = '', color, name, n, unit = '件', sub = '' }, inner) => `<section class="era ${cls}"${id ? ` id="${id}"` : ''}${attrs} style="--c:${color}"><details class="fold"><summary class="erahead"><h2>${foldText(name)}${sub}</h2>${n ? `<span class="foldn"><b>${n}</b>${unit}</span>` : ''}</summary>
<div class="events">${inner}</div></details></section>`;
function topicSection(topic, o) {
  if (!o) return '';
  return `<section class="topic"><h2>${t3({ ja: topic.ja, en: topic.en, es: topic.es })}</h2>${langBlocks(o)}</section>`;
}
function extraSections(extra) {
  return extra.map(s => `<section class="topic"><h2>${esc(s.heading)}</h2><div class="lb">${md(s.body)}</div></section>`).join('');
}
const KIDS = { ja: '子ども・若者向け', en: 'Kids & youth', es: 'Niños y jóvenes' };
const AUDIENCE = {
  '子ども・若者': KIDS,
  '若者': { ja: '若者向け', en: 'Youth', es: 'Jóvenes' },
  '子ども': { ja: '子ども向け', en: 'Kids', es: 'Niños' },
  '家族': { ja: '家族向け', en: 'Family', es: 'Familias' },
  '若者・家族': { ja: '若者・家族向け', en: 'Youth & family', es: 'Jóvenes y familias' },
  '子ども・家族': { ja: '子ども・家族向け', en: 'Kids & family', es: 'Niños y familias' },
};
const isIsland = s => /^(はい|yes|true)$/i.test(s.meta.island || '');
const ISLAND_T = { ja: '島・離島', en: 'Islands', es: 'Islas' };
const REC_T = { ja: 'おすすめ', en: 'Recommended', es: 'Recomendado' };
const recBadge = s => s.rec ? `<span class="badge rec">★ ${LANGS.map(l => esc(REC_T[l])).join(' · ')}</span>` : '';
const kidsBadge = k => !k ? '' : `<span class="badge">${LANGS.map(l => esc((AUDIENCE[k] || { ja: k + '向け' })[l])).filter(Boolean).join(' · ')}</span>`;

function layout({ depth, title, body, desc = '' }) {
  const up = depth ? '../'.repeat(depth) : './';
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="stylesheet" href="${up}assets/style.css?v=${assetVer('style.css')}">
<link rel="icon" href="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><circle cx=%2250%22 cy=%2250%22 r=%2240%22 fill=%22%23d23c2f%22/></svg>">
</head>
<body>
<header class="site"><a href="${up}">${t3(site.title)}</a></header>
<main>
${body}
</main>
<footer class="site">
<p><a href="${up}about/">${t3({ ja: 'この資料の使い方', en: 'How to use', es: 'Cómo usar' })}</a></p>
<p class="small">${t3({ ja: '開館状況や入場規則は変わります。訪問前に公式サイトで最新情報を確認してください。', en: 'Opening hours and entry rules change. Check official websites before visiting.', es: 'Los horarios y normas cambian. Consulte los sitios oficiales antes de visitar.' })}</p>
<p class="small">地図出典 / Map source: 地球地図日本（国土地理院） Global Map Japan, GSI</p>
</footer>
</body>
</html>`;
}

function write(p, html) {
  const f = path.join(OUT, p);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, html);
}

// ---------- 出力 ----------
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.cpSync(path.join(ROOT, 'site'), OUT, { recursive: true });

// 地域ごとの地図画像
for (const r of regions) {
  write(`assets/maps/${r.key}.svg`, mapSvg(r.prefs, { title: r.name.en }));
  write(`assets/maps/zoom-${r.key}.svg`, zoomMapSvg(r.prefs, { title: r.name.en }));
}

const children = r => regions.filter(c => c.parent === r.key);
const topRegions = regions.filter(r => !r.parent);
const allSpots = regions.flatMap(r => r.spots);

function spotItem(s, up) {
  return `<li><a href="${up}spots/${s.region.key}/${s.slug}/"><span class="nm">${t3(s.name)}</span>${recBadge(s)}${kidsBadge(s.kids)}</a></li>`;
}

// スポットの公式サイト: front matter に「公式サイト: https://…」（複数はカンマ区切り）
const SHOPS_T = { ja: '店舗一覧', en: 'Find a branch', es: 'Buscar un local' };
const OFFICIAL_T = { ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' };
function officialLinks(s) {
  return officialButtons(metaUrls(s.meta['公式サイト'] || s.meta.website), metaUrls(s.meta['店舗一覧']));
}
function officialButtons(urls, shops = []) {
  if (!urls.length && !shops.length) return '';
  return `<p class="offsite" style="--c:#2e7d32">${urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3(OFFICIAL_T)}${urls.length > 1 ? ` <small>(${esc(u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, ''))})</small>` : ''} ↗</a>`).join('')}${shops.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3(SHOPS_T)} ↗</a>`).join('')}</p>`;
}

// 地域ページのスポット一覧。地域に「エリア:」があればエリアごとに小見出しを付ける
const OTHER_AREA = { ja: 'その他', en: 'Other', es: 'Otros' };
function spotListByArea(r, list, up) {
  const h = { ja: '観光スポット', en: 'Sightseeing spots', es: 'Lugares turísticos' }, color = areaColor[r.meta.area || regionByKey[r.parent]?.meta.area] || '#777';
  if (!r.spotAreas?.length) return foldSection({ id: 'spots', color, name: h, n: list.length }, `<ul class="spots">${list.map(s => spotItem(s, up)).join('')}</ul>`);
  const out = [];
  for (let i = 0; i <= r.spotAreas.length; i++) {
    const g = list.filter(s => s.areaIdx === i);
    if (!g.length) continue;
    const area = r.spotAreas[i] || OTHER_AREA;
    let inner = `<ul class="spots">${g.map(s => spotItem(s, up)).join('')}</ul>`;
    if (r.spotAreas[i] && r.templeAreas.includes(area.ja)) {
      const tg = g.filter(s => s.templeGroup), og = g.filter(s => !s.templeGroup);
      const sub = (label, list) => list.length ? `<h4 class="spotsub">${t3(label)}<span class="n">${list.length}</span></h4><ul class="spots">${list.map(s => spotItem(s, up)).join('')}</ul>` : '';
      inner = sub({ ja: `${area.ja}の寺院・神社`, en: `Temples & shrines of ${area.en}`, es: `Templos y santuarios de ${area.es}` }, tg)
        + sub({ ja: `${area.ja}のその他の見どころ`, en: `Other sights in ${area.en}`, es: `Otros lugares de ${area.es}` }, og);
    }
    out.push(foldSection({ id: `area${i + 1}`, color, name: area, n: g.length }, inner));
  }
  return `<section><h2>${t3(h)}</h2>${foldButtons()}${out.join('')}</section>`;
}

// テーマ別ページ（/themes/）: トップから移動（ユーザー要望 2026-12-19）。各テーマの中身を語句で検索できる。
// 検索結果から項目へ直接飛べるよう、ページ内の各項目に id を付ける（カレンダー ev-, 神社仏閣 sh-, アニメ・映画 w-）
if (calendar) calendar.months.forEach((mo, i) => mo.events.forEach((e, j) => { e._id = `ev${i + 1}-${j + 1}`; }));
if (shrines) shrines.items.forEach((it, i) => { it._id = `sh${i + 1}`; });
for (const a of [anime, miyazaki, pilgrimage, film]) if (a) a.eras.forEach((e, i) => e.works.forEach((w, j) => { w._id = `w${i + 1}-${j + 1}`; }));
const THEMES_T = { ja: 'テーマ別', en: 'By theme', es: 'Por tema' };
const placeLi = up => th => `<li><a href="${up}${th.dir}/"><img src="${up}assets/maps/${th.dir}.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(th.title)}</span><span class="cnt">${th.items.length}</span></a></li>`
// おすすめレストラン（今は京都だけ）のボックス: 地域ページとテーマ別ページで共通。件数は店の数（予算を書いた項目。エリアの紹介は数えない）
const restLi = up => c => `<li><a href="${up}restaurants/${c.key}/"><img src="${up}assets/maps/restaurant.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(c.title)}</span><span class="cnt">${c.genres.reduce((n, g) => n + g.items.filter(i => i.budget).length, 0)}</span></a></li>`;
// 並び順（ユーザー要望 2026-12-23）: 銘酒の次に「全国食べ歩き」を置く（2列表示で「全国の郷土料理」の真下）。その次におすすめレストラン。ラーメン店は食べ歩きのページの中（2027-01-01 に統合し、専用のページと入口はなくした）。検索結果の並びも同じにする
// 「- アクセス（未確認）:」と書いた行き方に添える注意（登山とテーマ別ページで共通）
const ACCESS_CHECK = { ja: '※公式サイトでは未確認です。出発前に確認してください。', en: 'Not confirmed on an official site. Check before you go.', es: 'Sin confirmar en una web oficial. Compruébelo antes de ir.' };
const isFoodTheme = th => th.dir === 'dining';
const themeLis = up => `${timeline ? `<li><a href="${up}history/"><img src="${up}assets/maps/history.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(timeline.title)}</span><span class="cnt">${timeline.eras.length}</span></a></li>` : ''}
<li><a href="${up}onsen/"><img src="${up}assets/maps/onsen.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3({ ja: '全国の有名温泉地', en: 'Famous hot springs', es: 'Zonas termales famosas' })}</span><span class="cnt">${onsen.length + allSpots.filter(s => /^(はい|yes|true)$/i.test(s.meta.onsen || '')).length}</span></a></li>
<li><a href="${up}food/"><img src="${up}assets/maps/food.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3({ ja: '全国の郷土料理', en: 'Regional Dishes of Japan', es: 'Platos regionales de Japón' })}</span><span class="cnt">${foodAreas.reduce((n, a) => n + a.items.length, 0)}</span></a></li>
${sakeAreas.some(a => a.items.length) ? `<li><a href="${up}sake/"><img src="${up}assets/maps/sake.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(readIntro('content/sake/_intro.md')?.title || SAKE_TITLE)}</span><span class="cnt">${sakeAreas.reduce((n, a) => n + a.items.length, 0)}</span></a></li>` : ''}
${placeThemes.filter(isFoodTheme).map(placeLi(up)).join('')}
${restaurants.map(restLi(up)).join('')}
${sakura && sakura.items.length ? `<li><a href="${up}sakura/"><img src="${up}assets/maps/sakura.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(sakura.title)}</span><span class="cnt">${sakura.items.length}</span></a></li>` : ''}
${koyo && koyo.items.length ? `<li><a href="${up}koyo/"><img src="${up}assets/maps/koyo.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(koyo.title)}</span><span class="cnt">${koyo.items.length}</span></a></li>` : ''}
${castles && castles.items.length ? `<li><a href="${up}castles/"><img src="${up}assets/maps/castles.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(readIntro('content/castles/_intro.md')?.title || castles.title)}</span><span class="cnt">${castles.items.length}</span></a></li>` : ''}
${ski && ski.items.length ? `<li><a href="${up}ski/"><img src="${up}assets/maps/ski.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(ski.title)}</span><span class="cnt">${ski.items.length}</span></a></li>` : ''}
${hiking && hiking.items.length ? `<li><a href="${up}hiking/"><img src="${up}assets/maps/hiking.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(hiking.title)}</span><span class="cnt">${hiking.items.length}</span></a></li>` : ''}
<li><a href="${up}islands/"><img src="${up}assets/maps/islands.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3({ ja: '日本の島々', en: 'Islands of Japan', es: 'Islas de Japón' })}</span><span class="cnt">${allSpots.filter(isIsland).length}</span></a></li>
${calendar ? `<li><a href="${up}calendar/"><img src="${up}assets/maps/calendar.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(calendar.title)}</span><span class="cnt">${calendar.months.reduce((n, m) => n + m.events.length, 0)}</span></a></li>` : ''}
${religion ? `<li><a href="${up}religion/"><img src="${up}assets/maps/religion.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(religion.title)}</span><span class="cnt">${religion.groups.reduce((n, g) => n + g.items.length, 0)}</span></a></li>` : ''}
${bwords ? `<li><a href="${up}religion/words/"><img src="${up}assets/maps/bwords.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(bwords.title)}</span><span class="cnt">${bwords.groups.reduce((n, g) => n + g.items.length, 0)}</span></a></li>` : ''}
${shrines ? `<li><a href="${up}shrines/"><img src="${up}assets/maps/shrines.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(shrines.title)}</span><span class="cnt">${shrines.items.length}</span></a></li>` : ''}
${placeThemes.filter(th => th.sacred).map(placeLi(up)).join('')}
${buildings && buildings.items.length ? `<li><a href="${up}buildings/"><img src="${up}assets/maps/buildings.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(buildings.title)}</span><span class="cnt">${buildings.items.length}</span></a></li>` : ''}
${gardens && gardens.items.length ? `<li><a href="${up}gardens/"><img src="${up}assets/maps/gardens.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(gardens.title)}</span><span class="cnt">${gardens.items.length}</span></a></li>` : ''}
${placeThemes.filter(th => !isFoodTheme(th) && !th.sacred).map(placeLi(up)).join('')}
${anime ? `<li><a href="${up}anime/"><img src="${up}assets/maps/anime.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(anime.title)}</span><span class="cnt">${anime.eras.reduce((n, e) => n + e.works.length, 0)}</span></a></li>` : ''}
${miyazaki ? `<li><a href="${up}anime/miyazaki/"><img src="${up}assets/maps/ghibli.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(miyazaki.title)}</span><span class="cnt">${miyazaki.eras.reduce((n, e) => n + e.works.length, 0)}</span></a></li>` : ''}
${pilgrimage ? `<li><a href="${up}anime/pilgrimage/"><img src="${up}assets/maps/pilgrimage.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(pilgrimage.title)}</span><span class="cnt">${pilgrimage.eras.reduce((n, e) => n + e.works.length, 0)}</span></a></li>` : ''}
${film ? `<li><a href="${up}film/"><img src="${up}assets/maps/film.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(film.title)}</span><span class="cnt">${film.eras.reduce((n, e) => n + e.works.length, 0)}</span></a></li>` : ''}
`;
// トップページ
{
  const links = {};
  for (const r of regions) {
    if (r.parent) continue;
    for (const id of r.prefs) if (!links[id]) links[id] = { href: `regions/${r.key}/`, color: areaColor[r.meta.area] };
  }
  // トップページの地域一覧は折りたたまない（ユーザー要望 2026-12-23）
  // カードが1枚だけの地方が続くところは、広い画面（iPadなど）で見出しごと2つずつ横に並べる（ユーザー要望 2026-12-31）
  const areaSecs = site.areas.map(a => {
    const rs = topRegions.filter(r => r.meta.area === a.key);
    if (!rs.length) return null;
    return { solo: rs.length === 1, html: `<section class="area"><h2 style="border-color:${a.color}">${t3(a)}</h2><ul class="regions">` +
      rs.map(r => {
        const n = r.spots.length + children(r).reduce((x, c) => x + c.spots.length, 0);
        return `<li><a href="regions/${r.key}/"><img src="assets/maps/${r.key}.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(r.name)}</span><span class="cnt">${n}</span></a></li>`;
      }).join('') + '</ul></section>' };
  }).filter(Boolean);
  const solo = i => !!areaSecs[i]?.solo;
  const areaHtml = areaSecs.map((s, i) => !solo(i) || (!solo(i - 1) && !solo(i + 1)) ? s.html
    : (solo(i - 1) ? '' : '<div class="solos">') + s.html + (solo(i + 1) ? '' : '</div>')).join('');
  // 都道府県プルダウン（地図でタップしにくい県用）
  const ROMA = 'Hokkaido,Aomori,Iwate,Miyagi,Akita,Yamagata,Fukushima,Ibaraki,Tochigi,Gunma,Saitama,Chiba,Tokyo,Kanagawa,Niigata,Toyama,Ishikawa,Fukui,Yamanashi,Nagano,Gifu,Shizuoka,Aichi,Mie,Shiga,Kyoto,Osaka,Hyogo,Nara,Wakayama,Tottori,Shimane,Okayama,Hiroshima,Yamaguchi,Tokushima,Kagawa,Ehime,Kochi,Fukuoka,Saga,Nagasaki,Kumamoto,Oita,Miyazaki,Kagoshima,Okinawa'.split(',');
  const ES = { Tokyo: 'Tokio', Kyoto: 'Kioto' };
  const prefOpts = ROMA.map((en, i) => {
    const id = String(i + 1), ja = map.prefs[id]?.ja || '';
    const label = `${ja} / ${en}${ES[en] ? ' / ' + ES[en] : ''}`;
    let rs = regions.filter(r => r.prefs.includes(id));
    rs = rs.filter(r => !rs.some(c => c.parent === r.key));
    if (!rs.length) return `<option disabled>${esc(label)}（準備中 / coming soon / próximamente）</option>`;
    return rs.map(r => `<option value="regions/${r.key}/">${esc(label)}${rs.length > 1 ? `（${esc(r.name.ja.replace(/（.*?）/g, ''))} / ${esc(r.name.en.replace(/\s*\(.*?\)/g, ''))}）` : ''}</option>`).join('');
  }).join('');
  const prefSelect = `<p class="prefsel"><label for="pref">${t3({ ja: '都道府県から選ぶ', en: 'Choose a prefecture', es: 'Elija una prefectura' })}</label>
<select id="pref" onchange="if(this.value)location.href=this.value"><option value="">— 都道府県 / Prefecture / Prefectura —</option>${prefOpts}</select></p>`;
  const body = `
<section class="search">
  <label for="q" class="sr">${t3({ ja: '検索', en: 'Search', es: 'Buscar' })}</label>
  <input id="q" type="search" placeholder="検索 / Search / Buscar" autocomplete="off">
  <label class="kids"><input type="checkbox" id="kids"> ${t3(KIDS)}</label>
  <p id="count" class="small"></p>
  <ul id="results" class="spots"></ul>
</section>
<div id="browse">
<section class="themehead"><h2>🗂️ ${t3(THEMES_T)}</h2><a class="themecard" href="themes/"><span class="ic">🧭</span><span class="nm">テーマ別に探す</span><span class="ds">温泉・名物料理・城・神社仏閣・祭り・歴史など<br><small>Explore by theme · Explorar por tema</small></span></a></section>
<section class="bigmap">${mapSvg([], { links, title: 'Japan' })}
<p class="small">${t3({ ja: '地図をタップして地域を選べます', en: 'Tap the map to choose a region', es: 'Toque el mapa para elegir una región' })}</p>
${prefSelect}</section>
${areaHtml}
</div>
<script src="assets/search.js?v=${assetVer('search.js')}" defer></script>`;
  write('index.html', layout({ depth: 0, title: `${site.title.ja} | ${site.title.en} | ${site.title.es}`, body, desc: site.title.en }));
  const index = allSpots.map(s => ({
    u: `spots/${s.region.key}/${s.slug}/`, n: s.name, k: s.kids ? 1 : 0, ...(s.rec ? { o: 1 } : {}), r: s.region.name, g: s.region.key,
    c: areaColor[s.region.meta.area || regionByKey[s.region.parent]?.meta.area] || '',
    t: [s.name.ja, s.name.en, s.name.es, s.region.name.ja, s.region.name.en, s.meta.keywords || '', s.rec ? 'おすすめ recommended recomendado' : '',
      ...Object.values(s.topics).flatMap(o => Object.values(o))].map(plain).join(' '),
  }));
  const TH = { onsen: { ja: '温泉', en: 'Hot springs', es: 'Aguas termales' }, food: { ja: '名物料理', en: 'Food', es: 'Gastronomía' }, sake: { ja: '地酒', en: 'Local drinks', es: 'Bebidas locales' } };
  for (const o of onsen) index.push({ u: `onsen/${o.slug}/`, n: o.name, k: 0, r: TH.onsen,
    t: [o.name.ja, o.name.en, o.name.es, '温泉 onsen hot spring', ...Object.values(o.topics).flatMap(x => Object.values(x))].map(plain).join(' ') });
  for (const a of foodAreas) for (const f of a.items) index.push({ u: `food/${a.key}/${f.slug}/`, n: f.name, k: 0, r: { ja: `${TH.food.ja}・${a.ja}`, en: `${TH.food.en} · ${a.en}`, es: `${TH.food.es} · ${a.es || a.en}` },
    t: [f.name.ja, f.name.en, f.name.es, a.ja, a.en, '料理 food comida', ...Object.values(f.topics).flatMap(x => Object.values(x))].map(plain).join(' ') });
  if (buildings) for (const c of buildings.items) index.push({ u: `buildings/#${c.id}`, n: c.name, k: 0, r: { ja: `建物・${c.pref}`, en: 'Architecture', es: 'Arquitectura' },
    t: [c.name.ja, c.name.en, c.name.es, c.pref, c.place?.ja || '', c.place?.en || '', c.architect?.ja || '', c.architect?.en || '', '建物 建築 建造物 architecture building arquitectura edificio', ...Object.values(c.desc)].map(plain).join(' ') });
  if (gardens) for (const c of gardens.items) index.push({ u: `gardens/#${c.id}`, n: c.name, k: 0, r: { ja: `庭園・${c.pref}`, en: 'Japanese garden', es: 'Jardín japonés' },
    t: [c.name.ja, c.name.en, c.name.es, c.pref, c.place?.ja || '', c.place?.en || '', c.maker?.ja || '', c.maker?.en || '', '庭園 日本庭園 庭 japanese garden jardín japonés', ...Object.values(c.desc)].map(plain).join(' ') });
  for (const th of placeThemes) for (const c of th.items) index.push({ u: `${th.dir}/#${c.id}`, n: c.name, k: 0, r: { ja: `${(c.kind || th.what).ja}・${c.pref}`, en: (c.kind || th.what).en, es: (c.kind || th.what).es },
    t: [c.name.ja, c.name.en, c.name.es, c.pref, c.place?.ja || '', c.place?.en || '', placeWords(th, c), ...[...placeTags(th, c), ...placeWho(th, c)].flatMap(t => [t.ja, t.en, t.es]), ...c.subs.flatMap(x => [x.name.ja, x.name.en, x.place?.ja || '', x.place?.en || '']), ...Object.values(c.desc)].map(plain).join(' ') });
  for (const a of sakeAreas) for (const f of a.items) index.push({ u: `sake/${a.key}/${f.slug}/`, n: f.name, k: 0, r: { ja: `${TH.sake.ja}・${a.ja}`, en: `${TH.sake.en} · ${a.en}`, es: `${TH.sake.es} · ${a.es || a.en}` },
    t: [f.name.ja, f.name.en, f.name.es, a.ja, a.en, '地酒 お酒 sake drinks bebidas', ...Object.values(f.topics).flatMap(x => Object.values(x))].map(plain).join(' ') });
  if (sakura) for (const c of sakura.items) index.push({ u: `sakura/#${c.id}`, n: c.name, k: 0, r: { ja: `桜・${c.pref}`, en: 'Cherry blossoms', es: 'Cerezos' },
    t: [c.name.ja, c.name.en, c.name.es, c.pref, c.city?.ja || '', c.city?.en || '', '桜 さくら 花見 cherry blossom sakura hanami cerezos', ...Object.values(c.desc)].map(plain).join(' ') });
  if (koyo) for (const c of koyo.items) index.push({ u: `koyo/#${c.id}`, n: c.name, k: 0, r: { ja: `紅葉・${c.pref}`, en: 'Autumn leaves', es: 'Hojas de otoño' },
    t: [c.name.ja, c.name.en, c.name.es, c.pref, c.city?.ja || '', c.city?.en || '', '紅葉 こうよう もみじ 紅葉狩り autumn leaves fall foliage koyo momiji otoño', ...Object.values(c.desc)].map(plain).join(' ') });
  if (castles) for (const c of castles.items) index.push({ u: `castles/#${c.id}`, n: c.name, k: 0, r: { ja: `城・${c.pref}`, en: 'Castle', es: 'Castillo' },
    t: [c.name.ja, c.name.en, c.name.es, c.alias?.ja || '', c.alias?.en || '', c.pref, '城 castle castillo', ...Object.values(c.desc)].map(plain).join(' ') });
  if (ski) for (const c of ski.items) index.push({ u: `ski/#${c.id}`, n: c.name, k: 0, r: { ja: `スキー場・${c.pref}`, en: 'Ski resort', es: 'Estación de esquí' },
    t: [c.name.ja, c.name.en, c.name.es, c.pref, c.place?.ja || '', c.place?.en || '', 'スキー場 スノーボード ski snowboard esquí', ...Object.values(c.desc)].map(plain).join(' ') });
  if (hiking) for (const c of hiking.items) index.push({ u: `hiking/#${c.id}`, n: c.name, k: 0, r: { ja: `登山・トレッキング・${c.pref}`, en: 'Hiking trail', es: 'Ruta de senderismo' },
    t: [c.name.ja, c.name.en, c.name.es, c.pref, c.place?.ja || '', c.place?.en || '', '登山 トレッキング ハイキング hiking trekking trail mountain senderismo montaña', ...Object.values(c.desc)].map(plain).join(' ') });
  write('assets/search-index.json', JSON.stringify(index));
}

// テーマ別ページ（/themes/）: テーマの一覧＋語句検索（各テーマの中身を日本語・英語・スペイン語で検索）
{
  const flat = o => typeof o === 'string' ? [o] : Array.isArray(o) ? o.flatMap(flat)
    : o && typeof o === 'object' ? Object.entries(o).filter(([k]) => !/^(links|urls|official|site|tourism|line|file|no|_id|ci|meta|region|prefs)$/.test(k)).flatMap(([, v]) => flat(v)) : [];
  const txt = (...xs) => xs.flatMap(flat).map(plain).join(' ').replace(/\s+/g, ' ');
  const T = (o, fb) => ({ ja: o?.ja || fb?.ja || '', en: o?.en || fb?.en || '', es: o?.es || o?.en || fb?.es || '' });
  const idx = [];
  const add = (theme, u, n, ...t) => idx.push({ th: theme, u, n: T(n), t: txt(n, ...t) });
  const TT = {
    onsen: { ja: '全国の有名温泉地', en: 'Famous hot springs', es: 'Zonas termales famosas' },
    food: { ja: '全国の郷土料理', en: 'Regional Dishes of Japan', es: 'Platos regionales de Japón' },
    islands: { ja: '日本の島々', en: 'Islands of Japan', es: 'Islas de Japón' },
  };
  for (const o of onsen) add(TT.onsen, `onsen/${o.slug}/`, o.name, o.topics);
  for (const a of foodAreas) for (const f of a.items) add(TT.food, `food/${a.key}/${f.slug}/`, f.name, [a.ja, a.en], f.topics);
  const sakeT = readIntro('content/sake/_intro.md')?.title || SAKE_TITLE;
  for (const a of sakeAreas) for (const f of a.items) add(sakeT, `sake/${a.key}/${f.slug}/`, f.name, [a.ja, a.en], f.topics);
  const addPlaces = ths => { for (const th of ths) for (const c of th.items) add(th.title, `${th.dir}/#${c.id}`, c.name, c.pref, c.kind && [c.kind.ja, c.kind.en, c.kind.es], PREF_ROMA[Number(c.prefs?.[0]) - 1], c.place, [...placeTags(th, c), ...placeWho(th, c)].map(t => [t.ja, t.en, t.es]), c.desc, c.hint, c.reason, c.access, c.note, placeWords(th, c)); };
  addPlaces(placeThemes.filter(isFoodTheme));
  for (const c of restaurants) c.genres.forEach((g, i) => g.items.forEach((it, j) => add(c.title, `restaurants/${c.key}/#r${i + 1}-${j + 1}`, it.name, regionByKey[c.key]?.name, g.name, it.area, it.desc)));
  if (sakura) for (const c of sakura.items) add(sakura.title, `sakura/#${c.id}`, c.name, c.pref, c.city, c.season, c.trees, c.access, SAKURA_TAGS.filter(t => c.tags.includes(t.k)).map(t => [t.ja, t.en, t.es]), c.desc, c.near.map(x => [x.name, x.desc]));
  if (koyo) for (const c of koyo.items) add(koyo.title, `koyo/#${c.id}`, c.name, c.pref, c.city, c.season, c.trees, c.access, KOYO_TAGS.filter(t => c.tags.includes(t.k)).map(t => [t.ja, t.en, t.es]), c.desc, c.near.map(x => [x.name, x.desc]));
  if (castles) { const ct = readIntro('content/castles/_intro.md')?.title || castles.title; for (const c of castles.items) add(ct, `castles/#${c.id}`, c.name, c.alias, c.pref, c.desc); }
  if (ski) for (const c of ski.items) add(ski.title, `ski/#${c.id}`, c.name, c.pref, PREF_ROMA[Number(c.prefs?.[0]) - 1], c.place, SKI_TAGS.filter(t => c.tags.includes(t.k)).map(t => [t.ja, t.en, t.es]), c.desc);
  if (hiking) for (const c of hiking.items) add(hiking.title, `hiking/#${c.id}`, c.name, c.pref, PREF_ROMA[Number(c.prefs?.[0]) - 1], c.place, [c.level, ...HIKE_TAGS.filter(t => c.tags.includes(t.k))].filter(Boolean).map(t => [t.ja, t.en, t.es]), c.desc, c.near.map(n => [n.name, n.desc]));
  for (const s of allSpots.filter(isIsland)) add(TT.islands, `spots/${s.region.key}/${s.slug}/`, s.name, s.region.name, s.meta.keywords, s.topics);
  if (calendar) for (const mo of calendar.months) for (const e of mo.events) add(calendar.title, `calendar/#${e._id}`, e.name, mo.name, e.place, e.date, e.desc);
  if (timeline) timeline.eras.forEach((e, i) => {
    const pg = eraPages.find(p => p.era === e.name.ja);
    add(timeline.title, pg ? `history/${pg.key}/` : `history/#era${i + 1}`, e.name, e.span, e.rows, pg ? [pg.title, pg.lead, pg.sections] : []);
  });
  if (religion) religion.groups.forEach((g, i) => { add(religion.title, `religion/#g${i + 1}`, g.name, g.f);
    g.items.forEach((it, j) => add(religion.title, `religion/#g${i + 1}-${j + 1}`, it.name, it.f, it.desc)); });
  if (bwords) bwords.groups.forEach((g, i) => g.items.forEach((it, j) => add(bwords.title, `religion/words/#g${i + 1}-${j + 1}`, it.name, it.yomi, it.src, it.f)));
  if (shrines) for (const it of shrines.items) add(shrines.title, `shrines/#${it._id}`, it.name, it.area, it.deity, it.desc, it.subs.map(x => [x.name, x.desc]), it.prefs.map(id => map.prefs[id]?.ja));
  addPlaces(placeThemes.filter(th => th.sacred));
  if (buildings) for (const c of buildings.items) add(buildings.title, `buildings/#${c.id}`, c.name, c.pref, PREF_ROMA[Number(c.prefs?.[0]) - 1], c.place, c.architect, c.year, BUILDING_TAGS.filter(t => c.tags.includes(t.k)).map(t => [t.ja, t.en, t.es]), c.desc, c.visit, c.access, '建築 建造物 architecture');
  if (gardens) for (const c of gardens.items) add(gardens.title, `gardens/#${c.id}`, c.name, c.pref, PREF_ROMA[Number(c.prefs?.[0]) - 1], c.place, c.maker, c.year, GARDEN_TAGS.filter(t => c.tags.includes(t.k)).map(t => [t.ja, t.en, t.es]), c.desc, c.visit, c.access, '日本庭園 japanese garden jardín japonés');
  addPlaces(placeThemes.filter(th => !isFoodTheme(th) && !th.sacred));
  for (const [a, dir] of [[anime, 'anime/'], [miyazaki, 'anime/miyazaki/'], [pilgrimage, 'anime/pilgrimage/'], [film, 'film/']]) if (a)
    for (const e of a.eras) for (const w of e.works) add(a.title, `${dir}#${w._id}`, w.name, w.year, w.type, w.studio, w.director, w.cast, w.places.map(p => [p.ja, p.en, p.es, map.prefs[p.id]?.ja, PREF_ROMA[Number(p.id) - 1]]), w.abroad, w.awards, w.desc);
  write('assets/themes-index.json', JSON.stringify(idx));
  write('assets/maps/themes.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><rect x="8" y="8" width="21" height="21" rx="4" fill="#d23c2f"/><rect x="35" y="8" width="21" height="21" rx="4" fill="#f9a825"/><rect x="8" y="35" width="21" height="21" rx="4" fill="#1e88e5"/><rect x="35" y="35" width="21" height="21" rx="4" fill="#43a047"/></svg>');
  const ph = '語句で検索 · Search themes · Buscar';
  write('themes/index.html', layout({ depth: 1, title: `${THEMES_T.ja} | ${THEMES_T.en} | ${THEMES_T.es}`, desc: THEMES_T.en, body: `<nav class="crumbs"><a href="../">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a></nav>
<h1>${t3(THEMES_T)}</h1>
<section class="search">
  <label for="tq" class="sr">${t3({ ja: '検索', en: 'Search', es: 'Buscar' })}</label>
  <input id="tq" type="search" placeholder="${ph}" autocomplete="off">
  <p class="small">${t3({ ja: '例: 雪、ラーメン、桜、源氏、宮崎', en: 'e.g. snow, ramen, cherry blossoms, samurai', es: 'p. ej. nieve, ramen, cerezos, samurái' })}</p>
  <p id="tcount" class="small"></p>
  <ul id="results" class="spots"></ul>
</section>
<section id="tbrowse"><ul class="regions themes">
${themeLis('../')}</ul></section>
<script src="../assets/themes.js?v=${assetVer('themes.js')}" defer></script>` }));
}

// 地域ページ
for (const r of regions) {
  const parent = r.parent ? regionByKey[r.parent] : null;
  const up = parent ? '../../' : '../../';
  const crumbs = `<nav class="crumbs"><a href="${up}">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a>${parent ? ` › <a href="${up}regions/${parent.key}/">${esc(parent.name.ja)}</a>` : ''}</nav>`;
  const subs = children(r);
  const body = `${crumbs}
<div class="head"><img class="minimap" src="${up}assets/maps/zoom-${r.key}.svg" alt="${esc(r.name.en)} map" width="120" height="120">
<h1>${t3(r.name)}</h1></div>
${topicSection(T.theme, r.topics.theme)}
${courseBy[r.key] || restBy[r.key] ? `<section><ul class="regions themes pair">${courseBy[r.key] ? `<li><a href="${up}courses/${r.key}/"><img src="${up}assets/maps/course.svg" alt="" width="64" height="64"><span class="nm">${t3(courseBy[r.key].title)}</span><span class="cnt">${courseBy[r.key].sections.reduce((n, s) => n + s.days.length, 0)}</span></a></li>` : ''}${restBy[r.key] ? restLi(up)(restBy[r.key]) : ''}</ul></section>` : ''}
${subs.length ? `<section><ul class="regions">${subs.map(c => `<li><a href="${up}regions/${c.key}/"><img src="${up}assets/maps/${c.key}.svg" alt="" width="64" height="64"><span class="nm">${t3(c.name)}</span><span class="cnt">${c.spots.length}</span></a></li>`).join('')}</ul></section>` : ''}
${r.spots.some(s => !isIsland(s)) ? spotListByArea(r, r.spots.filter(s => !isIsland(s)), up) : ''}
${r.spots.some(isIsland) ? foldSection({ id: 'islands', color: areaColor[r.meta.area || parent?.meta.area] || '#777', name: ISLAND_T, n: r.spots.filter(isIsland).length }, `<ul class="spots">${r.spots.filter(isIsland).map(s => spotItem(s, up)).join('')}</ul>`) : ''}
${topicSection(T.origins, r.topics.origins)}
${topicSection(T.notes, r.topics.notes)}
${extraSections(r.extra)}
${FOLD_JS}`;
  write(`regions/${r.key}/index.html`, layout({ depth: 2, title: `${r.name.ja} | ${r.name.en} | ${r.name.es}`, body, desc: plain(r.topics.theme?.en || '') }));
}

// スポットページ
// 関連スポット: front matter に「関連: kochi/yosakoi」（複数はカンマ区切り）で、ページの下に「関連スポット」のリンクを出す
// 温泉ページは「onsen/unzen-onsen」のように onsen/ で始めて書く。温泉ページの front matter にも「関連:」を書ける
const spotByKey = Object.fromEntries(regions.flatMap(r => r.spots.map(s => [`${r.key}/${s.slug}`, s])));
const onsenByKey = Object.fromEntries(onsen.map(o => [`onsen/${o.slug}`, o]));
function relatedSpots(s, file, up) {
  const keys = String(s.meta['関連'] || '').split(/[,、，]\s*/).map(x => x.trim()).filter(Boolean);
  const list = keys.map(k => {
    const t = spotByKey[k];
    if (t) return spotItem(t, up);
    const o = onsenByKey[k];
    if (o) return `<li><a href="${up}${k}/"><span class="nm">♨ ${t3(o.name)}</span></a></li>`;
    errors.push(`${file}: 関連のリンク先「${k}」の観光スポット・温泉が見つかりません（「地域の記号/ファイル名」または「onsen/ファイル名」で書いてください）。`);
    return '';
  }).filter(Boolean);
  if (!list.length) return '';
  return `<section><h2>${t3({ ja: '関連スポット', en: 'Related spots', es: 'Lugares relacionados' })}</h2><ul class="spots">${list.join('')}</ul></section>`;
}
for (const r of regions) {
  r.spots.forEach((s, i) => {
    const up = '../../../';
    const parent = r.parent ? regionByKey[r.parent] : null;
    const prev = r.spots[i - 1], next = r.spots[i + 1];
    const body = `<nav class="crumbs"><a href="${up}">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a>${parent ? ` › <a href="${up}regions/${parent.key}/">${esc(parent.name.ja)}</a>` : ''} › <a href="${up}regions/${r.key}/">${esc(r.name.ja)}</a></nav>
<div class="head"><a href="${up}regions/${r.key}/"><img class="minimap" src="${up}assets/maps/zoom-${r.key}.svg" alt="${esc(r.name.en)} map" width="120" height="120"></a>
<h1>${t3(s.name)}</h1>
<p class="region">${t3(r.name)}</p>${recBadge(s)}${kidsBadge(s.kids)}</div>
${officialLinks(s)}
${skiLinked.has(`${r.key}/${s.slug}`) ? `<p class="animelinks"><a class="btn" href="${up}ski/">⛷ ${t3(ski.title)} →</a></p>` : ''}
${hikingLinked.has(`${r.key}/${s.slug}`) ? `<p class="animelinks"><a class="btn" href="${up}hiking/">🥾 ${t3(hiking.title)} →</a></p>` : ''}
${shrineLinked.has(`${r.key}/${s.slug}`) ? `<p class="animelinks"><a class="btn shr" href="${up}shrines/">⛩ ${t3(shrines.title)} →</a></p>` : ''}
${buildingLinked.has(`${r.key}/${s.slug}`) ? `<p class="animelinks"><a class="btn" href="${up}buildings/">🏛 ${t3(buildings.title)} →</a></p>` : ''}
${gardenLinked.has(`${r.key}/${s.slug}`) ? `<p class="animelinks"><a class="btn" href="${up}gardens/">🪨 ${t3(gardens.title)} →</a></p>` : ''}
${placeThemes.filter(th => th.linked.has(`${r.key}/${s.slug}`)).map(th => `<p class="animelinks"><a class="btn" href="${up}${th.dir}/">${th.emoji} ${t3(th.title)} →</a></p>`).join('')}
${sakuraLinked.has(`${r.key}/${s.slug}`) ? `<p class="animelinks"><a class="btn skr" href="${up}sakura/">🌸 ${t3(sakura.title)} →</a></p>` : ''}
${koyoLinked.has(`${r.key}/${s.slug}`) ? `<p class="animelinks"><a class="btn kyo" href="${up}koyo/">🍁 ${t3(koyo.title)} →</a></p>` : ''}
${topicSection(T.sights, s.topics.sights)}
${topicSection(T.hist, s.topics.hist)}
${topicSection(T.pts, s.topics.pts)}
${extraSections(s.extra)}
${relatedSpots(s, `content/spots/${r.key}/${s.slug}.md`, up)}
<nav class="pager">${prev ? `<a href="../${prev.slug}/">‹ ${esc(prev.name.ja)}</a>` : '<span></span>'}${next ? `<a href="../${next.slug}/">${esc(next.name.ja)} ›</a>` : '<span></span>'}</nav>`;
    write(`spots/${r.key}/${s.slug}/index.html`, layout({ depth: 3, title: `${s.name.ja} | ${s.name.en} | ${s.name.es}`, body, desc: plain(s.topics.hist?.en || '').slice(0, 150) }));
  });
}

// 地域ボタン（カレンダー・温泉・名物料理で共通）: data/site.json の foodAreas を短い名前と地方の色で
const AREA_COLOR = { hokkaido: 'hokkaido-tohoku', tohoku: 'hokkaido-tohoku', kanto: 'kanto', koshinetsu: 'koshinetsu', hokuriku: 'hokuriku', tokai: 'tokai', kinki: 'kansai', chugoku: 'chugoku-shikoku', shikoku: 'chugoku-shikoku', kyushu: 'kyushu', okinawa: 'kyushu' };
const btnAreas = (site.foodAreas || []).map(f => ({ key: f.key, ja: f.ja.replace(/（.*$/, '').replace(/地方$/, ''), en: f.en.replace(/\s*\(.*$/, '').replace(/ Region$/, ''), es: (f.es || f.en).replace(/\s*\(.*$/, '').replace(/^Región de /, ''), prefs: f.prefectures, color: (site.areas.find(a => a.key === AREA_COLOR[f.key]) || {}).color || '#777' }));
const regionButton = (k, name, color, n, pressed) => `<button type="button" data-r="${k}" style="--c:${color}"${n ? '' : ' disabled'} aria-pressed="${pressed ? 'true' : 'false'}"><b>${esc(name.ja)}</b><small>${esc(name.en)}${name.es !== name.en ? ' / ' + esc(name.es) : ''}</small><i>${n}</i></button>`;
// 一覧ページの地域フィルタ（温泉・名物料理）: groups = [{key, items}]、各 section に data-r="key" を付け、.rlist で囲む
const regionFilterNav = groups => { const n = k => (groups.find(g => g.key === k) || { items: [] }).items.length; const total = groups.reduce((t, g) => t + g.items.length, 0); return `<div class="calfilter"><p class="cfh">${t3({ ja: '地域で絞り込む', en: 'Filter by region', es: 'Filtrar por región' })}</p><div class="regnav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', total, true)}${[...groups.filter(g => g.key === 'national'), ...btnAreas].map(b => regionButton(b.key, b, b.color, n(b.key), false)).join('')}${n('other') ? regionButton('other', { ja: 'その他', en: 'Other', es: 'Otros' }, '#777', n('other'), false) : ''}</div></div>`; };
const FILM_FILTER_JS = `<script>(function(){var bs=document.querySelectorAll('.regnav button'),none=document.querySelector('.cfnone');function go(r,push){var any=false;bs.forEach(function(b){b.setAttribute('aria-pressed',b.dataset.r===r?'true':'false');});document.querySelectorAll('section.era').forEach(function(sec){var n=0;sec.querySelectorAll('article.ev[data-k]').forEach(function(a){var ok=r==='all'||(' '+a.dataset.k+' ').indexOf(' '+r+' ')>=0;a.hidden=!ok;if(ok)n++;});sec.querySelectorAll('.prefg').forEach(function(g){var m=g.querySelectorAll('article.ev:not([hidden])').length;g.hidden=!m;var c=g.querySelector('.prefn');if(c)c.textContent=m;var j=sec.querySelector('.prefnav a[href="#'+g.id+'"]');if(j)j.hidden=!m;});sec.hidden=!n;var l=document.querySelector('.eranav a[href="#'+sec.id+'"]');if(l)l.classList.toggle('off',!n);if(n)any=true;});if(none)none.hidden=any;if(push){var u=new URL(location.href);if(r==='all')u.searchParams.delete('g');else u.searchParams.set('g',r);history.replaceState(null,'',u);}}bs.forEach(function(b){b.addEventListener('click',function(){go(b.dataset.r,true);});});var r0=new URLSearchParams(location.search).get('g');if(r0&&document.querySelector('.regnav button[data-r="'+r0+'"]'))go(r0,false);})();</script>`;
// 地域・種類・客層を組み合わせて絞り込む（.regnav に data-g="a|k|w"、各 article の data-k に当てはまる記号）。件数は、ほかの2つの選択に合わせて変わる
const CROSS_FILTER_JS = `<script>(function(){var ns=[].slice.call(document.querySelectorAll('.regnav[data-g]')),st={},none=document.querySelector('.cfnone'),as=[].slice.call(document.querySelectorAll('article.ev[data-k]'));ns.forEach(function(n){st[n.dataset.g]='all';});function hit(a,g,v){for(var x in st){var r=x===g?v:st[x];if(r!=='all'&&(' '+a.dataset.k+' ').indexOf(' '+r+' ')<0)return false;}return true;}function go(push){ns.forEach(function(n){var g=n.dataset.g;n.querySelectorAll('button').forEach(function(b){var r=b.dataset.r,c=as.filter(function(a){return hit(a,g,r);}).length;b.setAttribute('aria-pressed',r===st[g]?'true':'false');b.querySelector('i').textContent=c;b.disabled=!c&&r!==st[g]&&r!=='all';});});as.forEach(function(a){a.hidden=!hit(a);});var any=false;document.querySelectorAll('section.era').forEach(function(sec){var n=sec.querySelectorAll('article.ev:not([hidden])').length;sec.querySelectorAll('.prefg').forEach(function(p){var m=p.querySelectorAll('article.ev:not([hidden])').length,c=p.querySelector('.prefn'),j=sec.querySelector('.prefnav a[href="#'+p.id+'"]');p.hidden=!m;if(c)c.textContent=m;if(j)j.hidden=!m;});sec.hidden=!n;if(n)any=true;});if(none)none.hidden=any;document.querySelectorAll('.fgrp').forEach(function(f){f.hidden=![].some.call(f.querySelectorAll('button'),function(b){return b.dataset.r!=='all'&&!b.disabled;});if(f.dataset.d&&(st.d===f.dataset.d||f.querySelector('button[aria-pressed="true"]:not([data-r="all"])')))f.open=true;});if(push){var u=new URL(location.href);for(var x in st)st[x]==='all'?u.searchParams.delete(x):u.searchParams.set(x,st[x]);history.replaceState(null,'',u);}}ns.forEach(function(n){n.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;var g=n.dataset.g;st[g]=st[g]===b.dataset.r?'all':b.dataset.r;go(true);},true);});var q=new URLSearchParams(location.search);ns.forEach(function(n){var v=q.get(n.dataset.g);if(v&&[].some.call(n.querySelectorAll('button'),function(b){return b.dataset.r===v;}))st[n.dataset.g]=v;});go(false);})();</script>`;
const SECT_FILTER_JS = `<script>(function(){var bs=document.querySelectorAll('.sectfilter button');function go(k,push){bs.forEach(function(b){b.setAttribute('aria-pressed',b.dataset.r===k?'true':'false');});var all=k==='all',gid=all?'':k.split('-')[0];document.querySelectorAll('section.relg').forEach(function(sec){var on=all||sec.id===gid;sec.hidden=!on;var l=document.querySelector('.eranav a[href="#'+sec.id+'"]');if(l)l.classList.toggle('off',!on);if(!on)return;sec.querySelector('.gabout').hidden=!all;sec.querySelectorAll('article.ev').forEach(function(a){a.hidden=!(all||a.id===k);if(!all&&a.id===k)a.querySelector('details.wfold').open=true;});});if(push){var u=new URL(location.href);if(all)u.searchParams.delete('s');else u.searchParams.set('s',k);u.hash='';history.replaceState(null,'',u);}}bs.forEach(function(b){b.addEventListener('click',function(){go(b.dataset.r,true);});});var k0=new URLSearchParams(location.search).get('s');if(k0&&document.querySelector('.sectfilter button[data-r="'+k0+'"]'))go(k0,false);})();</script>`;
const REGION_FILTER_JS = "<script>(function(){var bs=document.querySelectorAll('.regnav button');function go(r,push){bs.forEach(function(b){b.setAttribute('aria-pressed',b.dataset.r===r?'true':'false');});document.querySelectorAll('.rlist section').forEach(function(sec){sec.hidden=!(r==='all'||sec.dataset.r===r);});if(push){var u=new URL(location.href);if(r==='all')u.searchParams.delete('r');else u.searchParams.set('r',r);history.replaceState(null,'',u);}}function jump(){var s=document.querySelector('.rlist section:not([hidden])');if(!s)return;var d=s.querySelector('details.fold');if(d)d.open=true;s.scrollIntoView({behavior:'smooth',block:'start'});}bs.forEach(function(b){b.addEventListener('click',function(){go(b.dataset.r,true);if(b.dataset.r!=='all')jump();});});var r0=new URLSearchParams(location.search).get('r');if(r0&&document.querySelector('.regnav button[data-r=\"'+r0+'\"]'))go(r0,false);})();</script>";

// 県の選択欄: 絞り込みで隠れている県なら「すべて」に戻してから移動する
const PREF_JUMP_JS = `<script>(function(){var s=document.getElementById('prefjump');if(!s)return;s.addEventListener('change',function(){var g=s.value&&document.getElementById(s.value);if(!g)return;if(g.hidden||g.closest('section').hidden)document.querySelectorAll('.regnav button[data-r="all"]').forEach(function(b){b.click();});var d=g.closest('details');if(d)d.open=true;g.scrollIntoView({block:'start'});s.value='';});})();</script>`;
// 都道府県ごとの見出しと「県へ移動」（桜・紅葉・スキー場・登山・建物・庭園・名物料理・銘酒・神社仏閣・離島・城・アニメの聖地で共通）
const prefShort = id => Object.keys(prefByName).filter(n => prefByName[n] === id).sort((a, b) => a.length - b.length)[0];
const prefName = c => {
  const rm = PREF_ROMA[Number(c.prefs[0]) - 1] || '', hk = c.pref === '北海道', ES = { Tokyo: 'Tokio', Kyoto: 'Kioto' };
  return { ja: c.pref + (hk ? '' : c.pref === '東京' ? '都' : /^(京都|大阪)$/.test(c.pref) ? '府' : '県'), en: hk ? rm : `${rm} Prefecture`, es: hk ? rm : `Prefectura de ${ES[rm] || rm}`, short: { ja: c.pref, en: rm, es: ES[rm] || rm } };
};
// 地域の中を都道府県ごとにまとめる（items は県コード順に並んでいる）。もともと県が1つの地域（北海道・沖縄）は見出しを省く
const PREF_NONE = { ja: '地域全体', en: 'Whole region', es: 'Toda la región' }; // 県の指定がないもの
const prefGroups = a => {
  const gs = [];
  for (const c of a.items) {
    const id = c.prefs[0] ? `pref-${c.prefs[0]}` : `pref-none-${a.key}`;
    let g = gs.find(g => g.id === id);
    if (!g) gs.push(g = { id, name: c.prefs[0] ? prefName(c) : { ...PREF_NONE, short: PREF_NONE }, items: [] });
    g.items.push(c);
  }
  return gs;
};
const prefText = n => `${n.short.ja} ${n.short.en}${n.short.es !== n.short.en ? ` / ${n.short.es}` : ''}`;
const prefJump = areas => `<p class="cfh" style="margin-top:10px"><label for="prefjump">${t3({ ja: '県へ移動', en: 'Go to a prefecture', es: 'Ir a una prefectura' })}</label></p><select id="prefjump" class="prefjump"><option value="">都道府県を選ぶ / Choose / Elegir</option>${areas.map(a => `<optgroup label="${esc(`${a.ja} / ${a.en}`)}">${prefGroups(a).map(g => `<option value="${g.id}">${esc(prefText(g.name))} (${g.items.length})</option>`).join('')}</optgroup>`).join('')}</select>`;
// ul: カードではなくリンクの一覧（li）で出す。data-r は地域ボタン（REGION_FILTER_JS など）用
// cards: 県ごとの中身をまとめて作る関数（items, 県の表示名）。神社仏閣のエリアの枠で使う
// up: サイトの一番上までの道（ページが2段目にあるときは '../../'）
// fold: 地域ごとに折りたためるようにする（FOLD_JS と foldButtons を一緒に使う）
const prefSections = (areas, card, { ul, fold, cards, up = '../' } = {}) => areas.map(a => {
  const gs = prefGroups(a), many = a.prefs.length > 1, ba = btnAreas.find(b => b.key === a.key) || a;
  return `<section class="era month relg" id="${a.key}" data-r="${a.key}" style="--c:${ba.color || '#777'}">${fold ? '<details class="fold"><summary class="erahead">' : '<div class="erahead">'}<h2 class="withmap"><img src="${up}assets/maps/food-${a.map || a.key}.svg" alt="" width="48" height="48" loading="lazy">${fold ? foldText(ba) : t3(a)}</h2>${fold ? `<span class="foldn"><b>${a.count ?? a.items.length}</b>件</span></summary>` : '</div>'}
<div class="events">${gs.length > 1 ? `<nav class="prefnav" aria-label="${esc(a.ja)}の都道府県">${gs.map(g => `<a href="#${g.id}"><b>${esc(g.name.short.ja)}</b> <small>${esc(g.name.short.en)}</small></a>`).join('')}</nav>` : ''}${gs.map(g => `<div class="prefg" id="${g.id}">${many ? `<h3 class="prefh">${t3(g.name)}<i class="prefn">${g.items.length}</i></h3>` : ''}${ul ? `<ul class="spots">${g.items.map(c => card(c, a)).join('')}</ul>` : cards ? cards(g.items, g.name) : g.items.map(card).join('')}</div>`).join('')}</div>${fold ? '</details>' : ''}</section>`;
}).join('');

// 温泉ページ
{
  const onsenSpots = allSpots.filter(s => /^(はい|yes|true)$/i.test(s.meta.onsen || ''));
  const intro = readIntro('content/onsen/_intro.md');
  const allP = [...new Set(onsen.flatMap(o => o.prefs))];
  write('assets/maps/onsen.svg', mapSvg(allP, { title: 'Onsen', marker: false }));
  for (const o of onsen) { write(`assets/maps/onsen-${o.slug}.svg`, mapSvg(o.prefs, { title: o.name.en })); write(`assets/maps/zoom-onsen-${o.slug}.svg`, zoomMapSvg(o.prefs, { title: o.name.en })); }
  // 地域別にまとめる（地域は「名物料理」と同じ data/site.json の foodAreas。温泉の prefectures の最初の県で決まる）
  const onsenLi = x => x.region
    ? `<li><a href="../spots/${x.region.key}/${x.slug}/"><img src="../assets/maps/${x.region.key}.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(x.name)}</span></a></li>`
    : `<li><a href="${x.slug}/"><img src="../assets/maps/onsen-${x.slug}.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(x.name)}</span></a></li>`;
  const areaOfPref = id => foodAreas.find(a => a.prefs.includes(id));
  const onsenGroups = foodAreas.map(a => ({ key: a.key, ja: a.ja, en: a.en, es: a.es, prefs: a.prefs, items: [] }));
  const other = { key: 'other', ja: 'その他', en: 'Other', es: 'Otros', prefs: [], items: [] };
  for (const x of [...onsen, ...onsenSpots]) {
    const a = areaOfPref((x.prefs || x.region.prefs || [])[0]);
    (a ? onsenGroups.find(g => g.key === a.key) : other).items.push({ ...x, prefs: [(x.prefs || x.region.prefs || [])[0]].filter(Boolean) });
  }
  // 地域の中は都道府県順（北から南、JISコード順）。同じ県の中は order 順のまま
  const prefNo = x => Number(x.prefs[0]) || 99;
  for (const g of [...onsenGroups, other]) { g.items.sort((p, q) => prefNo(p) - prefNo(q)); g.items.forEach(x => { x.pref = x.prefs[0] ? prefShort(x.prefs[0]) : ''; }); }
  if (other.items.length) onsenGroups.push(other);
  for (let i = onsenGroups.length - 1; i >= 0; i--) if (!onsenGroups[i].items.length) onsenGroups.splice(i, 1);
  const home = t3({ ja: 'トップ', en: 'Home', es: 'Inicio' });
  const title = intro?.title || { ja: '全国の有名温泉地', en: 'Famous Hot-Spring Areas', es: 'Zonas termales' };
  write('onsen/index.html', layout({ depth: 1, title: `${title.ja} | ${title.en} | ${title.es}`, body: `<nav class="crumbs"><a href="../">${home}</a></nav>
<div class="head"><img class="minimap" src="../assets/maps/onsen.svg" alt="" width="120" height="120"><h1>${t3(title)}</h1></div>
${regionFilterNav(onsenGroups).replace(/<\/div>$/, `${prefJump(onsenGroups)}</div>`)}
${intro ? `<section class="topic">${langBlocks(intro.body)}</section>` : ''}
${foldButtons()}
<div class="rlist">${prefSections(onsenGroups, null, { fold: true, cards: xs => `<ul class="regions">${xs.map(onsenLi).join('')}</ul>` })}</div>
${REGION_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}` }));
  onsen.forEach((o, i) => {
    const prev = onsen[i - 1], next = onsen[i + 1];
    write(`onsen/${o.slug}/index.html`, layout({ depth: 2, title: `${o.name.ja} | ${o.name.en} | ${o.name.es}`, desc: plain(o.topics.hist?.en || '').slice(0, 150), body: `<nav class="crumbs"><a href="../../">${home}</a> › <a href="../">${esc(title.ja)}</a></nav>
<div class="head"><img class="minimap" src="../../assets/maps/zoom-onsen-${o.slug}.svg" alt="" width="120" height="120"><h1>${t3(o.name)}</h1></div>
${officialLinks(o)}
${topicSection(T.sights, o.topics.sights)}${topicSection(T.hist, o.topics.hist)}${topicSection(T.pts, o.topics.pts)}${extraSections(o.extra)}
${relatedSpots(o, `content/onsen/${o.slug}.md`, '../../')}
<nav class="pager">${prev ? `<a href="../${prev.slug}/">‹ ${esc(prev.name.ja)}</a>` : '<span></span>'}${next ? `<a href="../${next.slug}/">${esc(next.name.ja)} ›</a>` : '<span></span>'}</nav>` }));
  });
}


// 「旧URL: food/kanto/xxx」: 引っこし前の住所に来た人を、今のページ（to はサイトの一番上からの道）へ送る
const movedPage = (old, to, name) => {
  const o = old.replace(/^\/+|\/+$/g, ''), href = '../'.repeat(o.split('/').length) + to;
  write(`${o}/index.html`, `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(name.ja)}</title><meta http-equiv="refresh" content="0; url=${href}"></head><body><p><a href="${href}">${esc(name.ja)} / ${esc(name.en)} →</a></p>${to.includes('#') ? '' : `<script>location.replace(${JSON.stringify(href)}+location.hash)</script>`}</body></html>`);
};

// 名物料理ページ・全国の銘酒ページ（同じ作り）
const areaThemePage = ({ dir, areas, defTitle, icon }) => {
  const intro = readIntro(`content/${dir}/_intro.md`);
  const home = t3({ ja: 'トップ', en: 'Home', es: 'Inicio' });
  const title = intro?.title || defTitle;
  write(`assets/maps/${dir}.svg`, mapSvg([], { title: icon, fillAll: true }));
  if (dir === 'food') for (const a of areas) write(`assets/maps/food-${a.map || a.key}.svg`, mapSvg(a.prefs, { title: a.en }));
  const foodNav = regionFilterNav(areas);
  const li = (a, f) => `<li><a href="${a.key}/${f.slug}/"><span class="nm">${t3(f.name)}</span></a></li>`;
  // 地域の中を都道府県の見出しで分ける。県をまたぐものは、書いた県それぞれに1件ずつ出す（地域の件数 count では1件と数える）
  const prefAreas = areas.filter(a => a.items.length).map(a => ({ ...a, count: a.items.length, items: a.items.flatMap(f => (f.prefs.length ? f.prefs : [null]).map(id => ({ ...f, prefs: id ? [id] : [], pref: id ? prefShort(id) : '', prefNo: Number(id) || 99 }))).sort((p, q) => p.prefNo - q.prefNo || p.order - q.order) }));
  const list = prefSections(prefAreas, (f, a) => li(a, f), { ul: true, fold: true });
  write(`${dir}/index.html`, layout({ depth: 1, title: `${title.ja} | ${title.en} | ${title.es}`, body: `<nav class="crumbs"><a href="../">${home}</a></nav>
<h1>${t3(title)}</h1>
${foodNav.replace(/<\/div>$/, `${prefJump(prefAreas)}</div>`)}
${intro ? `<section class="topic">${langBlocks(intro.body)}</section>` : ''}
${dir === 'food' ? placeThemes.filter(isFoodTheme).map(th => `<p class="animelinks"><a class="btn" href="../${th.dir}/">${th.emoji} ${t3(th.title)} →</a></p>`).join('') : ''}
${foldButtons()}
<div class="rlist">${list}</div>
${REGION_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}` }));
  for (const a of areas) a.items.forEach((f, i) => {
    const prev = a.items[i - 1], next = a.items[i + 1];
    for (const old of metaUrls(f.meta['旧URL'])) movedPage(old, `${dir}/${a.key}/${f.slug}/`, f.name);
    write(`${dir}/${a.key}/${f.slug}/index.html`, layout({ depth: 3, title: `${f.name.ja} | ${f.name.en} | ${f.name.es}`, desc: plain(f.topics.origin?.en || '').slice(0, 150), body: `<nav class="crumbs"><a href="../../../">${home}</a> › <a href="../../">${esc(title.ja)}</a> › ${esc(a.ja)}</nav>
<div class="head"><img class="minimap" src="../../../assets/maps/food-${a.map || a.key}.svg" alt="" width="120" height="120"><h1>${t3(f.name)}</h1><p class="region">${t3(a)}</p></div>
${officialLinks(f)}
${topicSection(T.sights, f.topics.sights)}${topicSection(T.origin, f.topics.origin)}${topicSection(T.cautions, f.topics.cautions)}${topicSection(T.hist, f.topics.hist)}${topicSection(T.pts, f.topics.pts)}${extraSections(f.extra)}
<nav class="pager">${prev ? `<a href="../${prev.slug}/">‹ ${esc(prev.name.ja)}</a>` : '<span></span>'}${next ? `<a href="../${next.slug}/">${esc(next.name.ja)} ›</a>` : '<span></span>'}</nav>` }));
  });
};

areaThemePage({ dir: 'food', areas: foodAreas, defTitle: { ja: '全国の郷土料理', en: 'Regional Dishes of Japan', es: 'Platos regionales de Japón' }, icon: 'Food' });
if (sakeAreas.some(a => a.items.length)) areaThemePage({ dir: 'sake', areas: sakeAreas, defTitle: SAKE_TITLE, icon: 'Sake' });

// 桜・紅葉の名所ページ（content/<key>/<key>.md）
// noRepeat: 同じ周辺観光は、ページの並び順で最初の名所にだけ出す（ユーザー要望）
function seasonalPage({ key, data, areas: allAreas, tags, icon, treesLabel, noRepeat }) {
  write(`assets/maps/${key}.svg`, icon);
  const intro = readIntro(`content/${key}/_intro.md`);
  const title = intro?.title || data.title;
  const file = `content/${key}/${key}.md`;
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const onsenBy = Object.fromEntries(onsen.map(o => [`onsen/${o.slug}`, o]));
  const para = o => LANGS.filter(l => o[l]).map(l => `<p class="l-${l}" lang="${l}">${inline(o[l])}</p>`).join('');
  const tag = t => `<em class="tag" style="background:${t.color}" title="${esc(t.en + ' / ' + t.es)}">${esc(t.ja)}</em>`;
  const row = (label, v) => v ? `<dt>${t3(label)}</dt><dd>${t3(v)}</dd>` : '';
  const areas = allAreas.filter(a => a.items.length);
  const cnt = k => data.items.filter(c => c.area === k || c.tags.includes(k)).length;
  const place = c => {
    const p = prefName(c);
    return c.city ? { ja: `${p.ja} ${c.city.ja}`, en: `${c.city.en}, ${p.en}`, es: `${c.city.es}, ${p.es}` } : p;
  };
  const seen = new Set();
  const nearLi = (c, x) => {
    const s = x.link && (spotBy[x.link] || onsenBy[x.link]);
    if (x.link && !s) errors.push(`${file} ${x.line}行目（${c.name.ja}）: 周辺のリンク先「${x.link}」のページが見つかりません。`);
    const href = spotBy[x.link] ? `../spots/${x.link}/` : `../${x.link}/`;
    const nm = x.name || s?.name;
    if (!nm) return '';
    if (noRepeat) {
      const ids = [x.link, nm.ja].filter(Boolean);
      if (ids.some(k => seen.has(k))) return '';
      ids.forEach(k => seen.add(k));
    }
    return `<li>${s ? `<a href="${href}">${t3(nm)}</a>` : `<b>${t3(nm)}</b>`}<div class="nd">${para(x.desc)}</div></li>`;
  };
  const card = c => {
    const links = c.links.map(k => { const s = spotBy[k]; if (!s) { errors.push(`${file} ${c.line}行目（${c.name.ja}）: リンク先「${k}」の観光スポットが見つかりません。`); return ''; } return `<a href="../spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean);
    const dl = row({ ja: '場所', en: 'Location', es: 'Ubicación' }, place(c)) + row({ ja: '見頃（例年の目安）', en: 'Usual peak', es: 'Mejor época habitual' }, c.season) + row(treesLabel, c.trees) + row({ ja: '行き方', en: 'Access', es: 'Cómo llegar' }, c.access);
    const near = c.near.map(x => nearLi(c, x)).join('');
    return `<article class="ev rel pl" id="${c.id}" data-k="${c.area} ${c.tags.join(' ')}">${itemFold(`<h3>${t3(c.name)}</h3>${infoLine('📍', c.city)}${infoLine(key === 'sakura' ? '🌸' : '🍁', c.season)}${c.tags.length ? `<p class="tags">${tags.filter(t => c.tags.includes(t.k)).map(tag).join('')}</p>` : ''}`, `<dl class="rdl">${dl}</dl><div class="evd">${para(c.desc)}</div>${c.urls.length ? `<p class="offsite">${c.urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3({ ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' })} ↗</a>`).join('')}</p>` : ''}${links.length ? `<p class="evlinks">→ ${links.join(' / ')}</p>` : ''}${near ? `<div class="near"><h4>${t3({ ja: '周辺観光', en: 'Nearby sights', es: 'Qué ver cerca' })}</h4><ul>${near}</ul></div>` : ''}`)}</article>`;
  };
  const nav = `<div class="calfilter"><p class="cfh">${t3({ ja: '地域で絞り込む', en: 'Filter by region', es: 'Filtrar por región' })}</p><div class="regnav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', data.items.length, true)}${btnAreas.map(b => regionButton(b.key, b, b.color, cnt(b.key), false)).join('')}</div>
${prefJump(areas)}<p class="cfh" style="margin-top:10px">${t3({ ja: '種類で絞り込む', en: 'Filter by type', es: 'Filtrar por tipo' })}</p><div class="regnav">${tags.map(t => regionButton(t.k, t, t.color, cnt(t.k), false)).join('')}</div><p class="cfnone small" hidden>${t3({ ja: '該当する名所はありません', en: 'No matching spots', es: 'No hay resultados' })}</p></div>`;
  const secs = prefSections(areas, card, { fold: true });
  write(`${key}/index.html`, layout({ depth: 1, title: `${title.ja} | ${title.en} | ${title.es}`, desc: title.en, body: `<nav class="crumbs"><a href="../">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a></nav>
<div class="head"><img class="minimap" src="../assets/maps/${key}.svg" alt="" width="120" height="120"><h1>${t3(title)}</h1></div>
${nav}
${intro ? `<section class="topic">${langBlocks(intro.body)}</section>` : ''}
${foldButtons()}
${secs}
${FILM_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}${WORK_FOLD_JS}` }));
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
}
const petal = '<path d="M32 30 C22 24 23 10 29 8 L32 12 L35 8 C41 10 42 24 32 30z"/>';
if (sakura?.items.length) seasonalPage({ key: 'sakura', data: sakura, areas: sakuraAreas, tags: SAKURA_TAGS, treesLabel: { ja: '桜の数', en: 'Trees', es: 'Árboles' }, icon: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><g fill="#f48fb1" stroke="#d81b60" stroke-width="1">${[0, 72, 144, 216, 288].map(d => `<g transform="rotate(${d} 32 32)">${petal}</g>`).join('')}</g><circle cx="32" cy="32" r="4" fill="#fdd835"/></svg>` });
if (koyo?.items.length) seasonalPage({ key: 'koyo', data: koyo, areas: koyoAreas, tags: KOYO_TAGS, noRepeat: true, treesLabel: { ja: '木の数', en: 'Trees', es: 'Árboles' }, icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><path d="M32 6 L37 18 L45 13 L43 25 L57 22 L51 31 L58 36 L45 39 L47 47 L35 43 L33.5 58 L30.5 58 L29 43 L17 47 L19 39 L6 36 L13 31 L7 22 L21 25 L19 13 L27 18z" fill="#e64a19" stroke="#b71c1c" stroke-width="1.5" stroke-linejoin="round"/><path d="M32 16 V44 M32 40 L18 29 M32 40 L46 29" fill="none" stroke="#ffccbc" stroke-width="1.5" stroke-linecap="round"/></svg>' });

// 日本の城ページ（content/castles/castles.md）
if (castles && castles.items.length) {
  write('assets/maps/castles.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><path d="M8 58 L14 44 H50 L56 58z" fill="#9e9e9e"/><rect x="16" y="34" width="32" height="10" fill="#fafafa" stroke="#555" stroke-width="1.5"/><path d="M10 36 L32 27 L54 36z" fill="#37474f"/><rect x="21" y="20" width="22" height="8" fill="#fafafa" stroke="#555" stroke-width="1.5"/><path d="M15 22 L32 13 L49 22z" fill="#37474f"/><rect x="26" y="9" width="12" height="5" fill="#fafafa" stroke="#555" stroke-width="1.5"/><path d="M21 10 L32 3 L43 10z" fill="#37474f"/><rect x="29" y="36" width="6" height="8" fill="#555"/></svg>');
  const intro = readIntro('content/castles/_intro.md');
  const title = intro?.title || castles.title;
  const home = t3({ ja: 'トップ', en: 'Home', es: 'Inicio' });
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const para = o => LANGS.filter(l => o[l]).map(l => `<p class="l-${l}" lang="${l}">${inline(o[l])}</p>`).join('');
  const tag = t => `<em class="tag" style="background:${t.color}" title="${esc(t.en + ' / ' + t.es)}">${esc(t.ja)}</em>`;
  const L = { alias: { ja: '別名', en: 'Also called', es: 'También llamado' }, built: { ja: '築城', en: 'Built', es: 'Construcción' }, keep: { ja: '天守', en: 'Keep', es: 'Torre' } };
  const areas = castleAreas.filter(a => a.items.length);
  const cnt = k => castles.items.filter(c => c.area === k || c.tags.includes(k)).length;
  const nav = `<div class="calfilter"><p class="cfh">${t3({ ja: '地域で絞り込む', en: 'Filter by region', es: 'Filtrar por región' })}</p><div class="regnav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', castles.items.length, true)}${btnAreas.map(b => regionButton(b.key, b, b.color, cnt(b.key), false)).join('')}</div>
${prefJump(areas)}<p class="cfh" style="margin-top:10px">${t3({ ja: '種類で絞り込む', en: 'Filter by type', es: 'Filtrar por tipo' })}</p><div class="regnav">${CASTLE_TAGS.map(t => regionButton(t.k, t, t.color, cnt(t.k), false)).join('')}</div><p class="cfnone small" hidden>${t3({ ja: '該当する城はありません', en: 'No matching castles', es: 'No hay castillos' })}</p></div>`;
  const card = c => {
    const links = c.links.map(k => { const s = spotBy[k]; if (!s) { errors.push(`content/castles/castles.md（${c.name.ja}）: リンク先「${k}」の観光スポットが見つかりません。`); return ''; } return `<a href="../spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean);
    const rm = PREF_ROMA[Number(c.prefs[0]) - 1] || '';
    const dl = [`<dt>${t3({ ja: '場所', en: 'Location', es: 'Ubicación' })}</dt><dd>${t3({ ja: c.pref + (c.pref === '北海道' ? '' : c.pref === '東京' ? '都' : /^(京都|大阪)$/.test(c.pref) ? '府' : '県'), en: c.pref === '北海道' ? 'Hokkaido' : `${rm} Prefecture`, es: c.pref === '北海道' ? 'Hokkaido' : `Prefectura de ${({ Tokyo: 'Tokio', Kyoto: 'Kioto' })[rm] || rm}` })}</dd>`,
      c.alias ? `<dt>${t3(L.alias)}</dt><dd>${t3(c.alias)}</dd>` : '', c.built ? `<dt>${t3(L.built)}</dt><dd>${t3(c.built)}</dd>` : '', c.keep ? `<dt>${t3(L.keep)}</dt><dd>${t3(c.keep)}</dd>` : ''].join('');
    return `<article class="ev rel pl" id="${c.id}" data-k="${c.area} ${c.tags.join(' ')}">${itemFold(`<h3>${t3(c.name)}</h3>${c.tags.length ? `<p class="tags">${CASTLE_TAGS.filter(t => c.tags.includes(t.k)).map(tag).join('')}</p>` : ''}`, `<dl class="rdl">${dl}</dl><div class="evd">${para(c.desc)}</div>${(c.urls || []).length ? `<p class="offsite">${c.urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3({ ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' })} ↗</a>`).join('')}</p>` : ''}${links.length ? `<p class="evlinks">→ ${links.join(' / ')}</p>` : ''}`)}</article>`;
  };
  const secs = prefSections(areas, card, { fold: true });
  write('castles/index.html', layout({ depth: 1, title: `${title.ja} | ${title.en} | ${title.es}`, desc: title.en, body: `<nav class="crumbs"><a href="../">${home}</a></nav>
<div class="head"><img class="minimap" src="../assets/maps/castles.svg" alt="" width="120" height="120"><h1>${t3(title)}</h1></div>
${nav}
${intro ? `<section class="topic">${langBlocks(intro.body)}</section>` : ''}
${foldButtons()}
${secs}
${FILM_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}${WORK_FOLD_JS}` }));
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
}

// 全国のスキー場ページ（content/ski/ski.md）
if (ski && ski.items.length) {
  write('assets/maps/ski.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#dff1fb"/><path d="M4 58 L26 16 L38 38 L44 28 L60 58z" fill="#5b8fb0"/><path d="M26 16 L18 31 L23 29 L27 33 L31 28 L35 32z M44 28 L39 37 L43 36 L46 39 L50 38z" fill="#fff"/><path d="M4 58 Q30 44 60 54 V58z" fill="#fff"/><path d="M14 54 L50 47 M18 58 L54 51" stroke="#d23c2f" stroke-width="2.5" stroke-linecap="round"/></svg>');
  const intro = readIntro('content/ski/_intro.md');
  const title = ski.title;
  const home = t3({ ja: 'トップ', en: 'Home', es: 'Inicio' });
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const para = o => LANGS.filter(l => o[l]).map(l => `<p class="l-${l}" lang="${l}">${inline(o[l])}</p>`).join('');
  const tag = t => `<em class="tag" style="background:${t.color}" title="${esc(t.en + ' / ' + t.es)}">${esc(t.ja)}</em>`;
  const row = (l, v) => `<dt>${t3(l)}</dt><dd>${v}</dd>`;
  const areas = skiAreas.filter(a => a.items.length);
  const cnt = k => ski.items.filter(c => c.area === k || c.tags.includes(k)).length;
  const nav = `<div class="calfilter"><p class="cfh">${t3({ ja: '地域で絞り込む', en: 'Filter by region', es: 'Filtrar por región' })}</p><div class="regnav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', ski.items.length, true)}${btnAreas.map(b => regionButton(b.key, b, b.color, cnt(b.key), false)).join('')}</div>
${prefJump(areas)}<p class="cfh" style="margin-top:10px">${t3({ ja: '特徴で絞り込む', en: 'Filter by feature', es: 'Filtrar por característica' })}</p><div class="regnav">${SKI_TAGS.map(t => regionButton(t.k, t, t.color, cnt(t.k), false)).join('')}</div><p class="cfnone small" hidden>${t3({ ja: '該当するスキー場はありません', en: 'No matching ski resorts', es: 'No hay estaciones' })}</p></div>`;
  const card = c => {
    c.links.forEach(k => { if (!spotBy[k]) errors.push(`content/ski/ski.md（${c.name.ja}）: リンク先「${k}」の観光スポットが見つかりません。`); });
    const pn = prefName(c);
    const pl = c.place || { ja: '', en: '', es: '' };
    const dl = [
      row({ ja: '場所', en: 'Location', es: 'Ubicación' }, t3({ ja: `${pn.ja} ${pl.ja}`.trim(), en: [pl.en, pn.short.en].filter(Boolean).join(', '), es: [pl.es, pn.short.es].filter(Boolean).join(', ') })),
      c.elev ? row({ ja: '標高', en: 'Elevation', es: 'Altitud' }, esc(c.elev.replace(/^〜/, '山頂 Top · Cima '))) : '',
      c.runs ? row({ ja: 'コース数', en: 'Runs', es: 'Pistas' }, esc(c.runs)) : '',
      c.access ? row({ ja: '行き方', en: 'Access', es: 'Cómo llegar' }, t3(c.access)) : ''].join('');
    // 公式サイトが2つ以上のスキー場は、どちらのサイトか分かるようにドメイン名を付ける
    const off = c.urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3({ ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' })}${c.urls.length > 1 ? ` <small>(${esc(new URL(u).hostname.replace(/^www\./, ''))})</small>` : ''} ↗</a>`).join('');
    return `<article class="ev rel pl" id="${c.id}" data-k="${c.area} ${c.tags.join(' ')}">${itemFold(`<h3>${t3(c.name)}</h3>${infoLine('📍', c.place)}${c.tags.length ? `<p class="tags">${SKI_TAGS.filter(t => c.tags.includes(t.k)).map(tag).join('')}</p>` : ''}`, `<dl class="rdl">${dl}</dl><div class="evd">${para(c.desc)}</div>${off ? `<p class="offsite">${off}</p>` : ''}`)}</article>`;
  };
  const secs = prefSections(areas, card, { fold: true });
  write('ski/index.html', layout({ depth: 1, title: `${title.ja} | ${title.en} | ${title.es}`, desc: title.en, body: `<nav class="crumbs"><a href="../">${home}</a></nav>
<div class="head"><img class="minimap" src="../assets/maps/ski.svg" alt="" width="120" height="120"><h1>${t3(title)}</h1></div>
${nav}
${intro ? `<section class="topic">${langBlocks(intro.body)}</section>` : ''}
${foldButtons()}
${secs}
${FILM_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}${WORK_FOLD_JS}` }));
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
}

// 日本の登山・トレッキングコースのページ（content/hiking/hiking.md）
if (hiking && hiking.items.length) {
  write('assets/maps/hiking.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#e3f2e1"/><path d="M2 54 L24 14 L36 36 L43 25 L62 54z" fill="#4c7f52"/><path d="M24 14 L16.5 27.6 L21 26 L24 30 L28 25 L31 27z" fill="#fff"/><path d="M0 52 H64 V54 Q64 64 54 64 H10 Q0 64 0 54z" fill="#8bb174"/><path d="M30 62 Q22 56 32 52 T34 42" fill="none" stroke="#fff3c4" stroke-width="3" stroke-linecap="round"/><path d="M48 52 V38" stroke="#6d4c2f" stroke-width="2.5"/><path d="M48 38 H57 L60 41 L57 44 H48z" fill="#d23c2f"/></svg>');
  const intro = readIntro('content/hiking/_intro.md');
  const title = hiking.title;
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const onsenBy = Object.fromEntries(onsen.map(o => [`onsen/${o.slug}`, o]));
  const para = o => LANGS.filter(l => o[l]).map(l => `<p class="l-${l}" lang="${l}">${inline(o[l])}</p>`).join('');
  const tag = t => `<em class="tag" style="background:${t.color}" title="${esc(t.en + ' / ' + t.es)}">${esc(t.ja)}</em>`;
  const row = (l, v) => `<dt>${t3(l)}</dt><dd>${v}</dd>`;
  const areas = hikingAreas.filter(a => a.items.length);
  const keys = c => [c.area, c.level?.k, ...c.tags].filter(Boolean);
  const cnt = k => hiking.items.filter(c => keys(c).includes(k)).length;
  const btns = ts => `<div class="regnav">${ts.map(t => regionButton(t.k, t, t.color, cnt(t.k), false)).join('')}</div>`;
  const nav = `<div class="calfilter"><p class="cfh">${t3({ ja: '地域で絞り込む', en: 'Filter by region', es: 'Filtrar por región' })}</p><div class="regnav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', hiking.items.length, true)}${btnAreas.map(b => regionButton(b.key, b, b.color, cnt(b.key), false)).join('')}</div>
${prefJump(areas)}<p class="cfh" style="margin-top:10px">${t3({ ja: '難易度で絞り込む', en: 'Filter by level', es: 'Filtrar por nivel' })}</p>${btns(HIKE_LEVELS)}
<p class="cfh" style="margin-top:10px">${t3({ ja: '種類で絞り込む', en: 'Filter by type', es: 'Filtrar por tipo' })}</p>${btns(HIKE_TAGS)}<p class="cfnone small" hidden>${t3({ ja: '該当するコースはありません', en: 'No matching trails', es: 'No hay rutas' })}</p></div>`;
  // 同じ周辺観光は、ページの並び順で最初のコースにだけ出す（ユーザー要望: くり返さない）
  const seen = new Set();
  const nearHtml = c => {
    const lis = c.near.map(n => {
      const t = n.key ? (onsenBy[n.key] || spotBy[n.key]) : null;
      if (n.key && !t) { errors.push(`${n.where}（${c.name.ja}）: 周辺「${n.key}」のページが見つかりません。`); return ''; }
      const ids = [n.key, (t || n).name.ja].filter(Boolean);
      if (ids.some(k => seen.has(k))) return '';
      ids.forEach(k => seen.add(k));
      const nm = t ? `<a href="../${onsenBy[n.key] ? '' : 'spots/'}${n.key}/">${t3(t.name)}</a>` : `<b>${t3(n.name)}</b>`;
      return `<li>${nm}${n.desc ? `<div class="nd">${para(n.desc)}</div>` : ''}</li>`;
    }).join('');
    return lis ? `<div class="near"><h4>${t3({ ja: '周辺観光', en: 'Nearby sights', es: 'Qué ver cerca' })}</h4><ul>${lis}</ul></div>` : '';
  };
  const as = hiking.asOf, noticeL = { ja: `⚠️ 注意${as ? `（${as.ja}）` : ''}`, en: `Notice${as ? ` (${as.en})` : ''}`, es: `Aviso${as ? ` (${as.es})` : ''}` };
  const card = c => {
    c.links.forEach(k => { if (!spotBy[k]) errors.push(`content/hiking/hiking.md（${c.name.ja}）: リンク先「${k}」の観光スポットが見つかりません。`); });
    const rm = PREF_ROMA[Number(c.prefs[0]) - 1] || '', pl = c.place || { ja: '', en: '', es: '' };
    const with_ = v => [...new Set([v, rm])].filter(Boolean).join(', ');
    const dl = [
      row({ ja: '場所', en: 'Location', es: 'Ubicación' }, t3({ ja: c.pref + (c.pref === '北海道' ? '' : c.pref === '東京' ? '都' : /^(京都|大阪)$/.test(c.pref) ? '府' : '県') + ' ' + pl.ja, en: with_(pl.en), es: with_(pl.es) })),
      c.level ? row({ ja: '難易度', en: 'Level', es: 'Nivel' }, t3(c.level)) : '',
      c.elev ? row({ ja: '標高', en: 'Elevation', es: 'Altitud' }, t3(c.elev)) : '',
      c.time ? row({ ja: '時間・距離（目安）', en: 'Time & distance (approx.)', es: 'Tiempo y distancia (aprox.)' }, t3(c.time)) : '',
      c.season ? row({ ja: '歩ける時期（目安）', en: 'Season (approx.)', es: 'Época (aprox.)' }, t3(c.season)) : '',
      c.access ? row({ ja: '行き方', en: 'Access', es: 'Cómo llegar' }, t3(c.access) + (c.accessCheck ? `<small>${t3(ACCESS_CHECK)}</small>` : '')) : '',
      c.notice ? row(noticeL, t3(c.notice)) : ''].join('');
    const own = c.links.filter(k => spotBy[k]).map(k => `<a href="../spots/${k}/">${esc(spotBy[k].name.ja)}</a>`);
    // 公式サイトが2つ以上のコースは、どちらのサイトか分かるようにドメイン名を付ける
    const off = c.urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3({ ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' })}${c.urls.length > 1 ? ` <small>(${esc(new URL(u).hostname.replace(/^www\./, ''))})</small>` : ''} ↗</a>`).join('');
    return `<article class="ev rel pl" id="${c.id}" data-k="${keys(c).join(' ')}">${itemFold(`<h3>${t3(c.name)}</h3>${infoLine('📍', c.place)}${infoLine('⏱', c.time)}<p class="tags">${[c.level, ...HIKE_TAGS.filter(t => c.tags.includes(t.k))].filter(Boolean).map(tag).join('')}</p>`, `<dl class="rdl">${dl}</dl><div class="evd">${para(c.desc)}</div>${off ? `<p class="offsite">${off}</p>` : ''}${nearHtml(c)}${own.length ? `<p class="evlinks">→ ${own.join(' / ')}</p>` : ''}`)}</article>`;
  };
  const secs = prefSections(areas, card, { fold: true });
  write('hiking/index.html', layout({ depth: 1, title: `${title.ja} | ${title.en} | ${title.es}`, desc: title.en, body: `<nav class="crumbs"><a href="../">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a></nav>
<div class="head"><img class="minimap" src="../assets/maps/hiking.svg" alt="" width="120" height="120"><h1>${t3(title)}</h1></div>
${nav}
${intro ? `<section class="topic">${langBlocks(intro.body)}</section>` : ''}
${foldButtons()}
${secs}
${FILM_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}${WORK_FOLD_JS}` }));
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
}

// 島の一覧ページ
{
  const isl = allSpots.filter(isIsland);
  const prefsOf = [...new Set(isl.flatMap(x => x.region.prefs))];
  write('assets/maps/islands.svg', mapSvg(prefsOf, { title: 'Islands', marker: false }));
  const title = { ja: '日本の島々', en: 'Islands of Japan', es: 'Islas de Japón' };
  // 県は、地域ページの県（複数の県にまたがる地域では、スポットの「prefecture: 静岡」を優先）
  const items = isl.map(x => { const id = prefIds(x.file, x.meta.prefecture)[0] || x.region.prefs[0]; return { ...x, prefs: [id], pref: prefShort(id) }; })
    .sort((p, q) => Number(p.prefs[0]) - Number(q.prefs[0]));
  const areas = foodAreas.map(a => ({ ...a, items: items.filter(x => a.prefs.includes(x.prefs[0])) })).filter(a => a.items.length);
  // 県ごとの一覧の下に、その県（地域）のページへのリンクを付ける
  const cards = xs => `<ul class="spots">${xs.map(x => spotItem(x, '../')).join('')}</ul><p class="evlinks">→ ${[...new Set(xs.map(x => x.region))].map(r => `<a href="../regions/${r.key}/">${esc(r.name.ja)}の観光ページ <small>${esc(r.name.en)}</small></a>`).join(' / ')}</p>`;
  write('islands/index.html', layout({ depth: 1, title: `${title.ja} | ${title.en} | ${title.es}`, desc: title.en, body: `<nav class="crumbs"><a href="../">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a></nav>
<div class="head"><img class="minimap" src="../assets/maps/islands.svg" alt="" width="120" height="120"><h1>${t3(title)}</h1></div>
${regionFilterNav(areas).replace(/<\/div>$/, `${prefJump(areas)}</div>`)}
${foldButtons()}
<div class="rlist">${prefSections(areas, null, { fold: true, cards })}</div>
${REGION_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}` }));
}

// 日本史年表ページ
if (timeline) {
  const home = t3({ ja: 'トップ', en: 'Home', es: 'Inicio' });
  write('assets/maps/history.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><path d="M14 10v44" stroke="#d23c2f" stroke-width="4"/>' +
    [14, 26, 38, 50].map((y, i) => `<circle cx="14" cy="${y}" r="5" fill="#d23c2f"/><rect x="24" y="${y - 3}" width="${[28, 22, 30, 18][i]}" height="6" rx="3" fill="#bbb"/>`).join('') + '</svg>');
  const cell = o => LANGS.filter(l => o[l] && (l === 'ja' || o[l] !== o.ja)).map(l => `<span class="l-${l}" lang="${l}">${esc(o[l])}</span>`).join('');
  const ERA_COLORS = ['#8d6e63', '#a1887f', '#7cb342', '#558b2f', '#00897b', '#00838f', '#c2185b', '#6d4c41', '#5e35b1', '#3949ab', '#f9a825', '#ef6c00', '#2e7d32', '#1565c0', '#455a64', '#d23c2f'];
  const CAT = { '経済': { key: 'econ', ja: '経済', en: 'Economy', es: 'Economía' }, '社会': { key: 'soc', ja: '社会', en: 'Society', es: 'Sociedad' } };
  const col = i => ERA_COLORS[i % ERA_COLORS.length];
  const nav = timeline.eras.map((e, i) => `<a href="#era${i + 1}" style="--c:${col(i)}">${esc(e.name.ja)}</a>`).join('');
  const head = `<tr><th>${t3({ ja: '年', en: 'Year', es: 'Año' })}</th><th>${t3({ ja: '日本の出来事', en: 'Japan', es: 'Japón' })}</th><th class="w">${t3({ ja: '世界の主な出来事', en: 'World', es: 'Mundo' })}</th></tr>`;
  const MORE = { ja: 'この時代をくわしく', en: 'More', es: 'Más' };
  const pageOf = e => eraPages.find(p => p.era === e.name.ja);
  const trendOf = e => trendPages.find(p => p.era === e.name.ja);
  // 時代別ページがある時代は、年表ページでは年ごとの項目の代わりに、その時代のページの「概要」の最初の段落をサマリーとして出す（ユーザー要望 2026-12-07）。年ごとの項目は時代のページの「年表で見る」に出る。
  const eraSummary = p => { const ov = p.sections.find(s => /^概要/.test(s.title.ja)) || p.sections[0]; if (!ov) return ''; const o = {}; for (const l of LANGS) if (ov.text[l]) o[l] = ov.text[l].split(/\n\s*\n/)[0]; return `<div class="erasum">${langBlocks(o)}</div>`; };
  const table = (e, rows = e.rows) => `<table class="tl"><thead>${head}</thead><tbody>${rows.map(r => `<tr${r.cat ? ` class="cat-${CAT[r.cat]?.key || 'other'}"` : ''}><th class="y">${cell(r.year)}${r.wa ? `<span class="wa l-ja" lang="ja">${esc(r.wa.ja)}</span><span class="wa l-en" lang="en">${esc(r.wa.en)}</span>` : ''}${r.cat ? `<em class="tag" title="${esc(CAT[r.cat] ? CAT[r.cat].en + ' / ' + CAT[r.cat].es : r.cat)}">${esc(r.cat)}</em>` : ''}</th><td>${cell(r.jp)}</td><td class="w">${cell(r.w)}</td></tr>`).join('')}</tbody></table>`;
  // 時代別ページがある時代は、年ごとの項目を年表ページに出さず、その時代のページの「年表で見る」にだけ出す（ユーザー要望 2026-12-07）
  const spanSub = o => o ? `<small class="foldspan">${t3(o)}</small>` : '';
  const eras = timeline.eras.map((e, i) => foldSection({ id: `era${i + 1}`, cls: 'histera', color: col(i), name: e.name, n: e.rows.filter(r => !r.detailOnly).length, sub: spanSub(e.span) }, `${pageOf(e) || trendOf(e) ? `<p class="eramore">${pageOf(e) ? `<a href="${pageOf(e).key}/">${t3(MORE)} →</a>` : ''}${trendOf(e) ? ` <a class="trendbtn" href="trends/${trendOf(e).key}/">${t3(trendOf(e).title)} →</a>` : ''}</p>` : ''}${pageOf(e) && !pageOf(e).keepRows ? eraSummary(pageOf(e)) + (e.rows.some(r => r.key) ? `<h3 class="erakey">${t3({ ja: '主な出来事', en: 'Key events', es: 'Acontecimientos clave' })}</h3><ul class="keyev">${e.rows.filter(r => r.key).map(r => `<li><b>${esc(r.key.year || r.year.ja)}</b><span>${cell(r.key.text)}</span></li>`).join('')}</ul><p class="small erafull"><a href="${pageOf(e).key}/#chrono">${t3({ ja: 'この時代の年表をすべて見る', en: 'Full timeline of this period', es: 'Cronología completa del período' })} →</a></p>` : '') : table(e, e.rows.filter(r => !r.detailOnly))}`)).join('');
  // 時代別の詳しいページ
  const withPage = timeline.eras.map((e, i) => ({ e, i, p: pageOf(e) })).filter(x => x.p);
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  withPage.forEach(({ e, i, p }, n) => {
    const prev = withPage[n - 1], next = withPage[n + 1];
    const spots = p.spots.map(k => { const s = spotBy[k]; if (!s) errors.push(`${rel(p.file)}: spots のリンク先「${k}」の観光スポットが見つかりません。`); return s; }).filter(Boolean);
    const toc = p.sections.map((s, j) => `<a href="#s${j + 1}" style="--c:${col(i)}">${esc(s.title.ja)}</a>`).join('');
    const pn = (x, arrow) => x ? `<a href="../${x.p.key}/" style="--c:${col(x.i)}">${arrow === '←' ? '← ' : ''}${t3(x.e.name)}${arrow === '→' ? ' →' : ''}</a>` : '<span></span>';
    write(`history/${p.key}/index.html`, layout({ depth: 2, title: `${p.title.ja || e.name.ja} | ${p.title.en || e.name.en} | ${p.title.es || e.name.es}`, desc: p.lead.en || e.name.en, body: `<nav class="crumbs"><a href="../../">${home}</a> › <a href="../#era${i + 1}">${t3(timeline.title)}</a></nav>
<section class="era erapage" style="--c:${col(i)}"><div class="erahead"><h2>${t3(p.title.ja ? p.title : e.name)}</h2>${e.span ? `<p class="span">${t3(e.span)}</p>` : ''}${trendOf(e) ? `<p class="eramore"><a class="trendbtn" href="../trends/${trendOf(e).key}/">${t3(trendOf(e).title)} →</a></p>` : ''}</div></section>
${foldSection({ id: 'chrono', cls: 'histera', color: col(i), name: { ja: '年表で見る', en: 'Timeline', es: 'Cronología' }, n: e.rows.length }, table(e))}
${p.lead.ja ? `<div class="eralead">${langBlocks(p.lead)}</div>` : ''}
<nav class="eranav">${toc}${spots.length ? `<a href="#spots" style="--c:${col(i)}">ゆかりの観光地</a>` : ''}</nav>
${p.sections.map((s, j) => `<section class="topic" id="s${j + 1}"><h2>${t3(s.title)}</h2>${langBlocks(s.text)}</section>`).join('\n')}
${spots.length ? foldSection({ id: 'spots', color: col(i), name: { ja: 'ゆかりの観光地', en: 'Related places to visit', es: 'Lugares relacionados para visitar' }, n: spots.length }, `<ul class="spots">${spots.map(s => spotItem(s, '../../')).join('')}</ul>`) : ''}
<nav class="erapn">${pn(prev, '←')}${pn(next, '→')}</nav>
<p class="animelinks"><a class="btn" href="../#era${i + 1}">${t3(timeline.title)} →</a></p>
${FOLD_JS}` }));
  });
  // 時代の流行ページ（/history/trends/<key>/）
  for (const tp of trendPages) {
    const i = timeline.eras.findIndex(e => e.name.ja === tp.era);
    if (i < 0) { errors.push(`${tp.file}: era「${tp.era}」が年表（timeline.md）の時代名にありません。`); continue; }
    const e = timeline.eras[i], c = col(i), ep = pageOf(e);
    const ctx = WAREKI.find(w => e.name.ja.startsWith(w.ja));
    const waOf = y => { if (!ctx) return null; const [a, b] = String(y).split(/\s*[〜～–-]\s*/).map(Number); const w1 = warekiOf(a, ctx), w2 = b ? warekiOf(b, ctx) : null; if (!w1) return null; const n = x => x === 1 ? '元' : x; return w2 ? { ja: `${w1.e.ja}${n(w1.n)}〜${w2.n}年`, en: `${w1.e.ro} ${w1.n}–${w2.n}` } : { ja: `${w1.e.ja}${n(w1.n)}年`, en: `${w1.e.ro} ${w1.n}` }; };
    const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
    const all = tp.groups.flatMap(g => g.items);
    const cnt = k => all.filter(it => it.kind && it.kind.k === k).length;
    const filter = `<div class="calfilter"><p class="cfh">${t3({ ja: '種類で絞り込む', en: 'Filter by type', es: 'Filtrar por tipo' })}</p><div class="regnav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', all.length, true)}${Object.values(TREND_KINDS).map(t => regionButton(t.k, t, t.c, cnt(t.k), false)).join('')}</div></div>`;
    const head = `<tr><th>${t3({ ja: '年', en: 'Year', es: 'Año' })}</th><th>${t3({ ja: '日本の流行', en: 'Trends in Japan', es: 'Tendencias en Japón' })}</th><th class="w">${t3({ ja: '世界の流行・できごと', en: 'Around the world', es: 'En el mundo' })}</th></tr>`;
    const nav = tp.groups.map((g, j) => `<a href="#t${j + 1}" style="--c:${c}">${esc(g.name.ja)}</a>`).join('');
    const secs = tp.groups.map((g, j) => foldSection({ id: `t${j + 1}`, cls: 'histera trends', color: c, name: g.name, n: g.items.length, sub: g.span ? `<small class="foldspan">${esc(g.span)}</small>` : '' }, `${g.desc.ja ? aboutBox(`<div class="evd">${LANGS.filter(l => g.desc[l]).map(l => `<p class="l-${l}" lang="${l}">${inline(g.desc[l])}</p>`).join('')}</div>`, PERIOD_T) : ''}
<table class="tl trtl"><thead>${head}</thead><tbody>${g.items.map((it, n) => {
      const wa = waOf(it.year);
      const links = it.links.map(k => { const s = spotBy[k]; if (!s) { errors.push(`${tp.file}（${it.name.ja}）: スポット「${k}」が見つかりません。`); return ''; } return `<a href="../../../spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean);
      const kd = it.kind;
      return `<tr id="t${j + 1}-${n + 1}" data-k="${kd ? kd.k : ''}"><th class="y"><span>${esc(it.year || '')}</span>${wa ? `<span class="wa l-ja" lang="ja">${esc(wa.ja).replace('〜', '〜<wbr>')}</span><span class="wa l-en" lang="en">${esc(wa.en).replace(' ', '&nbsp;').replace('–', '–<wbr>')}</span>` : ''}</th><td><div class="trn">${t3(it.name.es === it.name.en ? { ja: it.name.ja, en: it.name.en } : it.name)}</div>${kd ? `<em class="tag" style="background:${kd.c}" title="${esc(kd.en + ' / ' + kd.es)}">${esc(kd.ja)}</em>` : ''}${LANGS.filter(l => it.desc[l]).map(l => `<span class="l-${l} d" lang="${l}">${inline(it.desc[l])}</span>`).join('')}${links.length ? `<p class="evlinks">→ ${links.join(' / ')}</p>` : ''}</td><td class="w">${it.world ? t3(it.world) : ''}</td></tr>`;
    }).join('')}</tbody></table>`)).join('\n');
    write(`history/trends/${tp.key}/index.html`, layout({ depth: 3, title: `${tp.title.ja} | ${tp.title.en} | ${tp.title.es}`, desc: tp.title.en, body: `<nav class="crumbs"><a href="../../../">${home}</a> › <a href="../../#era${i + 1}">${t3(timeline.title)}</a>${ep ? ` › <a href="../../${ep.key}/">${esc(e.name.ja)}</a>` : ''}</nav>
<section class="era erapage" style="--c:${c}"><div class="erahead"><h2>${t3(tp.title)}</h2>${e.span ? `<p class="span">${t3(e.span)}</p>` : ''}</div></section>
${tp.note.ja ? `<section class="topic">${langBlocks(tp.note)}</section>` : ''}
${filter}
<nav class="eranav">${nav}</nav>
${foldButtons()}
${secs}
<p class="animelinks">${ep ? `<a class="btn" href="../../${ep.key}/">${t3(ep.title.ja ? ep.title : e.name)} →</a> ` : ''}<a class="btn" href="../../#era${i + 1}">${t3(timeline.title)} →</a></p>
<script>(function(){var bs=document.querySelectorAll('.regnav button');function go(r,push){bs.forEach(function(b){b.setAttribute('aria-pressed',b.dataset.r===r?'true':'false');});document.querySelectorAll('section.trends').forEach(function(sec){var n=0;sec.querySelectorAll('tbody tr').forEach(function(t){var ok=r==='all'||t.dataset.k===r;t.hidden=!ok;if(ok)n++;});sec.hidden=!n;sec.querySelector('.foldn b').textContent=n;var l=document.querySelector('.eranav a[href="#'+sec.id+'"]');if(l)l.classList.toggle('off',!n);});if(push){var u=new URL(location.href);if(r==='all')u.searchParams.delete('g');else u.searchParams.set('g',r);history.replaceState(null,'',u);}}bs.forEach(function(b){b.addEventListener('click',function(){go(b.dataset.r,true);});});var r0=new URLSearchParams(location.search).get('g');if(r0&&document.querySelector('.regnav button[data-r="'+r0+'"]'))go(r0,false);})();</script>${FOLD_JS}` }));
  }
  if (errors.length) { errors.forEach(x => console.error(' - ' + x)); process.exit(1); }
  write('history/index.html', layout({ depth: 1, title: `${timeline.title.ja} | ${timeline.title.en} | ${timeline.title.es}`, desc: timeline.title.en, body: `<nav class="crumbs"><a href="../">${home}</a></nav>
<h1>${t3(timeline.title)}</h1>
<nav class="eranav">${nav}</nav>
${foldButtons()}
${eras}
${FOLD_JS}` }));
}

// 年中行事とお祭りカレンダーページ
if (calendar) {
  const home = t3({ ja: 'トップ', en: 'Home', es: 'Inicio' });
  write('assets/maps/calendar.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><rect x="10" y="14" width="44" height="40" rx="5" fill="#fff" stroke="#d23c2f" stroke-width="3"/><rect x="10" y="14" width="44" height="11" rx="4" fill="#d23c2f"/><rect x="19" y="9" width="4" height="10" rx="2" fill="#555"/><rect x="41" y="9" width="4" height="10" rx="2" fill="#555"/>' +
    [0, 1, 2, 3, 4, 5].map(i => `<circle cx="${20 + (i % 3) * 12}" cy="${34 + Math.floor(i / 3) * 11}" r="3.5" fill="${i === 4 ? '#f9a825' : '#bbb'}"/>`).join('') + '</svg>');
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const TYPE = { '行事': { key: 'gyoji', ja: '行事', en: 'Custom', es: 'Costumbre' }, '祭り': { key: 'matsuri', ja: '祭り', en: 'Festival', es: 'Festival' } };
  const MCOL = ['#d23c2f', '#c2185b', '#ec407a', '#e91e63', '#43a047', '#5c6bc0', '#1e88e5', '#00897b', '#f9a825', '#ef6c00', '#8d6e63', '#3949ab'];
  const nav = calendar.months.map((mo, i) => `<a href="#m${i + 1}" style="--c:${MCOL[i % 12]}">${esc(mo.name.ja)}</a>`).join('');
  // 地域ボタン: 「場所」の日本語に「全国」があれば全国、なければ都道府県名から data/site.json の foodAreas の地域を自動判定
  const calAreas = btnAreas;
  // 「場所」に書かれた都道府県（複数可）。県名がなく「京都」のように書かれているときは最初に見つかった1つ
  const prefsOf = e => {
    const pl = e.place?.ja || '';
    if (!pl || pl.startsWith('全国')) return [];
    const all = calAreas.flatMap(a => a.prefs), hit = all.filter(pf => pl.includes(pf));
    if (hit.length) return hit;
    const one = all.find(pf => pl.includes(pf.replace(/[都府県]$/, '')));
    if (!one) errors.push(`content/calendar/events.md: 「${e.name.ja}」の場所「${pl}」から地域がわかりません。都道府県名（例 京都府京都市）か「全国」で書いてください。`);
    return one ? [one] : [];
  };
  const allEv = calendar.months.flatMap(mo => mo.events);
  for (const e of allEv) {
    e._prefs = prefsOf(e);
    e._areas = e._prefs.length ? calAreas.filter(a => a.prefs.some(pf => e._prefs.includes(pf))).map(a => a.key) : ['zenkoku'];
  }
  const cnt = k => allEv.filter(e => e._areas.includes(k)).length;
  const rbtn = (k, name, color) => regionButton(k, name, color, k === 'all' ? allEv.length : cnt(k), k === 'all');
  const regionNav = `<div class="calfilter"><p class="cfh">${t3({ ja: '地域で絞り込む', en: 'Filter by region', es: 'Filtrar por región' })}</p><div class="regnav">${rbtn('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555')}${rbtn('zenkoku', { ja: '全国', en: 'Nationwide', es: 'Todo Japón' }, '#2f5d8a')}${calAreas.map(a => rbtn(a.key, a, a.color)).join('')}</div><p class="cfnone small" hidden>${t3({ ja: 'この地域の行事・祭りはまだ登録されていません。', en: 'No events registered for this region yet.', es: 'Aún no hay eventos registrados para esta región.' })}</p></div>`;
  const nameWithPlace = e => LANGS.map(l => `<span class="l-${l}" lang="${l}">${esc(e.name[l])}${e.place ? `<small class="place">（${esc(e.place[l])}）</small>` : ''}</span>`).join('');
  // 並び順: 月 → 県（全国の行事が先頭、県は北から南）→ 日付（ファイルに書いた順）。2つの県にまたがる行事は両方の県に出し、id は最初の1つだけに付ける
  const monthGroups = mo => {
    const gs = {};
    for (const e of mo.events) for (const pf of e._prefs.length ? e._prefs : ['']) (gs[pf] ||= []).push(e);
    return Object.entries(gs).map(([pf, items]) => pf
      ? { id: prefByName[pf], r: calAreas.find(a => a.prefs.includes(pf)).key, name: prefName({ prefs: [prefByName[pf]], pref: prefShort(prefByName[pf]) }), items }
      : { id: '00', r: 'zenkoku', name: { ja: '全国', en: 'Nationwide', es: 'Todo Japón' }, items }).sort((a, b) => Number(a.id) - Number(b.id));
  };
  const shown = new Set();
  const eventCard = e => {
    const ty = TYPE[e.type], first = !shown.has(e);
    shown.add(e);
    const links = e.links.map(k => { const s = spotBy[k]; if (!s) { errors.push(`content/calendar/events.md: リンク先「${k}」の観光スポットが見つかりません。`); return ''; } return `<a href="../spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean);
    return `<article class="ev cal${ty ? ' t-' + ty.key : ''}"${first ? ` id="${e._id}"` : ''} data-w="${e._id}"><details class="wfold"><summary><div><h3>${ty ? `<em class="tag" title="${esc(ty.en + ' / ' + ty.es)}">${esc(ty.ja)}</em>` : ''}${nameWithPlace(e)}</h3>${e.date ? `<p class="date">${t3(e.date)}</p>` : ''}</div></summary><div class="evd">${LANGS.filter(l => e.desc[l]).map(l => `<p class="l-${l}" lang="${l}">${esc(e.desc[l])}</p>`).join('')}</div>${officialButtons(e.urls)}${links.length ? `<p class="evlinks">→ ${links.join(' / ')}</p>` : ''}</details></article>`;
  };
  const months = calendar.months.map((mo, i) => foldSection({ id: `m${i + 1}`, cls: 'month', color: MCOL[i % 12], name: mo.name, n: mo.events.length }, `${monthGroups(mo).map(g => `<div class="prefg" data-r="${g.r}" data-p="${g.id}"><h3 class="prefh">${t3(g.name)}</h3>${g.items.map(eventCard).join('')}</div>`).join('')}`)).join('');
  // 県で絞り込むボタン: 地域を選ぶと、その地域の県が出る（行事のある県だけ。県が1つの地域では出さない）
  const prefBtns = calAreas.map(a => {
    const gs = a.prefs.map(pf => ({ id: prefByName[pf], n: allEv.filter(e => e._prefs.includes(pf)).length })).filter(g => g.n).sort((x, y) => Number(x.id) - Number(y.id));
    if (gs.length < 2) return '';
    return `<div class="prefnav calprefs" data-r="${a.key}" style="--c:${a.color}" hidden>${gs.map(g => { const nm = prefName({ prefs: [g.id], pref: prefShort(g.id) }).short; return `<button type="button" data-p="${g.id}" aria-pressed="false"><b>${esc(nm.ja)}</b> <small>${esc(nm.en)}</small> <i>${g.n}</i></button>`; }).join('')}</div>`;
  }).join('');
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
  write('calendar/index.html', layout({ depth: 1, title: `${calendar.title.ja} | ${calendar.title.en} | ${calendar.title.es}`, desc: calendar.title.en, body: `<nav class="crumbs"><a href="../">${home}</a></nav>
<h1>${t3(calendar.title)}</h1>
<p class="small legend"><em class="tag t-gyoji">${esc(TYPE['行事'].ja)}</em> ${t3({ ja: '全国の年中行事・祝日', en: 'Nationwide customs & holidays', es: 'Costumbres y festivos nacionales' })}　<em class="tag t-matsuri">${esc(TYPE['祭り'].ja)}</em> ${t3({ ja: '各地のお祭り・花火大会', en: 'Local festivals & fireworks', es: 'Festivales locales y fuegos artificiales' })}</p>
<p class="small">${t3({ ja: '花火大会やお祭りは、天候などで中止・延期になったり、日程が変わったりすることがあります。出かける前に公式サイトで確認してください。', en: 'Fireworks and festivals may be cancelled, postponed or rescheduled. Check the official site before you go.', es: 'Los fuegos y festivales pueden cancelarse, aplazarse o cambiar de fecha. Consulte el sitio oficial antes de ir.' })}</p>
${regionNav}
<div id="calprefs" class="calfilter" hidden><p class="cfh">${t3({ ja: '県で絞り込む', en: 'Filter by prefecture', es: 'Filtrar por prefectura' })}</p>${prefBtns}</div>
<nav class="eranav">${nav}</nav>
${foldButtons()}
${months}
<script>(function(){var bs=document.querySelectorAll('.regnav button'),ps=document.querySelectorAll('.calprefs button'),box=document.getElementById('calprefs'),none=document.querySelector('.cfnone'),R='all',P='';
function go(r,p,push){var any=false,row=false;R=r;P=p;bs.forEach(function(b){b.setAttribute('aria-pressed',b.dataset.r===r?'true':'false');});
document.querySelectorAll('.calprefs').forEach(function(d){d.hidden=d.dataset.r!==r;if(!d.hidden)row=true;});box.hidden=!row;ps.forEach(function(b){b.setAttribute('aria-pressed',b.dataset.p===p?'true':'false');});
document.querySelectorAll('section.month').forEach(function(sec){var n=0;sec.querySelectorAll('.prefg').forEach(function(g){var ok=(r==='all'||g.dataset.r===r)&&(!p||g.dataset.p===p);g.hidden=!ok;g.querySelectorAll('article.ev').forEach(function(a){a.hidden=!ok;});if(ok)n++;});sec.hidden=!n;var l=document.querySelector('.eranav a[href="#'+sec.id+'"]');if(l)l.classList.toggle('off',!n);if(n)any=true;});none.hidden=any;
if(push){var u=new URL(location.href);if(r==='all')u.searchParams.delete('r');else u.searchParams.set('r',r);if(p)u.searchParams.set('p',p);else u.searchParams.delete('p');history.replaceState(null,'',u);}}
bs.forEach(function(b){b.addEventListener('click',function(){go(b.dataset.r,'',true);});});ps.forEach(function(b){b.addEventListener('click',function(){go(R,b.dataset.p===P?'':b.dataset.p,true);});});
var q=new URLSearchParams(location.search),r0=q.get('r'),p0=q.get('p')||'';if(r0&&document.querySelector('.regnav button[data-r="'+CSS.escape(r0)+'"]'))go(r0,document.querySelector('.calprefs[data-r="'+CSS.escape(r0)+'"] button[data-p="'+CSS.escape(p0)+'"]')?p0:'',false);})();</script>${FOLD_JS}${WORK_FOLD_JS}` }));
}

// 日本の宗教ページ
if (religion) {
  const home = t3({ ja: 'トップ', en: 'Home', es: 'Inicio' });
  write('assets/maps/religion.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><rect x="12" y="16" width="40" height="5" rx="2" fill="#d23c2f"/><rect x="8" y="12" width="48" height="5" rx="2.5" fill="#d23c2f"/><rect x="17" y="21" width="5" height="33" fill="#d23c2f"/><rect x="42" y="21" width="5" height="33" fill="#d23c2f"/><rect x="15" y="28" width="34" height="4" fill="#d23c2f"/><circle cx="32" cy="44" r="7" fill="none" stroke="#7b5e3b" stroke-width="2.5"/><circle cx="32" cy="44" r="2" fill="#7b5e3b"/></svg>');
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const GCOL = ['#546e7a', '#d23c2f', '#7b5e3b', '#1e88e5', '#8e24aa', '#00897b'];
  const GL = { history: { ja: '歴史', en: 'History', es: 'Historia' }, feature: { ja: '特徴', en: 'Features', es: 'Características' }, followers: { ja: '信者', en: 'Followers', es: 'Fieles' }, area: { ja: '地域', en: 'Where', es: 'Dónde' }, today: { ja: '現状', en: 'Today', es: 'Actualidad' } };
  const EL = { founder: { ja: '開祖', en: 'Founder', es: 'Fundador' }, head: { ja: '本山・中心', en: 'Head temple / centre', es: 'Templo principal / sede' }, count: { ja: '寺院数', en: 'Temples', es: 'Templos' } };
  const para = o => LANGS.filter(l => o[l]).map(l => `<p class="l-${l}" lang="${l}">${esc(o[l])}</p>`).join('');
  const linkHtml = (arr, where) => { const ls = arr.map(k => { const s = spotBy[k]; if (!s) { errors.push(`content/religion/religions.md（${where}）: リンク先「${k}」の観光スポットが見つかりません。`); return ''; } return `<a href="../spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean); return ls.length ? `<p class="evlinks">→ ${ls.join(' / ')}</p>` : ''; };
  const nav = religion.groups.map((g, i) => `<a href="#g${i + 1}" style="--c:${GCOL[i % GCOL.length]}">${esc(g.name.ja)}</a>`).join('');
  const groups = religion.groups.map((g, i) => {
    const facts = Object.keys(GL).filter(k => g.f[k]).map(k => `<div class="rf"><h3>${t3(GL[k])}</h3><div class="evd">${para(g.f[k])}</div></div>`).join('');
    const toc = g.items.length > 3 ? `<p class="rtoc">${g.items.map((it, j) => `<a href="#g${i + 1}-${j + 1}">${esc(it.name.ja.replace(/（.*?）/g, ''))}</a>`).join('')}</p>` : '';
    const items = g.items.map((it, j) => {
      const dl = Object.keys(EL).filter(k => it.f[k]).map(k => `<dt>${t3(EL[k])}</dt><dd>${t3(it.f[k])}</dd>`).join('');
      return `<article class="ev rel pl" id="g${i + 1}-${j + 1}">${itemFold(`<h3>${t3(it.name)}</h3>${it.f.kind ? `<p class="tags"><em class="tag t-kind" title="${esc(it.f.kind.en + ' / ' + it.f.kind.es)}">${esc(it.f.kind.ja)}</em></p>` : ''}`, `${dl ? `<dl class="rdl">${dl}</dl>` : ''}<div class="evd">${para(it.desc)}</div>${linkHtml(it.links, it.name.ja)}`)}</article>`;
    }).join('');
    return foldSection({ id: `g${i + 1}`, color: GCOL[i % GCOL.length], name: g.name, n: g.items.length }, `<div class="gabout">${aboutBox(facts)}${linkHtml(g.links, g.name.ja)}${toc}</div>${items}`);
  }).join('');
  // 仏教の宗派ボタン（宗教の並びの下）。ボタン名は「- ボタン:」があればそれ、なければ宗派名を短くしたもの
  const bi = religion.groups.findIndex(g => g.name.ja === '仏教');
  const sectNav = bi < 0 || !religion.groups[bi].items.length ? '' : (() => {
    const g = religion.groups[bi], col = GCOL[bi % GCOL.length];
    const short = it => it.f.btn || { ja: it.name.ja.replace(/（.*?）/g, '').trim(), en: it.name.en.replace(/\s*\(.*?\)/g, '').replace(/\s+schools?$/i, '').trim(), es: it.name.es.replace(/\s*\(.*?\)/g, '').replace(/^Escuelas?\s+/i, '').trim() };
    const b = (k, n, pressed) => `<button type="button" data-r="${k}" style="--c:${col}" aria-pressed="${pressed}"><b>${esc(n.ja)}</b><small>${esc(n.en)}${n.es !== n.en ? ' / ' + esc(n.es) : ''}</small></button>`;
    return `<div class="calfilter sectfilter"><p class="cfh">${t3({ ja: '仏教の宗派で絞り込む', en: 'Filter by Buddhist school', es: 'Filtrar por escuela budista' })}</p><div class="regnav">${b('all', { ja: 'すべて', en: 'All', es: 'Todo' }, 'true')}${g.items.map((it, j) => b(`g${bi + 1}-${j + 1}`, short(it), 'false')).join('')}</div></div>`;
  })();
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
  write('religion/index.html', layout({ depth: 1, title: `${religion.title.ja} | ${religion.title.en} | ${religion.title.es}`, desc: religion.title.en, body: `<nav class="crumbs"><a href="../">${home}</a></nav>
<h1>${t3(religion.title)}</h1>
${religion.source.ja ? `<div class="small legend">${para(religion.source)}</div>` : ''}
<p class="animelinks">${bwords ? `<a class="btn" href="words/">${t3(bwords.title)} →</a> ` : ''}${shrines ? `<a class="btn" href="../shrines/">${t3(shrines.title)} →</a>` : ''}</p>
<nav class="eranav">${nav}</nav>
${sectNav}
${foldButtons()}
${groups}${sectNav ? SECT_FILTER_JS : ''}${FOLD_JS}${WORK_FOLD_JS}` }));
}


// 日本の美しい建物ページ（content/buildings/buildings.md）
if (buildings && buildings.items.length) {
  write('assets/maps/buildings.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#eaf2f8"/><path d="M36 56 V14 L52 8 V56z" fill="#5b8fb0"/><path d="M40 20h8M40 27h8M40 34h8M40 41h8M40 48h8" stroke="#fff" stroke-width="2.5"/><path d="M8 30 L22 20 L36 30z" fill="#a23b2a"/><path d="M10 30h24v26H10z" fill="#f3e3cf"/><path d="M14 33v20M20 33v20M26 33v20M31 33v20" stroke="#a23b2a" stroke-width="2.5"/><path d="M5 56h54" stroke="#37474f" stroke-width="3" stroke-linecap="round"/></svg>');
  const file = 'content/buildings/buildings.md';
  const intro = readIntro('content/buildings/_intro.md');
  const title = buildings.title;
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const para = o => LANGS.filter(l => o[l]).map(l => `<p class="l-${l}" lang="${l}">${inline(o[l])}</p>`).join('');
  const tag = t => `<em class="tag" style="background:${t.color}" title="${esc(t.en + ' / ' + t.es)}">${esc(t.ja)}</em>`;
  // 英語とスペイン語が同じとき（人名・年など）は1回だけ出す
  const row = (l, v) => v ? `<dt>${t3(l)}</dt><dd>${LANGS.filter(k => v[k] && (k === 'ja' || (v[k] !== v.ja && (k !== 'es' || v.es !== v.en)))).map(k => `<span class="l-${k}" lang="${k}">${esc(v[k])}</span>`).join('')}</dd>` : '';
  const areas = buildingAreas.filter(a => a.items.length);
  const cnt = k => buildings.items.filter(c => c.area === k || c.tags.includes(k)).length;
  const nav = `<div class="calfilter"><p class="cfh">${t3({ ja: '地域で絞り込む', en: 'Filter by region', es: 'Filtrar por región' })}</p><div class="regnav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', buildings.items.length, true)}${btnAreas.map(b => regionButton(b.key, b, b.color, cnt(b.key), false)).join('')}</div>
${prefJump(areas)}<p class="cfh" style="margin-top:10px">${t3({ ja: '種類で絞り込む', en: 'Filter by type', es: 'Filtrar por tipo' })}</p><div class="regnav">${BUILDING_TAGS.map(t => regionButton(t.k, t, t.color, cnt(t.k), false)).join('')}</div><p class="cfnone small" hidden>${t3({ ja: '該当する建物はありません', en: 'No matching buildings', es: 'No hay edificios' })}</p></div>`;
  const place = c => {
    const rm = PREF_ROMA[Number(c.prefs[0]) - 1] || '', pl = c.place || { ja: '', en: '', es: '' };
    const full = c.pref + (c.pref === '北海道' ? '' : c.pref === '東京' ? '都' : /^(京都|大阪)$/.test(c.pref) ? '府' : '県');
    return { ja: `${full} ${pl.ja}`.trim(), en: [pl.en, rm].filter(Boolean).join(', '), es: [pl.es, { Tokyo: 'Tokio', Kyoto: 'Kioto' }[rm] || rm].filter(Boolean).join(', ') };
  };
  const card = c => {
    const links = c.links.map(k => { const s = spotBy[k]; if (!s) { errors.push(`${file} ${c.line}行目（${c.name.ja}）: リンク先「${k}」の観光スポットが見つかりません。`); return ''; } return `<a href="../spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean);
    const dl = row({ ja: '場所', en: 'Location', es: 'Ubicación' }, place(c)) + row({ ja: '設計・建築', en: 'Architect', es: 'Arquitecto' }, c.architect) + row({ ja: '完成', en: 'Completed', es: 'Construcción' }, c.year) + row({ ja: '見学', en: 'Visiting', es: 'Visita' }, c.visit) + row({ ja: '行き方', en: 'Access', es: 'Cómo llegar' }, c.access);
    return `<article class="ev rel pl" id="${c.id}" data-k="${c.area} ${c.tags.join(' ')}">${itemFold(`<h3>${t3(c.name)}</h3>${infoLine('📍', c.place)}${c.tags.length ? `<p class="tags">${BUILDING_TAGS.filter(t => c.tags.includes(t.k)).map(tag).join('')}</p>` : ''}`, `<dl class="rdl">${dl}</dl><div class="evd">${para(c.desc)}</div>${c.urls.length ? `<p class="offsite">${c.urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3({ ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' })} ↗</a>`).join('')}</p>` : ''}${links.length ? `<p class="evlinks">→ ${links.join(' / ')}</p>` : ''}`)}</article>`;
  };
  const secs = prefSections(areas, card, { fold: true });
  write('buildings/index.html', layout({ depth: 1, title: `${title.ja} | ${title.en} | ${title.es}`, desc: title.en, body: `<nav class="crumbs"><a href="../">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a></nav>
<div class="head"><img class="minimap" src="../assets/maps/buildings.svg" alt="" width="120" height="120"><h1>${t3(title)}</h1></div>
${nav}
${intro ? `<section class="topic">${langBlocks(intro.body)}</section>` : ''}
<p class="animelinks">${castles ? `<a class="btn" href="../castles/">🏯 ${t3(readIntro('content/castles/_intro.md')?.title || castles.title)} →</a> ` : ''}${shrines ? `<a class="btn shr" href="../shrines/">⛩ ${t3(shrines.title)} →</a>` : ''}</p>
${foldButtons()}
${secs}
${FILM_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}${WORK_FOLD_JS}` }));
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
}

// 日本の庭園ページ（content/gardens/gardens.md）
if (gardens && gardens.items.length) {
  write('assets/maps/gardens.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#eef5ea"/><circle cx="47" cy="15" r="6" fill="#d23c2f"/><path d="M4 40 Q18 34 32 40 T60 40 V60 H4z" fill="#9cc9e3"/><path d="M8 47 Q16 44 24 47M36 53 Q44 50 52 53M14 55 Q20 53 26 55" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M14 42 Q32 24 50 42" stroke="#a23b2a" stroke-width="4" fill="none"/><path d="M20 36v-5M32 32v-6M44 36v-5" stroke="#a23b2a" stroke-width="2.5"/><path d="M15 34 V20" stroke="#6d4c41" stroke-width="3"/><ellipse cx="15" cy="20" rx="11" ry="4.5" fill="#558b2f"/><ellipse cx="17" cy="13" rx="8" ry="4" fill="#6fa23c"/><path d="M4 60 V46 Q12 44 15 60zM60 60 V48 Q52 46 48 60z" fill="#6b7b6a"/></svg>');
  const file = 'content/gardens/gardens.md';
  const intro = readIntro('content/gardens/_intro.md');
  const title = gardens.title;
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const para = o => LANGS.filter(l => o[l]).map(l => `<p class="l-${l}" lang="${l}">${inline(o[l])}</p>`).join('');
  const tag = t => `<em class="tag" style="background:${t.color}" title="${esc(t.en + ' / ' + t.es)}">${esc(t.ja)}</em>`;
  // 英語とスペイン語が同じとき（人名・年など）は1回だけ出す
  const row = (l, v) => v ? `<dt>${t3(l)}</dt><dd>${LANGS.filter(k => v[k] && (k === 'ja' || (v[k] !== v.ja && (k !== 'es' || v.es !== v.en)))).map(k => `<span class="l-${k}" lang="${k}">${esc(v[k])}</span>`).join('')}</dd>` : '';
  const areas = gardenAreas.filter(a => a.items.length);
  const cnt = k => gardens.items.filter(c => c.area === k || c.tags.includes(k)).length;
  const nav = `<div class="calfilter"><p class="cfh">${t3({ ja: '地域で絞り込む', en: 'Filter by region', es: 'Filtrar por región' })}</p><div class="regnav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', gardens.items.length, true)}${btnAreas.map(b => regionButton(b.key, b, b.color, cnt(b.key), false)).join('')}</div>
${prefJump(areas)}<p class="cfh" style="margin-top:10px">${t3({ ja: '種類で絞り込む', en: 'Filter by type', es: 'Filtrar por tipo' })}</p><div class="regnav">${GARDEN_TAGS.map(t => regionButton(t.k, t, t.color, cnt(t.k), false)).join('')}</div><p class="cfnone small" hidden>${t3({ ja: '該当する庭園はありません', en: 'No matching gardens', es: 'No hay jardines' })}</p></div>`;
  const place = c => {
    const rm = PREF_ROMA[Number(c.prefs[0]) - 1] || '', pl = c.place || { ja: '', en: '', es: '' };
    const full = c.pref + (c.pref === '北海道' ? '' : c.pref === '東京' ? '都' : /^(京都|大阪)$/.test(c.pref) ? '府' : '県');
    return { ja: `${full} ${pl.ja}`.trim(), en: [pl.en, rm].filter(Boolean).join(', '), es: [pl.es, { Tokyo: 'Tokio', Kyoto: 'Kioto' }[rm] || rm].filter(Boolean).join(', ') };
  };
  const card = c => {
    const links = c.links.map(k => { const s = spotBy[k]; if (!s) { errors.push(`${file} ${c.line}行目（${c.name.ja}）: リンク先「${k}」の観光スポットが見つかりません。`); return ''; } return `<a href="../spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean);
    const dl = row({ ja: '場所', en: 'Location', es: 'Ubicación' }, place(c)) + row({ ja: '作庭', en: 'Made by', es: 'Autor' }, c.maker) + row({ ja: 'つくられた時期', en: 'Period', es: 'Época' }, c.year) + row({ ja: '見学', en: 'Visiting', es: 'Visita' }, c.visit) + row({ ja: '行き方', en: 'Access', es: 'Cómo llegar' }, c.access);
    return `<article class="ev rel pl" id="${c.id}" data-k="${c.area} ${c.tags.join(' ')}">${itemFold(`<h3>${t3(c.name)}</h3>${infoLine('📍', c.place)}${c.tags.length ? `<p class="tags">${GARDEN_TAGS.filter(t => c.tags.includes(t.k)).map(tag).join('')}</p>` : ''}`, `<dl class="rdl">${dl}</dl><div class="evd">${para(c.desc)}</div>${c.urls.length ? `<p class="offsite">${c.urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3({ ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' })} ↗</a>`).join('')}</p>` : ''}${links.length ? `<p class="evlinks">→ ${links.join(' / ')}</p>` : ''}`)}</article>`;
  };
  const secs = prefSections(areas, card, { fold: true });
  write('gardens/index.html', layout({ depth: 1, title: `${title.ja} | ${title.en} | ${title.es}`, desc: title.en, body: `<nav class="crumbs"><a href="../">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a></nav>
<div class="head"><img class="minimap" src="../assets/maps/gardens.svg" alt="" width="120" height="120"><h1>${t3(title)}</h1></div>
${nav}
${intro ? `<section class="topic">${langBlocks(intro.body)}</section>` : ''}
<p class="animelinks">${koyo && koyo.items.length ? `<a class="btn kyo" href="../koyo/">🍁 ${t3(koyo.title)} →</a> ` : ''}${shrines ? `<a class="btn shr" href="../shrines/">⛩ ${t3(shrines.title)} →</a>` : ''}</p>
${foldButtons()}
${secs}
${FILM_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}${WORK_FOLD_JS}` }));
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
}

// 街歩きのテーマページ（PLACE_THEMES。content/<dir>/<dir>.md）
for (const th of placeThemes) {
  write(`assets/maps/${th.dir}.svg`, th.icon);
  if (th.items.some(c => c.national)) write('assets/maps/food-national.svg', th.items.find(c => c.national).kind?.icon || th.icon);
  const intro = readIntro(`content/${th.dir}/_intro.md`);
  const title = th.title;
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const para = o => LANGS.filter(l => o[l]).map(l => `<p class="l-${l}" lang="${l}">${inline(o[l])}</p>`).join('');
  const tag = t => `<em class="tag" style="background:${t.color}" title="${esc(t.en + ' / ' + t.es)}">${esc(t.ja)}</em>`;
  const who = t => `<em class="tag who" style="--c:${t.color}"><b lang="ja">${esc(t.ja)}</b><small>${esc(t.en)} / ${esc(t.es)}</small></em>`;
  // 英語とスペイン語が同じときは1回だけ出す
  const row = (l, v, small) => v ? `<dt>${t3(l)}</dt><dd>${LANGS.filter(k => v[k] && (k === 'ja' || (v[k] !== v.ja && (k !== 'es' || v.es !== v.en)))).map(k => `<span class="l-${k}" lang="${k}">${esc(v[k])}</span>`).join('')}${small ? `<small>${t3(small)}</small>` : ''}</dd>` : '';
  const areas = th.areas.filter(a => a.items.length);
  const cnt = k => th.items.filter(c => c.area === k || c.kind?.k === k || c.tags.includes(k) || c.who.includes(k)).length;
  const all = regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', th.items.length, true);
  const group = (g, label, bs) => `<p class="cfh"${g === (th.kinds ? 'd' : 'a') ? '' : ' style="margin-top:10px"'}>${t3(label)}</p><div class="regnav" data-g="${g}">${all}${bs.map(b => regionButton(b.k || b.key, b, b.color, cnt(b.k || b.key), false)).join('')}</div>`;
  const own = (th.kinds || []).filter(d => d.tags);
  // 選べるものがない絞り込み（例: ラーメン店を選んだときの客層）は .fgrp ごと隠れる（CROSS_FILTER_JS）
  const ownBox = own.map(d => `<details class="ownf fgrp" data-d="${d.k}" style="--c:${d.color}"><summary>${d.emoji} ${t3({ ja: `${d.ja}の種類・目印で絞り込む`, en: `${d.en}: type & features`, es: `${d.es}: tipo y características` })}</summary>${group(`${d.idp}k`, { ja: '種類で選ぶ', en: 'Filter by type', es: 'Filtrar por tipo' }, d.tags)}${group(`${d.idp}w`, d.marks.filter, d.marks.tags)}</details>`).join('');
  const nav = `<div class="calfilter">${th.kinds ? group('d', { ja: `${th.kinds.map(d => d.key).join('・')}から選ぶ`, en: 'Food streets, restaurants or ramen shops', es: 'Zonas gastronómicas, restaurantes o ramen' }, th.kinds.map(d => ({ ...d, ja: `${d.emoji} ${d.ja}` }))) : ''}${group('a', { ja: '地域で絞り込む', en: 'Filter by region', es: 'Filtrar por región' }, areas.some(a => a.key === 'national') ? [NATIONAL, ...btnAreas] : btnAreas)}
${prefJump(areas.filter(a => a.key !== 'national'))}${ownBox}<div class="fgrp">${group('k', { ja: '種類で絞り込む', en: 'Filter by type', es: 'Filtrar por tipo' }, th.tags)}</div>
<div class="fgrp">${group('w', th.marks?.filter || { ja: '客層の目安で絞り込む', en: 'Filter by who it suits (a rough guide)', es: 'Filtrar por público (orientativo)' }, whoTags(th))}</div><p class="small">${t3(th.marks?.help || (own.length ? { ja: 'ボタンは組み合わせて選べます。もう一度押すと外れます。', en: 'You can combine the buttons. Tap again to clear.', es: 'Puede combinar los botones. Pulse otra vez para quitar el filtro.' } : { ja: '地域・種類・客層は組み合わせて選べます。もう一度押すと外れます。', en: 'You can combine region, type and audience. Tap again to clear.', es: 'Puede combinar región, tipo y público. Pulse otra vez para quitar el filtro.' }))}</p><p class="cfnone small" hidden>${t3({ ja: '該当する場所はありません', en: 'No matching places', es: 'No hay resultados' })}</p></div>`;
  const place = c => {
    if (c.national) return c.place;
    const p = prefName(c), pl = c.place || { ja: '', en: '', es: '' };
    return { ja: `${p.ja} ${pl.ja}`.trim(), en: [pl.en, p.short.en].filter(Boolean).join(', '), es: [pl.es, p.short.es].filter(Boolean).join(', ') };
  };
  // 開くと見える所。「####」でまとめた店（subs）は、その中でもう一段折りたたむ
  const detail = c => {
    const links = c.links.map(k => { const s = spotBy[k]; if (!s) { errors.push(`${c.file} ${c.line}行目（${c.name.ja}）: リンク先「${k}」の観光スポットが見つかりません。`); return ''; } return `<a href="../spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean);
    const dl = row({ ja: '場所', en: 'Location', es: 'Ubicación' }, place(c)) + row({ ja: '規模', en: 'Size', es: 'Tamaño' }, c.size) + row({ ja: '行き方', en: 'Access', es: 'Cómo llegar' }, c.access, c.accessCheck && ACCESS_CHECK) + row({ ja: '営業時間', en: 'Hours', es: 'Horario' }, c.hours) + row({ ja: '予算の目安', en: 'Budget', es: 'Presupuesto' }, c.budget) + row({ ja: '支払い', en: 'Payment', es: 'Pago' }, c.pay) + row({ ja: '選んだ理由', en: 'Why it is listed', es: 'Por qué está aquí' }, c.reason) + row(th.noteLabel || { ja: 'お知らせ', en: 'Notice', es: 'Aviso' }, c.note);
    return `${th.descHead ? `<p class="deschead">${t3(th.descHead)}</p>` : ''}<div class="evd">${para(c.desc)}</div>${c.who.length ? `<div class="whobox"><p class="whoh">${t3(placeMarks(th, c)?.head || { ja: '客層の目安', en: 'Who it suits', es: 'Público' })}</p><p class="tags">${placeWho(th, c).map(who).join('')}</p>${c.hint ? para(c.hint) : ''}</div>` : ''}<dl class="rdl">${dl}</dl>${c.subs.length ? `<div class="subs">${c.subs.map(x => `<div class="sub"><details class="wfold"><summary><div><h4>${t3(x.name)}</h4>${infoLine('📍', x.place)}</div></summary>${detail({ ...x, pref: c.pref, prefs: c.prefs })}</details></div>`).join('')}</div>` : ''}${c.urls.length ? `<p class="offsite">${c.urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3({ ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' })} ↗</a>`).join('')}</p>` : ''}${c.shops.length ? `<p class="offsite">${c.shops.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3({ ja: '店舗一覧', en: 'Find a branch', es: 'Buscar un local' })} ↗</a>`).join('')}</p>` : ''}${links.length ? `<p class="evlinks">→ ${links.join(' / ')}</p>` : ''}`;
  };
  const card = c => `<article class="ev rel pl" id="${c.id}"${c.kind ? ` style="--c:${c.kind.color}"` : ''} data-k="${[c.area, ...(c.kind ? [c.kind.k] : []), ...c.tags, ...c.who].join(' ')}"><details class="wfold"><summary><div><h3>${t3(c.name)}</h3>${c.place ? `<p class="small wplace">📍 ${esc(c.place.ja)}${c.place.en !== c.place.ja ? ` / ${esc(c.place.en)}` : ''}</p>` : ''}${c.tags.length ? `<p class="tags">${c.kind ? `<em class="tag kind">${c.kind.emoji} ${esc(c.kind.key)}</em>` : ''}${placeTags(th, c).map(tag).join('')}</p>` : ''}</div></summary>${detail(c)}</details></article>`;
  // 区分に byCity があれば、その県は市町村ごとの見出しを付ける。枠は県と同じ .prefg なので、絞り込みで件数も変わる
  const cities = (d, items) => {
    const how = d.byCity?.[items[0].pref];
    if (!how) return items.map(card).join('');
    const cs = [];
    for (const c of [...items].sort((p, q) => p.n - q.n)) { const k = c.place?.ja || ''; let g = cs.find(g => g.k === k); if (!g) cs.push(g = { k, name: c.place || PREF_NONE, id: `city-${c.prefs[0]}-${cs.length + 1}`, items: [] }); g.items.push(c); }
    if (how === 'yomi') for (const g of cs) g.items.sort((p, q) => jaCollator.compare(p.yomi, q.yomi));
    return `<nav class="prefnav" aria-label="${esc(items[0].pref)}の市町村">${cs.map(g => `<a href="#${g.id}"><b>${esc(g.name.ja)}</b> <small>${esc(g.name.en)}</small></a>`).join('')}</nav>${cs.map(g => `<div class="prefg" id="${g.id}"><h5 class="prefh">${t3(g.name)}<i class="prefn">${g.items.length}</i></h5>${g.items.map(card).join('')}</div>`).join('')}`;
  };
  // kinds のあるページは、県の中を区分（飲食街・レストラン・ラーメン店）の見出しで分ける
  const cards = items => {
    if (!th.kinds) return items.map(card).join('');
    return th.kinds.map(d => ({ d, its: items.filter(c => c.kind === d) })).filter(g => g.its.length).map(({ d, its }) => `<div class="prefg kindg" style="--c:${d.color}"><h4 class="kindh">${d.emoji} ${t3(d)}<i class="prefn">${its.length}</i></h4>${cities(d, its)}</div>`).join('');
  };
  for (const c of th.items) for (const old of c.moved || []) movedPage(old, `${th.dir}/#${c.id}`, c.name);
  const others = placeThemes.filter(o => o !== th && !o.sacred === !th.sacred).map(o => `<a class="btn" href="../${o.dir}/">${o.emoji} ${t3(o.title)} →</a>`).concat((th.more || []).map(m => `<a class="btn" href="../${m.href}">${m.emoji} ${t3(m)} →</a>`)).join(' ');
  write(`${th.dir}/index.html`, layout({ depth: 1, title: `${title.ja} | ${title.en} | ${title.es}`, desc: title.en, body: `<nav class="crumbs"><a href="../">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a></nav>
<div class="head"><img class="minimap" src="../assets/maps/${th.dir}.svg" alt="" width="120" height="120"><h1>${t3(title)}</h1></div>
${nav}
${intro ? `<section class="topic">${langBlocks(intro.body)}</section>` : ''}
${others ? `<p class="animelinks">${others}</p>` : ''}
${foldButtons()}
${prefSections(areas, card, { fold: true, cards })}
${CROSS_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}${WORK_FOLD_JS}` }));
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
}

// 旧「全国の人気ラーメン店」（/ramen/）は「全国食べ歩き」に統合した。古いリンクは、ラーメン店だけを表示した状態へ送る（#ramen12 のような店の番号も引き継ぐ）
movedPage('ramen', 'dining/?d=d-ramen', { ja: '全国食べ歩き（ラーメン店）', en: 'Food Walks across Japan (ramen shops)' });

// 日本の神社仏閣ページ
if (shrines) {
  const home = t3({ ja: 'トップ', en: 'Home', es: 'Inicio' });
  write('assets/maps/shrines.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><path d="M6 14 Q32 8 58 14 L57 19 Q32 14 7 19z" fill="#d23c2f"/><rect x="12" y="24" width="40" height="4" fill="#d23c2f"/><rect x="16" y="18" width="5" height="40" fill="#d23c2f"/><rect x="43" y="18" width="5" height="40" fill="#d23c2f"/><rect x="29" y="19" width="6" height="5" fill="#d23c2f"/><rect x="14" y="56" width="9" height="3" fill="#333"/><rect x="41" y="56" width="9" height="3" fill="#333"/></svg>');
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const KT = { jinja: { ja: '神社', en: 'Shrine', es: 'Santuario', i: '⛩' }, tera: { ja: '寺', en: 'Temple', es: 'Templo', i: '卍' }, seichi: { ja: '聖地', en: 'Sacred site', es: 'Lugar sagrado', i: '◎' } };
  const DL = { pref: { ja: '都道府県', en: 'Prefecture', es: 'Prefectura' }, deity: { ja: 'まつる神・仏', en: 'Enshrined', es: 'Venerado' } };
  const para = o => LANGS.filter(l => o?.[l]).map(l => `<p class="l-${l}" lang="${l}">${esc(o[l])}</p>`).join('');
  const areas = foodAreas.map(a => ({ ...a, items: shrines.items.filter(it => a.prefs.includes(it.prefs[0])).map(it => ({ ...it, pref: prefShort(it.prefs[0]) })).sort((p, q) => Number(p.prefs[0]) - Number(q.prefs[0])) })).filter(a => a.items.length);
  const RM = 'Hokkaido,Aomori,Iwate,Miyagi,Akita,Yamagata,Fukushima,Ibaraki,Tochigi,Gunma,Saitama,Chiba,Tokyo,Kanagawa,Niigata,Toyama,Ishikawa,Fukui,Yamanashi,Nagano,Gifu,Shizuoka,Aichi,Mie,Shiga,Kyoto,Osaka,Hyogo,Nara,Wakayama,Tottori,Shimane,Okayama,Hiroshima,Yamaguchi,Tokushima,Kagawa,Ehime,Kochi,Fukuoka,Saga,Nagasaki,Kumamoto,Oita,Miyazaki,Kagoshima,Okinawa'.split(',');
  const prefName = id => { const en = RM[Number(id) - 1] || ''; return { ja: map.prefs[id].ja, en, es: ({ Tokyo: 'Tokio', Kyoto: 'Kioto' })[en] || en }; };
  const card = it => {
    const k = KT[it.kind] || KT.jinja;
    const spots = it.links.map(key => { const s = spotBy[key]; if (!s) { errors.push(`content/shrines/shrines.md（${it.name.ja}）: リンク先「${key}」の観光スポットが見つかりません。`); return null; } return s; }).filter(Boolean);
    const pn = it.prefs.map(prefName);
    const dl = it.deity ? `<dt>${t3(DL.deity)}</dt><dd>${t3(it.deity)}</dd>` : '';
    const pl = `<p class="shpref">📍 ${esc(pn.map(p => p.ja).join('・'))} <small>${esc(pn.map(p => p.en).join(', '))}</small></p>`;
    const urls = [...new Set([...(it.official ? [it.official] : []), ...(spots.length ? String(spots[0].meta['公式サイト'] || '').split(/[,、，]\s*/).map(x => x.trim()).filter(Boolean).slice(0, 1) : [])])];
    return `<article class="ev rel pl shr k-${it.kind}" id="${it._id}" data-k="${it.kind}">${itemFold(`<h3>${t3(it.name)}</h3><p class="tags"><em class="tag t-${it.kind}">${k.i} ${esc(k.ja)} · ${esc(k.en)}</em></p>`, `${pl}${dl ? `<dl class="rdl">${dl}</dl>` : ''}<div class="evd">${para(it.desc)}</div>${it.subs.map(x => `<div class="shsub"><h4>${t3(x.name)}</h4><div class="evd">${para(x.desc)}</div></div>`).join('')}${spots.length ? `<p class="evlinks">→ ${spots.map(s => `<a href="../spots/${s.region.key}/${s.slug}/">${esc(s.name.ja)}</a>`).join(' / ')}</p>` : ''}${urls.length ? `<p class="evlinks">${urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3(OFFICIAL_T)} ↗</a>`).join(' ')}</p>` : ''}`)}</article>`;
  };
  // 同じ「エリア」（例 鎌倉）の寺社は、最初に出てくる位置に小見出し付きでまとめる。県名と同じエリア（京都・大阪・奈良など）は県の見出しと重なるので枠を付けない
  const blocks = (items, pref) => { const seen = new Set(); return items.map(it => {
    if (!it.area || it.area.ja === pref.short.ja) return card(it);
    if (seen.has(it.area.ja)) return '';
    seen.add(it.area.ja);
    const grp = items.filter(x => x.area?.ja === it.area.ja);
    return `<div class="sharea"><p class="sharea-h">${t3(it.area)}<span class="n">${grp.length}</span></p>${grp.map(card).join('')}</div>`;
  }).join(''); };
  const guideHtml = shrines.guide.map((g, i) => {
    const blk = l => { const a = g.lines[l]; if (!a.length) return ''; return langBox(l, a.length > 1 ? `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${esc(a[0])}</p>`); };
    return i ? `<details class="topic shg"><summary><h2>${t3(g.name)}</h2></summary>${LANGS.map(blk).join('')}</details>` : `<section class="topic shg first"><h2>${t3(g.name)}</h2>${LANGS.map(blk).join('')}</section>`;
  }).join('');
  const kindBtns = `<div class="calfilter"><p class="cfh">${t3({ ja: '種類で絞り込む', en: 'Filter by type', es: 'Filtrar por tipo' })}</p><div class="regnav knav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', shrines.items.length, true)}${Object.entries(KT).map(([key, k]) => regionButton(key, k, key === 'jinja' ? '#d23c2f' : key === 'tera' ? '#7b5e3b' : '#00897b', shrines.items.filter(x => x.kind === key).length, false)).join('')}</div></div>`;
  const sections = prefSections(areas, card, { fold: true, cards: blocks });
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
  write('shrines/index.html', layout({ depth: 1, title: `${shrines.title.ja} | ${shrines.title.en} | ${shrines.title.es}`, desc: shrines.title.en, body: `<nav class="crumbs"><a href="../">${home}</a></nav>
<div class="head"><img class="minimap" src="../assets/maps/shrines.svg" alt="" width="120" height="120"><h1>${t3(shrines.title)}</h1></div>
${regionFilterNav(areas).replace(/<\/div>$/, `${prefJump(areas)}</div>`)}
${kindBtns}
<p class="animelinks">${religion ? `<a class="btn" href="../religion/">${t3(religion.title)} →</a> ` : ''}${bwords ? `<a class="btn" href="../religion/words/">${t3(bwords.title)} →</a>` : ''}${placeThemes.filter(th => th.sacred).map(th => ` <a class="btn" href="../${th.dir}/">${th.emoji} ${t3(th.title)} →</a>`).join('')}</p>
${guideHtml}
${foldButtons()}
<div class="rlist shlist">${sections}</div>
<p id="shnone" class="small" hidden>${t3({ ja: '該当なし', en: 'No matches', es: 'Sin resultados' })}</p>
<script>(function(){var r='all',k='all',rb=document.querySelectorAll('.regnav:not(.knav) button'),kb=document.querySelectorAll('.knav button'),none=document.getElementById('shnone');function cnt(rr,kk){var n=0;document.querySelectorAll('.shlist section').forEach(function(sec){if(rr!=='all'&&sec.dataset.r!==rr)return;sec.querySelectorAll('article').forEach(function(a){if(kk==='all'||a.dataset.k===kk)n++;});});return n;}function counts(){rb.forEach(function(b){var n=cnt(b.dataset.r,k);b.querySelector('i').textContent=n;b.disabled=!n;});kb.forEach(function(b){var n=cnt(r,b.dataset.r);b.querySelector('i').textContent=n;b.disabled=!n;});}function apply(push){if(cnt(r,k)===0){if(cnt(r,'all'))k='all';else r='all';}counts();rb.forEach(function(b){b.setAttribute('aria-pressed',b.dataset.r===r?'true':'false');});kb.forEach(function(b){b.setAttribute('aria-pressed',b.dataset.r===k?'true':'false');});var any=false;document.querySelectorAll('.shlist section').forEach(function(sec){var n=0;sec.querySelectorAll('article').forEach(function(a){var ok=(r==='all'||sec.dataset.r===r)&&(k==='all'||a.dataset.k===k);a.hidden=!ok;if(ok)n++;});sec.querySelectorAll('.prefg,.sharea').forEach(function(g){var m=g.querySelectorAll('article:not([hidden])').length;g.hidden=!m;var c=g.querySelector('.prefn,.sharea-h .n');if(c)c.textContent=m;var j=g.id&&sec.querySelector('.prefnav a[href="#'+g.id+'"]');if(j)j.hidden=!m;});sec.hidden=!n;if(n)any=true;});none.hidden=any;if(push){var u=new URL(location.href);r==='all'?u.searchParams.delete('r'):u.searchParams.set('r',r);k==='all'?u.searchParams.delete('k'):u.searchParams.set('k',k);history.replaceState(null,'',u);}}function jump(){var s=document.querySelector('.shlist section:not([hidden])');if(!s)return;var d=s.querySelector('details.fold');if(d)d.open=true;s.scrollIntoView({behavior:'smooth',block:'start'});}rb.forEach(function(b){b.addEventListener('click',function(){r=b.dataset.r;apply(true);if(r!=='all')jump();});});kb.forEach(function(b){b.addEventListener('click',function(){k=b.dataset.r;apply(true);jump();});});var q=new URLSearchParams(location.search);if(q.get('r')&&document.querySelector('.regnav button[data-r="'+q.get('r')+'"]'))r=q.get('r');if(q.get('k')&&document.querySelector('.knav button[data-r="'+q.get('k')+'"]'))k=q.get('k');apply(false);})();</script>${PREF_JUMP_JS}${FOLD_JS}${WORK_FOLD_JS}` }));
}

// 仏教用語と派生語のページ
if (bwords) {
  const home = t3({ ja: 'トップ', en: 'Home', es: 'Inicio' });
  write('assets/maps/bwords.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><path d="M32 10 C 26 18, 26 26, 32 32 C 38 26, 38 18, 32 10z" fill="#e57373"/><path d="M32 32 C 24 30, 16 24, 12 18 C 20 18, 28 24, 32 32z" fill="#f48fb1"/><path d="M32 32 C 40 30, 48 24, 52 18 C 44 18, 36 24, 32 32z" fill="#f48fb1"/><path d="M14 36 h36 a4 4 0 0 1 0 0 v16 a3 3 0 0 1 -3 3 h-30 a3 3 0 0 1 -3 -3z" fill="#7b5e3b"/><text x="32" y="51" font-size="14" text-anchor="middle" fill="#fff" font-family="serif" font-weight="bold">あ A</text></svg>');
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const GCOL = ['#7b5e3b', '#c9a227', '#00897b', '#d23c2f', '#8e24aa', '#1e88e5', '#546e7a'];
  const FL = { meaning: { ja: '意味', en: 'Meaning', es: 'Significado' }, orig: { ja: 'もとの意味（仏教）', en: 'Original Buddhist meaning', es: 'Significado budista original' }, now: { ja: '今の意味', en: 'Meaning today', es: 'Significado actual' }, ex: { ja: '例', en: 'Example', es: 'Ejemplo' } };
  const para = o => LANGS.filter(l => o?.[l]).map(l => `<p class="l-${l}" lang="${l}">${esc(o[l])}</p>`).join('');
  const linkHtml = (arr, where) => { const ls = arr.map(k => { const s = spotBy[k]; if (!s) { errors.push(`content/religion/buddhist-words.md（${where}）: リンク先「${k}」の観光スポットが見つかりません。`); return ''; } return `<a href="../../spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean); return ls.length ? `<p class="evlinks">→ ${ls.join(' / ')}</p>` : ''; };
  const nav = bwords.groups.map((g, i) => `<a href="#g${i + 1}" style="--c:${GCOL[i % GCOL.length]}">${esc(g.name.ja)}</a>`).join('');
  const groups = bwords.groups.map((g, i) => {
    const toc = g.items.length > 3 ? `<p class="rtoc">${g.items.map((it, j) => `<a href="#g${i + 1}-${j + 1}">${esc(it.name.ja.replace(/（.*?）/g, ''))}</a>`).join('')}</p>` : '';
    const items = g.items.map((it, j) => {
      const dl = Object.keys(FL).filter(k => it.f[k]).map(k => `<dt>${t3(FL[k])}</dt><dd>${para(it.f[k])}</dd>`).join('');
      const sub = [it.yomi, it.src ? `${it.src}` : ''].filter(Boolean).map(esc).join(' · ');
      return `<article class="ev rel pl bw" id="g${i + 1}-${j + 1}" data-q="${esc([it.name.ja, it.name.en, it.name.es, it.yomi || '', it.src || ''].join(' ').toLowerCase())}">${itemFold(`<h3>${t3(it.name)}</h3>${sub ? `<p class="bwyomi">${sub}</p>` : ''}`, `${dl ? `<dl class="rdl bwdl">${dl}</dl>` : ''}${linkHtml(it.links, it.name.ja)}`)}</article>`;
    }).join('');
    return foldSection({ id: `g${i + 1}`, color: GCOL[i % GCOL.length], name: g.name, n: g.items.length }, `<div class="gabout">${g.desc ? aboutBox(`<div class="evd">${para(g.desc)}</div>`) : ''}${linkHtml(g.links, g.name.ja)}${toc}</div>${items}`);
  }).join('');
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
  const ph = '言葉をさがす · Search · Buscar';
  write('religion/words/index.html', layout({ depth: 2, title: `${bwords.title.ja} | ${bwords.title.en} | ${bwords.title.es}`, desc: bwords.title.en, body: `<nav class="crumbs"><a href="../../">${home}</a>${religion ? ` › <a href="../">${esc(religion.title.ja)}</a>` : ''}</nav>
<h1>${t3(bwords.title)}</h1>
${bwords.intro.ja ? `<div class="small legend">${para(bwords.intro)}</div>` : ''}
${religion ? `<p class="animelinks"><a class="btn" href="../">${t3(religion.title)} →</a></p>` : ''}
<p class="bwsearch"><input type="search" id="bwq" placeholder="${ph}" aria-label="${ph}"></p>
<nav class="eranav">${nav}</nav>
${foldButtons()}
${groups}
<p id="bwnone" class="small" hidden>${t3({ ja: '見つかりませんでした', en: 'No matches', es: 'Sin resultados' })}</p>
<script>(function(){var q=document.getElementById('bwq'),none=document.getElementById('bwnone');q.addEventListener('input',function(){var v=q.value.trim().toLowerCase(),any=false;document.querySelectorAll('.relg').forEach(function(sec){var n=0;sec.querySelectorAll('article.bw').forEach(function(a){var ok=!v||a.dataset.q.indexOf(v)>=0||a.textContent.toLowerCase().indexOf(v)>=0;a.hidden=!ok;if(ok)n++;});sec.hidden=!!v&&!n;sec.querySelector('.gabout').hidden=!!v;sec.querySelector('.foldn b').textContent=n;sec.querySelector('details.fold').open=!!v;if(n)any=true;});none.hidden=any;});})();</script>${FOLD_JS}${WORK_FOLD_JS}` }));
}

// おすすめモデルコースのページ
if (courses.length) {
  write('assets/maps/course.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><path d="M14 50 C 22 38, 18 30, 30 28 S 44 18, 50 12" fill="none" stroke="#bbb" stroke-width="3" stroke-dasharray="5 4"/><circle cx="14" cy="50" r="6" fill="#d23c2f"/><circle cx="30" cy="28" r="5" fill="#f9a825"/><path d="M50 4 a8 8 0 0 1 8 8 c0 6 -8 14 -8 14 s-8 -8 -8 -14 a8 8 0 0 1 8 -8z" fill="#1e88e5"/><circle cx="50" cy="12" r="3" fill="#fff"/></svg>');
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const MV = { '徒歩': ['🚶', { ja: '徒歩', en: 'Walk', es: 'A pie' }], '電車': ['🚃', { ja: '電車', en: 'Train', es: 'Tren' }], '地下鉄': ['🚇', { ja: '地下鉄', en: 'Subway', es: 'Metro' }], 'バス': ['🚌', { ja: 'バス', en: 'Bus', es: 'Autobús' }], 'タクシー': ['🚕', { ja: 'タクシー', en: 'Taxi', es: 'Taxi' }] };
  const SCOL = ['#546e7a', '#d23c2f', '#1e88e5', '#00897b', '#8e24aa'];
  const para = o => LANGS.flatMap(l => (o[l] || []).map(x => `<p class="l-${l}" lang="${l}">${inline(x)}</p>`)).join('');
  const one = o => o ? LANGS.filter(l => o[l]).map(l => `<span class="l-${l}" lang="${l}">${esc(o[l])}</span>`).join('') : '';
  for (const c of courses) {
    const r = regionByKey[c.key];
    if (!r) { errors.push(`content/courses/${c.key}.md: 地域「${c.key}」が見つかりません（ファイル名か region: を確認）。`); continue; }
    const steps = (arr, where) => arr.length ? `<ol class="tl">${arr.map(st => {
      if (st.move !== undefined) {
        const mv = MV[st.move]; if (!mv) errors.push(`content/courses/${c.key}.md（${where}）: 移動の手段「${st.move}」は使えません（徒歩・電車・地下鉄・バス・タクシー）。`);
        return `<li class="mv"><span class="ic">${mv ? mv[0] : '→'}</span><div><b class="mvn">${mv ? t3(mv[1]) : esc(st.move)}</b> <span class="mvt">${one(st.text)}</span></div></li>`;
      }
      let nm;
      if (st.spot) { const s = spotBy[st.spot]; if (!s) { errors.push(`content/courses/${c.key}.md（${where}）: スポット「${st.spot}」が見つかりません。`); nm = esc(st.spot); } else nm = `<a href="../../spots/${st.spot}/">${t3(s.name)}</a>`; }
      else nm = `<span class="free">${t3(st.name)}</span>`;
      return `<li class="stop${st.spot ? '' : ' plain'}">${st.time ? `<span class="tm">${esc(st.time)}</span>` : '<span class="tm">・</span>'}<div><div class="nm">${nm}</div>${st.note ? `<div class="note">${one(st.note)}</div>` : ''}</div></li>`;
    }).join('')}</ol>` : '';
    const nav = c.sections.map((s, i) => `<a href="#c${i + 1}" style="--c:${SCOL[i % SCOL.length]}">${esc(s.name.ja)}</a>`).join('');
    // 説明文だけのまとまり（まず知っておきたいこと など）は言語ごとに、プランは プラン・1日 の二段で折りたたむ
    const secs = c.sections.map((s, i) => {
      const id = `c${i + 1}`, color = SCOL[i % SCOL.length];
      if (!s.steps.length && !s.days.length) return `<section class="era month course" id="${id}" style="--c:${color}"><div class="erahead"><h2>${t3(s.name)}</h2></div>
<div class="coursenote">${langBlocks(Object.fromEntries(LANGS.map(l => [l, (s.desc[l] || []).join('\n\n')])))}</div></section>`;
      return foldSection({ id, cls: 'month course', color, name: s.name, n: s.days.length ? 0 : s.steps.filter(st => st.move === undefined).length },
        `${s.desc.ja.length ? aboutBox(`<div class="evd">${para(s.desc)}</div>`) : ''}${steps(s.steps, s.name.ja)}${s.days.map((d, j) => `<article class="ev day pl" id="${id}-${j + 1}">${itemFold(`<h3>${t3(d.name)}</h3>`, `${d.desc.ja.length ? `<div class="evd">${para(d.desc)}</div>` : ''}${steps(d.steps, d.name.ja)}`)}</article>`).join('')}`);
    }).join('');
    write(`courses/${c.key}/index.html`, layout({ depth: 2, title: `${c.title.ja} | ${c.title.en} | ${c.title.es}`, desc: c.title.en, body: `<nav class="crumbs"><a href="../../">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a> › <a href="../../regions/${r.key}/">${esc(r.name.ja)}</a></nav>
<h1>${t3(c.title)}</h1>
<p class="small legend">${Object.values(MV).map(m => `${m[0]} ${esc(m[1].ja)}`).join('　')}</p>
<nav class="eranav">${nav}</nav>
${foldButtons()}
${secs}
${FOLD_JS}${WORK_FOLD_JS}` }));
  }
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
}

// おすすめレストランのページ: ジャンルごとと1店ごとの二段の折りたたみ（食べ歩き・ショッピングのページと同じ見せ方）
if (restaurants.length) {
  write('assets/maps/restaurant.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><path d="M10 34 h44 a22 22 0 0 1 -44 0z" fill="#d23c2f"/><rect x="8" y="31" width="48" height="4" rx="2" fill="#7b5e3b"/><path d="M40 8 L50 30" stroke="#7b5e3b" stroke-width="3" stroke-linecap="round"/><path d="M46 8 L54 30" stroke="#7b5e3b" stroke-width="3" stroke-linecap="round"/><path d="M22 22 q4 -6 0 -12 M30 22 q4 -6 0 -12" fill="none" stroke="#bbb" stroke-width="2.5" stroke-linecap="round"/></svg>');
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const GC = ['#d23c2f', '#558b2f', '#8d6e63', '#ef6c00', '#1e88e5', '#00897b', '#6d4c41', '#8e24aa'];
  const para = o => LANGS.filter(l => o[l]).map(l => `<p class="l-${l}" lang="${l}">${inline(o[l])}</p>`).join('');
  const L = { area: { ja: 'エリア', en: 'Area', es: 'Zona' }, budget: { ja: '予算', en: 'Budget', es: 'Presupuesto' }, booking: { ja: '予約', en: 'Booking', es: 'Reserva' } };
  for (const c of restaurants) {
    const r = regionByKey[c.key];
    if (!r) { errors.push(`content/restaurants/${c.key}.md: 地域「${c.key}」が見つかりません。`); continue; }
    const nav = c.genres.map((g, i) => `<a href="#r${i + 1}" style="--c:${GC[i % GC.length]}">${esc(g.name.ja)}</a>`).join('');
    const secs = c.genres.map((g, i) => `<section class="era month relg" id="r${i + 1}" style="--c:${GC[i % GC.length]}"><details class="fold"><summary class="erahead"><h2>${foldText(g.name)}</h2><span class="foldn"><b>${g.items.length}</b>件</span></summary>
<div class="events">${g.desc.ja ? aboutBox(`<div class="evd">${para(g.desc)}</div>`) : ''}${g.items.map((it, j) => {
      const links = it.links.map(k => { const s = spotBy[k]; if (!s) { errors.push(`content/restaurants/${c.key}.md（${it.name.ja}）: スポット「${k}」が見つかりません。`); return ''; } return `<a href="../../spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean);
      const dl = [it.area ? `<dt>${t3(L.area)}</dt><dd>${t3(it.area)}</dd>` : '', it.budget ? `<dt>${t3(L.budget)}</dt><dd class="yen">${esc(it.budget)}</dd>` : '', it.booking ? `<dt>${t3(L.booking)}</dt><dd>${t3(it.booking)}</dd>` : ''].join('');
      return `<article class="ev rel pl" id="r${i + 1}-${j + 1}"><details class="wfold"><summary><div><h3>${t3(it.name)}</h3>${it.area || it.budget ? `<p class="small wplace">${[it.area ? `📍 ${esc(it.area.ja)}${it.area.en !== it.area.ja ? ` / ${esc(it.area.en)}` : ''}` : '', it.budget ? `<span class="yen">${esc(it.budget)}</span>` : ''].filter(Boolean).join('　')}</p>` : ''}</div></summary>${dl ? `<dl class="rdl">${dl}</dl>` : ''}<div class="evd">${para(it.desc)}</div>${(it.urls || []).length ? `<p class="offsite">${it.urls.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${t3({ ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' })}${it.urls.length > 1 ? ` <small>(${esc(u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, ''))})</small>` : ''} ↗</a>`).join('')}</p>` : ''}${links.length ? `<p class="evlinks">→ ${links.join(' / ')}</p>` : ''}</details></article>`;
    }).join('')}</div></details></section>`).join('');
    write(`restaurants/${c.key}/index.html`, layout({ depth: 2, title: `${c.title.ja} | ${c.title.en} | ${c.title.es}`, desc: c.title.en, body: `<nav class="crumbs"><a href="../../">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a> › <a href="../../regions/${r.key}/">${esc(r.name.ja)}</a></nav>
<h1>${t3(c.title)}</h1>
${c.note.ja ? `<section class="topic">${langBlocks(c.note)}</section>` : ''}
<nav class="eranav">${nav}</nav>
${foldButtons()}
${secs}
${FOLD_JS}${WORK_FOLD_JS}` }));
  }
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
}

// 聖地・ロケ地ページ: テーマのボタンを押したら、そのテーマの説明を出す
const THEME_DESC_JS = `<script>(function(){function show(){var on=document.querySelector('.regnav button[aria-pressed="true"]');document.querySelectorAll('.themedesc').forEach(function(d){d.hidden=!on||d.dataset.t!==on.dataset.r;});}document.querySelectorAll('.regnav button').forEach(function(b){b.addEventListener('click',show);});show();})();</script>`;
// 日本のアニメ史・宮崎駿ページ（同じ書き方・同じ見た目）、聖地・ロケ地ページ（pilgrimagePage）
// 時期ごと・作品ごとの二段の折りたたみ
function animePage(anime, out, depth, crumbs, extraTop) {
  const up = '../'.repeat(depth);
  const home = t3({ ja: 'トップ', en: 'Home', es: 'Inicio' });
  if (depth === 1 && anime.kind !== 'film') write('assets/maps/anime.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><rect x="8" y="16" width="48" height="34" rx="5" fill="#1e88e5"/><rect x="12" y="20" width="40" height="26" rx="3" fill="#e3f2fd"/><path d="M27 26 L40 33 L27 40 Z" fill="#d23c2f"/><path d="M24 16 L18 8 M40 16 L46 8" stroke="#555" stroke-width="3" stroke-linecap="round"/><rect x="20" y="50" width="24" height="4" rx="2" fill="#555"/></svg>');
  const spotBy = Object.fromEntries(allSpots.map(s => [`${s.region.key}/${s.slug}`, s]));
  const isFilm = anime.kind === 'film', isPilgrimage = anime.kind === 'pilgrimage';
  const TY = isFilm ? { '時代劇': { k: 'jidai', ja: '時代劇', en: 'Period drama', es: 'Drama de época' }, '現代劇': { k: 'gendai', ja: '現代劇', en: 'Contemporary drama', es: 'Drama contemporáneo' }, '怪獣・特撮': { k: 'kaiju', ja: '怪獣・特撮', en: 'Kaiju & special effects', es: 'Kaiju y efectos especiales' }, 'ホラー': { k: 'horror', ja: 'ホラー', en: 'Horror', es: 'Terror' }, '記録映画': { k: 'docu', ja: '記録映画', en: 'Documentary', es: 'Documental' } } : { 'テレビ': { k: 'tv', ja: 'テレビ', en: 'TV', es: 'TV' }, '映画': { k: 'film', ja: '映画', en: 'Film', es: 'Cine' }, 'その他': { k: 'other', ja: 'その他', en: 'Other', es: 'Otro' } };
  const TG = { '男子': { k: 'boys', ja: '男子向け', en: 'For boys', es: 'Para chicos' }, '女子': { k: 'girls', ja: '女子向け', en: 'For girls', es: 'Para chicas' }, '両方': { k: 'all', ja: '男女とも', en: 'For all', es: 'Para todos' } };
  const FEST = [{ k: 'oscar', re: /(?<!英国)アカデミー賞/, ja: 'アカデミー賞', en: 'Academy Awards', es: 'Premios Óscar' }, { k: 'cannes', re: /カンヌ/, ja: 'カンヌ', en: 'Cannes', es: 'Cannes' }, { k: 'venice', re: /ヴェネツィア/, ja: 'ヴェネツィア', en: 'Venice', es: 'Venecia' }, { k: 'berlin', re: /ベルリン/, ja: 'ベルリン', en: 'Berlin', es: 'Berlín' }, { k: 'otherfest', re: /^(?!.*((?<!英国)アカデミー賞|カンヌ|ヴェネツィア|ベルリン)).*(映画祭|英国アカデミー|ゴールデングローブ)/, ja: 'その他の国際賞', en: 'Other international awards', es: 'Otros premios internacionales' }];
  const ACOL = ['#6d4c41', '#d23c2f', '#ef6c00', '#f9a825', '#43a047', '#1e88e5', '#5c6bc0', '#8e24aa'];
  const para = o => LANGS.filter(l => o[l]).map(l => `<p class="l-${l}" lang="${l}">${inline(o[l])}</p>`).join('');
  // 映画ページ：ジャンル・映画賞のボタンで作品を絞り込む（カレンダーの地域ボタンと同じ部品）
  const FCOL = { jidai: '#6d4c41', gendai: '#00897b', kaiju: '#455a64', horror: '#4a148c', docu: '#7cb342', oscar: '#c49a00', cannes: '#b8860b', venice: '#b8860b', berlin: '#b8860b', otherfest: '#b8860b' };
  const filmFilter = () => {
    const ws = anime.eras.flatMap(e => e.works);
    const cnt = k => ws.filter(w => (TY[w.type] && TY[w.type].k === k) || FEST.some(f => f.k === k && w.awards.some(a => f.re.test(a.ja)))).length;
    return `<div class="calfilter"><p class="cfh">${t3({ ja: 'ジャンルで絞り込む', en: 'Filter by genre', es: 'Filtrar por género' })}</p><div class="regnav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', ws.length, true)}${Object.values(TY).map(t => regionButton(t.k, t, FCOL[t.k], cnt(t.k), false)).join('')}</div>
<p class="cfh" style="margin-top:10px">${t3({ ja: '映画賞で絞り込む', en: 'Filter by award', es: 'Filtrar por premio' })}</p><div class="regnav">${FEST.map(f => regionButton(f.k, f, FCOL[f.k], cnt(f.k), false)).join('')}</div><p class="cfnone small" hidden>${t3({ ja: '該当する作品はありません', en: 'No matching films', es: 'No hay películas' })}</p></div>`;
  };
  // 聖地・ロケ地ページ: 地域と県ごとにまとめる（城・桜などと同じ部品）。舞台が2つ以上の県にある作品は、それぞれの県に出す（件数は1作品と数える）
  function pilgrimagePage() {
    const themes = anime.eras.map((e, i) => ({ k: `t${i + 1}`, ...e.name, desc: e.desc, color: ACOL[e.ci % ACOL.length], n: e.works.length }));
    const cardId = (w, j) => j ? `${w._id}-${w.places[j].id}` : w._id; // 1つ目の県は w1-1 のまま（検索などからのリンク先）
    const items = anime.eras.flatMap((e, i) => e.works.flatMap(w => {
      if (!w.places.length) errors.push(`${anime.file}（${w.name.ja}）: 「- 舞台: 県名 | …」がありません。`);
      const all = w.places.map((p, j) => ({ id: cardId(w, j), name: prefName({ prefs: [p.id], pref: prefShort(p.id) }) }));
      return w.places.map((p, j) => ({ ...w, _id: all[j].id, wid: w._id, place: p, prefs: [p.id], pref: prefShort(p.id), others: all.filter((_, x) => x !== j), theme: themes[i] }));
    }));
    const areas = (site.foodAreas || []).map(a => {
      const prefs = prefIds('data/site.json', a.prefectures);
      const its = items.filter(c => prefs.includes(c.prefs[0])).sort((p, q) => Number(p.prefs[0]) - Number(q.prefs[0]));
      its.forEach(c => { c.k = `${a.key} ${c.theme.k}`; });
      return { ...a, prefs, items: its, count: new Set(its.map(c => c.wid)).size };
    });
    const used = areas.filter(a => a.items.length), total = themes.reduce((t, e) => t + e.n, 0);
    const nav = `<div class="calfilter"><p class="cfh">${t3({ ja: '地域で絞り込む', en: 'Filter by region', es: 'Filtrar por región' })}</p><div class="regnav">${regionButton('all', { ja: 'すべて', en: 'All', es: 'Todo' }, '#555', total, true)}${btnAreas.map(b => regionButton(b.key, b, b.color, areas.find(a => a.key === b.key).count, false)).join('')}</div>
${prefJump(used)}<p class="cfh" style="margin-top:10px">${t3({ ja: 'テーマで絞り込む', en: 'Filter by theme', es: 'Filtrar por tema' })}</p><div class="regnav">${themes.map(t => regionButton(t.k, t, t.color, t.n, false)).join('')}</div>${themes.filter(t => t.desc.ja).map(t => `<div class="small legend themedesc" data-t="${t.k}" hidden>${para(t.desc)}</div>`).join('')}</div>`;
    const secs = prefSections(used, card, { fold: true, up });
    if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
    write(out, layout({ depth, title: `${anime.title.ja} | ${anime.title.en} | ${anime.title.es}`, desc: anime.title.en, body: `<nav class="crumbs"><a href="${up}">${home}</a>${crumbs}</nav>
<h1>${t3(anime.title)}</h1>
${extraTop}
${nav}
${anime.note.ja ? `<section class="topic">${langBlocks(anime.note)}</section>` : ''}
${foldButtons()}
${secs}
${FILM_FILTER_JS}${PREF_JUMP_JS}${FOLD_JS}${WORK_FOLD_JS}${THEME_DESC_JS}` }));
  }
  const tag = (o, cls) => `<em class="tag ${cls}" title="${esc(o.en + ' / ' + o.es)}">${esc(o.ja)}</em>`;
  const nav = anime.eras.map((e, i) => `<a href="#a${i + 1}" style="--c:${ACOL[e.ci % ACOL.length]}">${esc(e.name.ja.replace(/\s.*$/, '').replace(/　.*$/, ''))}</a>`).join('');
  const card = w => {
    const ty = TY[w.type], tg = TG[w.target];
    if (w.type && !ty) errors.push(`${anime.file}（${w.name.ja}）: 種類「${w.type}」は使えません（${Object.keys(TY).join('・')}）。`);
    if (w.target && !tg) errors.push(`${anime.file}（${w.name.ja}）: 対象「${w.target}」は使えません（男子・女子・両方）。`);
    const links = w.links.map(k => { const s = spotBy[k]; if (!s) { errors.push(`${anime.file}（${w.name.ja}）: スポット「${k}」が見つかりません。`); return ''; } return `<a href="${up}spots/${k}/">${esc(s.name.ja)}</a>`; }).filter(Boolean);
    const fk = isFilm ? [ty && ty.k, ...FEST.filter(f => w.awards.some(a => f.re.test(a.ja))).map(f => f.k)].filter(Boolean).join(' ') : '';
    return `<article class="ev aw" id="${w._id}"${isFilm ? ` data-k="${fk}"` : w.k ? ` data-k="${w.k}" data-w="${w.wid}"` : ''}><details class="wfold"><summary><div><h3>${w.year ? `<span class="yr">${esc(w.year)}</span>` : ''}${t3(w.name.es === w.name.en ? { ja: w.name.ja, en: w.name.en } : w.name)}</h3>${w.place ? infoLine('📍', w.place) : ''}</div></summary><p class="tags">${w.theme ? `<em class="tag" style="background:${w.theme.color}" title="${esc(w.theme.en + ' / ' + w.theme.es)}">${esc(w.theme.ja)}</em>` : ''}${ty ? tag(ty, 't-' + ty.k) : ''}${tg ? tag(tg, 't-' + tg.k) : ''}${w.abroad ? tag({ ja: '海外で人気', en: 'Popular abroad', es: 'Popular en el extranjero' }, 't-abroad') : ''}${FEST.filter(f => w.awards.some(a => f.re.test(a.ja))).map(f => tag(f, 't-fest t-' + f.k)).join('')}</p>${w.director ? `<p class="studio">🎬 ${esc(w.director.ja)}${w.director.en && w.director.en !== w.director.ja ? ` <span lang="en">/ ${esc(w.director.en)}</span>` : ''}</p>` : ''}${w.place ? `<div class="place">${para({ ja: '📍 ' + w.place.ja, en: '📍 ' + w.place.en, es: '📍 ' + w.place.es })}${w.others.length ? `<p class="places">${t3({ ja: 'ほかの県のロケ地', en: 'Also in', es: 'También en' })}${w.others.map(o => `<a href="#${o.id}">${esc(prefText(o.name))}</a>`).join('')}</p>` : ''}</div>` : ''}${w.studio ? `<p class="studio">${esc(w.studio.ja)}${w.studio.en && w.studio.en !== w.studio.ja ? ` <span lang="en">/ ${esc(w.studio.en)}</span>` : ''}</p>` : ''}${w.cast ? `<p class="studio cast">👥 ${esc(w.cast.ja)}${w.cast.en && w.cast.en !== w.cast.ja ? ` <span lang="en">/ ${esc(w.cast.en)}</span>` : ''}</p>` : ''}${w.awards.length ? `<div class="awards">${w.awards.map(a => `<p>🏆 <span lang="ja">${inline(a.ja)}</span>${a.en !== a.ja ? `<br><span lang="en" class="sub">${inline(a.en)}</span>` : ''}${a.es !== a.en ? `<br><span lang="es" class="sub">${inline(a.es)}</span>` : ''}</p>`).join('')}</div>` : ''}${w.abroad ? `<div class="abroad">${para({ ja: '🌍 人気の国・地域：' + w.abroad.ja, en: '🌍 Popular in: ' + w.abroad.en, es: '🌍 Popular en: ' + w.abroad.es })}</div>` : ''}<div class="evd">${para(w.desc)}</div>${w.site ? `<p class="offsite" style="--c:#2e7d32"><a href="${esc(w.site)}" target="_blank" rel="noopener">${t3({ ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' })} ↗</a></p>` : ''}${w.tourism ? `<p class="offsite" style="--c:#2e7d32"><a href="${esc(w.tourism)}" target="_blank" rel="noopener">${t3({ ja: '観光情報', en: 'Tourist information', es: 'Información turística' })} ↗</a></p>` : ''}${links.length ? `<p class="evlinks">→ ${links.join(' / ')}</p>` : ''}</details></article>`;
  };
  if (isPilgrimage) return pilgrimagePage();
  const eras = anime.eras.map((e, i) => foldSection({ id: `a${i + 1}`, cls: `month anime${e.extra ? ' extra' : ''}`, color: ACOL[e.ci % ACOL.length], name: e.name, n: e.works.length },
    `${e.desc.ja ? aboutBox(`<div class="evd">${para(e.desc)}</div>`, PERIOD_T) : ''}${e.works.map(card).join('')}`)).join('');
  if (errors.length) { errors.forEach(e => console.error(' - ' + e)); process.exit(1); }
  write(out, layout({ depth, title: `${anime.title.ja} | ${anime.title.en} | ${anime.title.es}`, desc: anime.title.en, body: `<nav class="crumbs"><a href="${up}">${home}</a>${crumbs}</nav>
<h1>${t3(anime.title)}</h1>
${extraTop}
${anime.officials.length ? `<section class="officials"><h2>${t3({ ja: '公式サイト', en: 'Official websites', es: 'Sitios oficiales' })}</h2>${anime.officials.map(o => `<article class="ev aw"><h3>${t3(o.name)}</h3><div class="evd">${para(o.desc)}</div><p class="offsite" style="--c:#2e7d32"><a href="${esc(o.url)}" target="_blank" rel="noopener">${t3({ ja: '公式サイト', en: 'Official site', es: 'Sitio oficial' })} ↗</a></p></article>`).join('')}</section>` : ''}
${anime.note.ja ? `<section class="topic">${langBlocks(anime.note)}</section>` : ''}
${isFilm ? filmFilter() : ''}<p class="small legend tags"${isFilm ? ' hidden' : ''}>${isFilm ? Object.values(TY).map(t => tag(t, 't-' + t.k)).join('') + '　' + FEST.map(f => tag(f, 't-fest t-' + f.k)).join('') : `${tag(TY['テレビ'], 't-tv')}${tag(TY['映画'], 't-film')}　${tag(TG['男子'], 't-boys')}${tag(TG['女子'], 't-girls')}${tag(TG['両方'], 't-all')}`}</p>
<nav class="eranav">${nav}</nav>
${foldButtons()}
${eras}${isFilm ? FILM_FILTER_JS : ''}${FOLD_JS}${WORK_FOLD_JS}` }));
}
if (anime) animePage(anime, 'anime/index.html', 1, '', (miyazaki || film || pilgrimage) ? `<p class="animelinks">${miyazaki ? `<a class="btn" href="miyazaki/">${t3(miyazaki.title)} →</a>` : ''}${pilgrimage ? ` <a class="btn" href="pilgrimage/">${t3(pilgrimage.title)} →</a>` : ''}${film ? ` <a class="btn" href="../film/">${t3(film.title)} →</a>` : ''}</p>` : '');
if (miyazaki) {
  write('assets/maps/ghibli.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><path d="M4 50 Q20 40 32 46 T60 44 L60 60 L4 60 Z" fill="#7cb342"/><circle cx="48" cy="14" r="6" fill="#f9a825"/><path d="M8 30 Q20 18 34 24 L44 21 L38 28 Q24 32 8 30 Z" fill="#1e88e5"/><path d="M22 26 L16 16 L28 23 Z" fill="#90caf9"/><ellipse cx="22" cy="44" rx="7" ry="9" fill="#78909c"/><ellipse cx="22" cy="47" rx="4.5" ry="5" fill="#eceff1"/><circle cx="19.5" cy="40" r="1.3" fill="#263238"/><circle cx="24.5" cy="40" r="1.3" fill="#263238"/><path d="M17 36 L16 31 M27 36 L28 31" stroke="#78909c" stroke-width="2.5" stroke-linecap="round"/></svg>');
  animePage(miyazaki, 'anime/miyazaki/index.html', 2, anime ? ` › <a href="../">${esc(anime.title.ja)}</a>` : '', pilgrimage ? `<p class="animelinks"><a class="btn" href="../pilgrimage/">${t3(pilgrimage.title)} →</a></p>` : '');
}
if (pilgrimage) {
  write('assets/maps/pilgrimage.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><rect x="6" y="22" width="40" height="30" rx="4" fill="#8e24aa"/><rect x="10" y="26" width="32" height="22" rx="2" fill="#f3e5f5"/><path d="M22 31 L32 37 L22 43 Z" fill="#8e24aa"/><path d="M46 8 C38 8 34 14 34 19 C34 27 46 38 46 38 C46 38 58 27 58 19 C58 14 54 8 46 8 Z" fill="#d23c2f"/><circle cx="46" cy="19" r="4.5" fill="#fff"/></svg>');
  animePage(pilgrimage, 'anime/pilgrimage/index.html', 2, anime ? ` › <a href="../">${esc(anime.title.ja)}</a>` : '', `<p class="animelinks">${anime ? `<a class="btn" href="../">${t3(anime.title)} →</a>` : ''}${miyazaki ? ` <a class="btn" href="../miyazaki/">${t3(miyazaki.title)} →</a>` : ''}</p>`);
}

if (film) {
  write('assets/maps/film.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#fff"/><rect x="8" y="26" width="48" height="30" rx="3" fill="#37474f"/><path d="M8 18 L54 8 L56 16 L10 26 Z" fill="#37474f"/><path d="M15 16.5 L21 22 M25 14.3 L31 19.8 M35 12.1 L41 17.6 M45 9.9 L51 15.4" stroke="#fff" stroke-width="3.5"/><rect x="14" y="33" width="36" height="4" rx="2" fill="#f9a825"/><rect x="14" y="42" width="24" height="4" rx="2" fill="#eceff1"/><circle cx="46" cy="47" r="5" fill="#d23c2f"/></svg>');
  animePage(film, 'film/index.html', 1, '', anime ? `<p class="animelinks"><a class="btn" href="../anime/">${t3(anime.title)} →</a>${miyazaki ? ` <a class="btn" href="../anime/miyazaki/">${t3(miyazaki.title)} →</a>` : ''}</p>` : '');
}

// 使い方ページ
{
  const pdir = path.join(ROOT, 'content/pages');
  const parts = fs.readdirSync(pdir).filter(f => f.endsWith('.md')).sort().reverse().map(f => {
    const { meta, sections } = readMd(path.join(pdir, f));
    const o = {};
    for (const s of sections) { const l = /^english/i.test(s.heading) ? 'en' : /^espa/i.test(s.heading) ? 'es' : 'ja'; o[l] = s.body; }
    return `<section class="topic"><h2>${t3({ ja: meta.title_ja, en: meta.title_en, es: meta.title_es })}</h2>${langBlocks(o)}</section>`;
  }).join('');
  write('about/index.html', layout({ depth: 1, title: 'この資料の使い方 | How to use | Cómo usar', body: `<nav class="crumbs"><a href="../">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a></nav>${parts}` }));
}

fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
console.log(`✅ 完成: 地域 ${regions.length} / スポット ${allSpots.length}`);
