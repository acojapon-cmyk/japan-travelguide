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
  { key: 'hist', ja: '歴史・背景', en: 'History & background', es: 'Historia y contexto',
    match: { ja: /^歴史/, en: /^history/i, es: /^historia/i } },
  { key: 'pts', ja: '外国人向けの説明ポイント', en: 'Points to explain to foreign visitors', es: 'Puntos de explicación para visitantes extranjeros',
    match: { ja: /説明ポイント|外国人向け/, en: /^points/i, es: /^puntos/i } },
  { key: 'theme', ja: 'テーマ', en: 'Theme', es: 'Tema',
    match: { ja: /^テーマ/, en: /^theme/i, es: /^tema/i } },
  { key: 'notes', ja: '補足', en: 'Notes', es: 'Notas',
    match: { ja: /^補足/, en: /^notes?$/i, es: /^notas?$/i } },
  { key: 'sights', ja: '主な見どころ', en: 'Highlights', es: 'Lugares destacados',
    match: { ja: /見どころ/, en: /^highlights/i, es: /^lugares destacados/i } },
];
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
    region.spots.push({ slug, file, meta, region, order: Number(meta.order) || 999, kids: (meta.kids || '').trim(),
      name: { ja: meta.name_ja, en: meta.name_en, es: meta.name_es }, ...classify(sections) });
  }
}
for (const r of regions) r.spots.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));

if (errors.length) {
  console.error('\n⚠️ ファイルの書き方に問題があります。直してからもう一度保存してください:\n');
  errors.forEach(e => console.error(' - ' + e));
  process.exit(1);
}

