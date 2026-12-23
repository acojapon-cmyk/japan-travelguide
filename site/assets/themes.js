// テーマ別ページの検索（温泉・名物料理・城・神社仏閣・歴史・アニメなどの中身を、日本語・英語・スペイン語で探せます）
(function () {
  const q = document.getElementById('tq'), results = document.getElementById('results'), count = document.getElementById('tcount'), browse = document.getElementById('tbrowse');
  let data = null;
  const norm = s => (s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function load() {
    if (data) return data;
    const r = await fetch('../assets/themes-index.json');
    data = (await r.json()).map(d => ({ ...d, s: norm(d.t), nm: norm(d.n.ja + ' ' + d.n.en + ' ' + d.n.es) }));
    return data;
  }
  async function run() {
    const words = norm(q.value).split(/[\s\u3000]+/).filter(Boolean);
    if (!words.length) { results.innerHTML = ''; count.textContent = ''; browse.hidden = false; history.replaceState(null, '', location.pathname); return; }
    const d = await load();
    const hits = d.filter(x => words.every(w => x.s.includes(w)))
      .map((x, i) => ({ x, i, score: words.reduce((a, w) => a + (x.nm.includes(w) ? 10 : 0), 0) }))
      .sort((a, b) => b.score - a.score || a.i - b.i).map(h => h.x);
    browse.hidden = true;
    count.textContent = hits.length ? hits.length + ' 件 / results / resultados' : '見つかりませんでした / No matches / Sin resultados';
    history.replaceState(null, '', '?q=' + encodeURIComponent(q.value.trim()));
    // テーマごとにまとめて見出しを付ける（並びは一覧と同じテーマ順）
    // 日本語の名前が同じテーマ（/food/ と /dining/）があるので、英語の名前も合わせて見分ける
    const key = x => x.th.ja + '|' + x.th.en;
    const groups = new Map();
    for (const x of d) if (!groups.has(key(x))) groups.set(key(x), []);
    for (const x of hits) groups.get(key(x)).push(x);
    const card = x => `<li><a href="../${x.u}"><span class="nm"><span class="l-ja">${esc(x.n.ja)}</span><span class="l-en">${esc(x.n.en)}</span>${x.n.es && x.n.es !== x.n.en ? `<span class="l-es">${esc(x.n.es)}</span>` : ''}</span></a></li>`;
    results.innerHTML = [...groups.values()].filter(l => l.length).map(list => { const t = list[0].th;
      return `<li class="grp"><h2><span class="l-ja">${esc(t.ja)}</span>${t.sub ? `<small class="thsub" lang="ja">${esc(t.sub)}</small>` : ''}<span class="l-en">${esc(t.en)}</span>${t.es && t.es !== t.en ? `<span class="l-es">${esc(t.es)}</span>` : ''}<span class="n">${list.length}</span></h2></li>` + list.map(card).join(''); }).join('');
  }
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 150); });
  const p = new URLSearchParams(location.search).get('q'); if (p) { q.value = p; run(); }
})();
