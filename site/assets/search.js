// トップページの検索（日本語・英語・スペイン語のどれでも探せます）
(function () {
  const q = document.getElementById('q'), kids = document.getElementById('kids');
  const results = document.getElementById('results'), count = document.getElementById('count'), browse = document.getElementById('browse');
  let data = null;
  const norm = s => (s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function load() {
    if (data) return data;
    const r = await fetch('assets/search-index.json');
    data = (await r.json()).map(d => ({ ...d, s: norm(d.t), nm: norm(d.n.ja + ' ' + d.n.en + ' ' + d.n.es) }));
    return data;
  }
  async function run() {
    const words = norm(q.value).split(/[\s　]+/).filter(Boolean);
    const onlyKids = kids.checked;
    if (!words.length && !onlyKids) { results.innerHTML = ''; count.textContent = ''; browse.hidden = false; return; }
    const d = await load();
    const hits = d.filter(x => (!onlyKids || x.k) && words.every(w => x.s.includes(w)))
      .map(x => ({ x, score: words.reduce((a, w) => a + (x.nm.includes(w) ? 10 : 0), 0) }))
      .sort((a, b) => b.score - a.score).map(h => h.x);
    browse.hidden = true;
    count.textContent = hits.length + ' 件 / results / resultados';
    results.innerHTML = hits.map(x => `<li><a href="${x.u}"><span class="nm"><span class="l-ja">${esc(x.n.ja)}</span><span class="l-en">${esc(x.n.en)}</span><span class="l-es">${esc(x.n.es)}</span></span><span class="reg">${esc(x.r.ja)} / ${esc(x.r.en)}</span></a></li>`).join('');
  }
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 150); });
  kids.addEventListener('change', run);
  const p = new URLSearchParams(location.search).get('q'); if (p) { q.value = p; run(); }
})();