// ---------- 地図 ----------
const areaColor = Object.fromEntries(site.areas.map(a => [a.key, a.color]));
function mapSvg(highlight = [], { links = null, title = '' } = {}) {
  const hi = new Set(highlight);
  const [bx, by, bw, bh] = map.okinawaBox;
  const paths = Object.entries(map.prefs).filter(([id]) => id !== '47' || hi.has(id) || links?.[id]).map(([id, p]) => {
    const fill = links ? (links[id]?.color || '#e3e3e3') : (hi.has(id) ? '#d23c2f' : '#dcdcdc');
    const shape = `<path d="${p.d}" fill="${fill}" stroke="#fff" stroke-width="1.2"><title>${esc(p.ja)} / ${esc(p.en)}</title></path>`;
    return links?.[id] ? `<a href="${links[id].href}">${shape}</a>` : shape;
  }).join('');
  let marker = '';
  if (hi.size && !links) {
    const nums = [...hi].flatMap(id => (map.prefs[id]?.d.match(/-?\d+(\.\d+)?/g) || []).map(Number));
    const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const r = Math.max(28, Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + 8);
    marker = `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="#d23c2f" stroke-width="5" opacity=".85"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${map.viewBox}" role="img" aria-label="${esc(title)}">` +
    (hi.has('47') || links?.['47'] ? `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="none" stroke="#aaa" stroke-width="1.5"/>` : '') + `${paths}${marker}</svg>`;
}

// ---------- ページ部品 ----------
const t3 = (o, cls = '') => LANGS.filter(l => o?.[l]).map(l => `<span class="l-${l} ${cls}" lang="${l}">${esc(o[l])}</span>`).join('');
function langBlocks(o) {
  return LANGS.filter(l => o?.[l]).map(l =>
    `<div class="lb lb-${l}" lang="${l}"><div class="lt">${LANG_LABEL[l]}</div>${md(o[l])}</div>`).join('');
}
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
<link rel="stylesheet" href="${up}assets/style.css">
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
for (const r of regions) write(`assets/maps/${r.key}.svg`, mapSvg(r.prefs, { title: r.name.en }));

const children = r => regions.filter(c => c.parent === r.key);
const topRegions = regions.filter(r => !r.parent);
const allSpots = regions.flatMap(r => r.spots);

function spotItem(s, up) {
  return `<li><a href="${up}spots/${s.region.key}/${s.slug}/"><span class="nm">${t3(s.name)}</span>${kidsBadge(s.kids)}</a></li>`;
}

// トップページ
{
  const links = {};
  for (const r of regions) {
    if (r.parent) continue;
    for (const id of r.prefs) if (!links[id]) links[id] = { href: `regions/${r.key}/`, color: areaColor[r.meta.area] };
  }
  const areaHtml = site.areas.map(a => {
    const rs = topRegions.filter(r => r.meta.area === a.key);
    if (!rs.length) return '';
    return `<section class="area"><h2 style="border-color:${a.color}">${t3(a)}</h2><ul class="regions">` +
      rs.map(r => {
        const n = r.spots.length + children(r).reduce((x, c) => x + c.spots.length, 0);
        return `<li><a href="regions/${r.key}/"><img src="assets/maps/${r.key}.svg" alt="" width="64" height="64" loading="lazy"><span class="nm">${t3(r.name)}</span><span class="cnt">${n}</span></a></li>`;
      }).join('') + '</ul></section>';
  }).join('');
  const body = `
<section class="search">
  <label for="q" class="sr">${t3({ ja: '検索', en: 'Search', es: 'Buscar' })}</label>
  <input id="q" type="search" placeholder="検索 / Search / Buscar" autocomplete="off">
  <label class="kids"><input type="checkbox" id="kids"> ${t3(KIDS)}</label>
  <p id="count" class="small"></p>
  <ul id="results" class="spots"></ul>
</section>
<div id="browse">
<section class="bigmap">${mapSvg([], { links, title: 'Japan' })}
<p class="small">${t3({ ja: '地図をタップして地域を選べます', en: 'Tap the map to choose a region', es: 'Toque el mapa para elegir una región' })}</p></section>
${areaHtml}
</div>
<script src="assets/search.js" defer></script>`;
  write('index.html', layout({ depth: 0, title: `${site.title.ja} | ${site.title.en} | ${site.title.es}`, body, desc: site.title.en }));
  const index = allSpots.map(s => ({
    u: `spots/${s.region.key}/${s.slug}/`, n: s.name, k: s.kids ? 1 : 0, r: s.region.name,
    t: [s.name.ja, s.name.en, s.name.es, s.region.name.ja, s.region.name.en, s.meta.keywords || '',
      ...Object.values(s.topics).flatMap(o => Object.values(o))].map(plain).join(' '),
  }));
  write('assets/search-index.json', JSON.stringify(index));
}

// 地域ページ
for (const r of regions) {
  const parent = r.parent ? regionByKey[r.parent] : null;
  const up = parent ? '../../' : '../../';
  const crumbs = `<nav class="crumbs"><a href="${up}">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a>${parent ? ` › <a href="${up}regions/${parent.key}/">${esc(parent.name.ja)}</a>` : ''}</nav>`;
  const subs = children(r);
  const body = `${crumbs}
<div class="head"><img class="minimap" src="${up}assets/maps/${r.key}.svg" alt="${esc(r.name.en)} map" width="120" height="120">
<h1>${t3(r.name)}</h1></div>
${topicSection(TOPICS[2], r.topics.theme)}
${subs.length ? `<section><ul class="regions">${subs.map(c => `<li><a href="${up}regions/${c.key}/"><img src="${up}assets/maps/${c.key}.svg" alt="" width="64" height="64"><span class="nm">${t3(c.name)}</span><span class="cnt">${c.spots.length}</span></a></li>`).join('')}</ul></section>` : ''}
${r.spots.length ? `<section><h2>${t3({ ja: '観光スポット', en: 'Sightseeing spots', es: 'Lugares turísticos' })}</h2><ul class="spots">${r.spots.map(s => spotItem(s, up)).join('')}</ul></section>` : ''}
${topicSection(TOPICS[3], r.topics.notes)}
${extraSections(r.extra)}`;
  write(`regions/${r.key}/index.html`, layout({ depth: 2, title: `${r.name.ja} | ${r.name.en} | ${r.name.es}`, body, desc: plain(r.topics.theme?.en || '') }));
}

// スポットページ
for (const r of regions) {
  r.spots.forEach((s, i) => {
    const up = '../../../';
    const parent = r.parent ? regionByKey[r.parent] : null;
    const prev = r.spots[i - 1], next = r.spots[i + 1];
    const body = `<nav class="crumbs"><a href="${up}">${t3({ ja: 'トップ', en: 'Home', es: 'Inicio' })}</a>${parent ? ` › <a href="${up}regions/${parent.key}/">${esc(parent.name.ja)}</a>` : ''} › <a href="${up}regions/${r.key}/">${esc(r.name.ja)}</a></nav>
<div class="head"><a href="${up}regions/${r.key}/"><img class="minimap" src="${up}assets/maps/${r.key}.svg" alt="${esc(r.name.en)} map" width="120" height="120"></a>
<h1>${t3(s.name)}</h1>
<p class="region">${t3(r.name)}</p>${kidsBadge(s.kids)}</div>
${topicSection(TOPICS[4], s.topics.sights)}
${topicSection(TOPICS[0], s.topics.hist)}
${topicSection(TOPICS[1], s.topics.pts)}
${extraSections(s.extra)}
<nav class="pager">${prev ? `<a href="../${prev.slug}/">‹ ${esc(prev.name.ja)}</a>` : '<span></span>'}${next ? `<a href="../${next.slug}/">${esc(next.name.ja)} ›</a>` : '<span></span>'}</nav>`;
    write(`spots/${r.key}/${s.slug}/index.html`, layout({ depth: 3, title: `${s.name.ja} | ${s.name.en} | ${s.name.es}`, body, desc: plain(s.topics.hist?.en || '').slice(0, 150) }));
  });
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
