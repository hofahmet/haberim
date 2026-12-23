'use strict';
const $ = s => document.querySelector(s);
const LS = {
  get(k, d) { try { const v = localStorage.getItem('hb:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem('hb:' + k, JSON.stringify(v)); }
};
const S = {
  data: null, chip: 'all',
  topicOn: LS.get('topicOn', {}),       // {id: true/false}
  read: new Set(LS.get('read', [])),
  words: LS.get('words', []),
  titletr: LS.get('titletr', true),
  hideread: LS.get('hideread', false),
  fs: LS.get('fs', 18),
  mode: LS.get('mode', 'en'),
  hintSeen: LS.get('hintSeen', false)
};
const unent = s => (s || '').replace(/&(quot|amp|#39|apos);/g, (m, k) => ({ quot: '"', amp: '&', '#39': "'", apos: "'" }[k]));
const esc = s => unent(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 1800); }
function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 6e4);
  if (m < 60) return Math.max(m, 1) + ' dk önce';
  if (m < 1440) return Math.round(m / 60) + ' sa önce';
  return Math.round(m / 1440) + ' gün önce';
}
document.documentElement.style.setProperty('--fs', S.fs + 'px');

/* ---------- Çeviri (ücretsiz Google gtx uç noktası) ---------- */
const GT = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr';
// Yedek: MyMemory (ücretsiz, günlük ~5000 karakter)
async function mm(text) {
  const r = await fetch('https://api.mymemory.translated.net/get?langpair=en|tr&q=' + encodeURIComponent(text.slice(0, 480)));
  const j = await r.json();
  if (!j.responseData?.translatedText) throw new Error('çeviri yok');
  return j.responseData.translatedText;
}
async function trText(text) {
  try {
    const r = await fetch(GT + '&dt=t', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: 'q=' + encodeURIComponent(text) });
    if (!r.ok) throw new Error('çeviri ' + r.status);
    const j = await r.json();
    return (j[0] || []).map(x => x[0] || '').join('');
  } catch (e) {
    if (text.includes('\n') || text.length > 480) throw e;
    return mm(text);
  }
}
async function trLines(lines) {
  const out = []; let i = 0;
  while (i < lines.length) {
    let j = i, len = 0;
    while (j < lines.length && len + lines[j].length < 3500) { len += lines[j].length + 1; j++; }
    if (j === i) j++;
    const chunk = lines.slice(i, j);
    let res = [];
    try { res = (await trText(chunk.join('\n'))).split('\n').map(s => s.trim()); } catch { }
    if (res.length === chunk.length) out.push(...res);
    else for (const l of chunk) out.push((await trText(l)).trim());
    i = j;
  }
  return out;
}
const POS = { noun: 'isim', verb: 'fiil', adjective: 'sıfat', adverb: 'zarf', preposition: 'edat', pronoun: 'zamir', conjunction: 'bağlaç', interjection: 'ünlem', abbreviation: 'kısaltma', phrase: 'deyim' };
async function trWord(w) {
  let j;
  try { j = await (await fetch(GT + '&dt=t&dt=bd&q=' + encodeURIComponent(w))).json(); }
  catch { return { main: await mm(w), alt: [] }; }
  const main = (j[0] || []).map(x => x[0]).join('');
  const alt = (j[1] || []).map(d => (POS[d[0]] || d[0]) + ': ' + d[1].slice(0, 5).join(', '));
  return { main, alt };
}

/* ---------- Veri ---------- */
async function load(force) {
  $('#updated').textContent = 'yükleniyor…';
  try {
    const r = await fetch('data/index.json' + (force ? '?t=' + Date.now() : ''), { cache: 'no-cache' });
    S.data = await r.json();
    $('#updated').textContent = 'güncellendi ' + ago(S.data.updated);
  } catch (e) {
    $('#updated').textContent = 'bağlantı yok';
    if (!S.data) S.data = { topics: [], items: [] };
  }
  renderChips(); renderList(); renderSettings();
  if (!LS.get('onboarded', false) && S.data.topics.length) openOnb();
}

/* ---------- İlk açılış: kartlarla konu seçimi ---------- */
let pick = new Set();
function openOnb() {
  pick = new Set(LS.get('onboarded', false) ? activeTopics().map(t => t.id) : []);
  $('#onb-grid').innerHTML = S.data.topics.map(t => `<button class="tc ${pick.has(t.id) ? 'on' : ''}" data-t="${t.id}"><span class="e">${t.emoji}</span><b>${esc(t.name)}</b><small>${esc(t.desc || '')}</small></button>`).join('');
  updOnb(); $('#onb').hidden = false; $('#onb').scrollTop = 0;
}
function updOnb() { const n = pick.size; $('#onb-go').disabled = !n; $('#onb-go').textContent = n ? `Başla (${n} konu)` : 'En az bir konu seç'; }
$('#onb-grid').onclick = e => {
  const c = e.target.closest('.tc'); if (!c) return;
  const id = c.dataset.t; pick.has(id) ? pick.delete(id) : pick.add(id);
  c.classList.toggle('on', pick.has(id)); updOnb();
};
$('#onb-go').onclick = () => {
  S.data.topics.forEach(t => S.topicOn[t.id] = pick.has(t.id));
  LS.set('topicOn', S.topicOn); LS.set('onboarded', true);
  $('#onb').hidden = true; S.chip = 'all';
  renderChips(); renderList(); renderSettings();
  document.querySelector('.tabbar button[data-view=news]').click();
};
$('#re-onb').onclick = openOnb;
const isOn = t => S.topicOn[t.id] ?? !t.off;
const activeTopics = () => S.data.topics.filter(isOn);

function renderChips() {
  const ts = activeTopics();
  if (S.chip !== 'all' && !ts.some(t => t.id === S.chip)) S.chip = 'all';
  $('#chips').innerHTML = `<button class="chip ${S.chip === 'all' ? 'on' : ''}" data-c="all">Tümü</button>` +
    ts.map(t => `<button class="chip ${S.chip === t.id ? 'on' : ''}" data-c="${t.id}">${t.emoji} ${esc(t.name)}</button>`).join('');
}
$('#chips').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; S.chip = b.dataset.c; renderChips(); renderList(); scrollTo(0, 0); };

function renderList() {
  const on = new Set(activeTopics().map(t => t.id));
  const tmap = Object.fromEntries(S.data.topics.map(t => [t.id, t]));
  let items = S.data.items.filter(i => on.has(i.topic) && (S.chip === 'all' || i.topic === S.chip));
  if (S.hideread) items = items.filter(i => !S.read.has(i.id));
  // "Tümü"de aynı haber birden çok konuda olabilir
  const seen = new Set(); items = items.filter(i => !seen.has(i.id) && seen.add(i.id));
  if (!items.length) { $('#list').innerHTML = `<div class="empty">Burada henüz haber yok.<br>Biraz sonra tekrar bak ya da Ayarlar'dan konu aç.</div>`; return; }
  $('#list').innerHTML = items.map(i => {
    const t = tmap[i.topic] || {};
    const mins = i.words ? Math.max(1, Math.round(i.words / 200)) + ' dk' : '';
    return `<a class="card ${S.read.has(i.id) ? 'read' : ''}" data-id="${i.id}" href="${esc(i.link)}">
      <div class="meta"><span class="badge">${t.emoji || ''} ${esc(t.name || '')}</span><span>${esc(i.source || '')}</span><span>· ${ago(i.date)}</span>${mins ? `<span>· ${mins}</span>` : ''}${i.lang === 'en' && !i.hasBody ? '<span>· özet</span>' : ''}</div>
      <h4>${esc(i.title)}</h4>
      ${S.titletr && i.title_tr ? `<div class="ttr">${esc(i.title_tr)}</div>` : ''}
      ${i.person ? `<div class="sum">👤 ${esc(i.person)}</div>` : i.summary ? `<p class="sum">${esc(S.titletr && i.summary_tr ? i.summary_tr : i.summary)}</p>` : ''}
    </a>`;
  }).join('');
}
$('#list').onclick = e => {
  const c = e.target.closest('.card'); if (!c) return;
  const it = S.data.items.find(i => i.id === c.dataset.id);
  markRead(it.id); c.classList.add('read');
  if (it.lang === 'en') { e.preventDefault(); openReader(it); }
  else { c.target = '_blank'; c.rel = 'noopener'; }
};
function markRead(id) { S.read.add(id); LS.set('read', [...S.read].slice(-800)); }

/* ---------- Okuyucu ---------- */
let R = null; // { it, art, sents: [{en,tr}] }
async function openReader(it, fromPop) {
  if (!fromPop) history.pushState({ r: it.id }, '', '#' + it.id);
  $('#reader').hidden = false; $('#reader').scrollTop = 0; document.body.style.overflow = 'hidden';
  $('#r-link').style.visibility = it.link ? '' : 'hidden'; if (it.link) $('#r-link').href = it.link;
  $('#r-body').innerHTML = '<p class="muted">Yükleniyor…</p>';
  let art = it.art || null; // hazır içerik (konuşma metinleri vb.) doğrudan verilebilir
  if (!art && it.hasBody) { try { art = await (await fetch('data/a/' + it.id + '.json')).json(); } catch { } }
  if (!art) { // tam metin yoksa özet ile okut
    const sg = new Intl.Segmenter('en', { granularity: 'sentence' });
    const s = it.summary ? [...sg.segment(it.summary)].map(x => ({ en: x.segment.trim() })).filter(x => x.en) : [];
    art = { title: it.title, title_tr: it.title_tr, body: s.length ? [{ s }] : [], short: true };
  }
  R = { it, art, title: { en: art.title, tr: art.title_tr } };
  renderReader();
  fillMissing();
}
function sentHTML(s, lang) {
  const t = lang === 'tr' ? (s.tr || '…') : s.en;
  if (lang === 'tr') return esc(t);
  return esc(t).replace(/[A-Za-z][A-Za-z'’\-]*/g, m => `<span class="w">${m}</span>`);
}
function renderReader() {
  const { it, art } = R; const m = S.mode;
  document.querySelectorAll('#r-mode button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
  const base = m === 'tr' ? 'tr' : 'en';
  let k = 0; R.flat = [R.title];
  const sp = (s) => { const i = k++; if (i) R.flat[i] = s; return `<span class="s" data-i="${i}" data-l="${base}">${sentHTML(s, base)}</span> `; };
  let h = '';
  if (!S.hintSeen) h += `<div class="hint" id="hint">👆 Cümleye dokun: çevirisi balonda açılır. Kelimeye basılı tut: anlamı çıkar.</div>`;
  h += `<h1>${sp(R.title)}</h1><div class="rmeta">${it.meta ? esc(it.meta) : `${esc(it.source || '')} · ${ago(it.date)}`}</div>`;
  for (const p of art.body) {
    const inner = p.s.map(sp).join('');
    h += p.h ? `<h3>${inner}</h3>` : p.who ? `<p class="dl ${p.me ? 'me' : ''}"><b class="who">${esc(p.who)}</b>${inner}</p>` : `<p>${inner}</p>`;
    if (m === 'both') h += `<div class="ptr">${p.s.map(s => esc(s.tr || '…')).join(' ')}</div>`;
  }
  if (art.short) h += `<p class="hint">Bu haberin yalnızca özeti var. Tamamı için sağ üstteki ↗ ile kaynağa gidebilirsin.</p>`;
  $('#r-body').innerHTML = h;
}
async function fillMissing() {
  const miss = R.flat.filter(s => !s.tr && s.en);
  if (!miss.length) return;
  const cur = R;
  try {
    const tr = await trLines(miss.map(s => s.en));
    miss.forEach((s, i) => s.tr = tr[i]);
    if (cur === R && S.mode !== 'en') renderReader();
    if (cur === R) document.querySelectorAll('#r-body .s[data-l="tr"]').forEach(el => el.innerHTML = sentHTML(R.flat[el.dataset.i], 'tr'));
  } catch (e) { toast('Çeviri şu an alınamadı'); }
}
function closeBubbles() { document.querySelectorAll('#r-body .bub').forEach(b => b.remove()); document.querySelectorAll('#r-body .s.act').forEach(x => x.classList.remove('act')); }
function closeReader() { $('#reader').hidden = true; document.body.style.overflow = ''; hidePop(); R = null; }
$('#r-back').onclick = () => history.back();
addEventListener('popstate', () => { if (!$('#reader').hidden) closeReader(); });
$('#r-mode').onclick = e => { const b = e.target.closest('button'); if (!b || !R) return; S.mode = b.dataset.m; LS.set('mode', S.mode); renderReader(); };

// Dokun = cümleyi çevir, basılı tut = kelime anlamı
let press = null;
const body = $('#r-body');
body.addEventListener('pointerdown', e => {
  const w = e.target.closest('.w');
  press = { x: e.clientX, y: e.clientY, long: false };
  if (w) press.timer = setTimeout(() => { press.long = true; showWord(w); if (navigator.vibrate) navigator.vibrate(15); }, 450);
});
body.addEventListener('pointermove', e => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) clearTimeout(press.timer); });
['pointerup', 'pointercancel'].forEach(ev => body.addEventListener(ev, () => press && clearTimeout(press.timer)));
body.addEventListener('contextmenu', e => e.preventDefault());
body.addEventListener('click', async e => {
  if (press?.long) { press = null; return; }
  if (e.target.closest('.bub')) return closeBubbles();
  const s = e.target.closest('.s'); if (!s) return;
  hidePop();
  if (!S.hintSeen) { S.hintSeen = true; LS.set('hintSeen', true); $('#hint')?.remove(); }
  // Çeviri, cümlenin bittiği yerde açılan balonda gösterilir; tekrar dokununca kapanır
  const open = s.nextElementSibling?.classList.contains('bub');
  closeBubbles();
  if (open) return;
  const obj = R.flat[s.dataset.i];
  const to = s.dataset.l === 'en' ? 'tr' : 'en';
  s.classList.add('act');
  const b = document.createElement('span'); b.className = 'bub'; b.textContent = to === 'tr' ? (obj.tr || 'çevriliyor…') : obj.en;
  s.after(b);
  if (to === 'tr' && !obj.tr) {
    try { obj.tr = (await trText(obj.en)).trim(); b.textContent = obj.tr; }
    catch { b.textContent = 'Çeviri alınamadı'; }
  }
});

let curWord = null;
async function showWord(el) {
  document.querySelectorAll('.w.act').forEach(x => x.classList.remove('act'));
  el.classList.add('act');
  const w = el.textContent.replace(/['’]s$/, '');
  const sentEl = el.closest('.s'); const sent = R.flat[sentEl.dataset.i];
  curWord = { w, ex: sent.en, ex_tr: sent.tr };
  $('#pop-w').textContent = w; $('#pop-tr').textContent = '…'; $('#pop-alt').textContent = '';
  $('#pop').hidden = false;
  try {
    const r = await trWord(w);
    if (curWord.w !== w) return;
    curWord.tr = r.main; curWord.alt = r.alt.join(' • ');
    $('#pop-tr').textContent = r.main; $('#pop-alt').innerHTML = r.alt.map(esc).join('<br>');
  } catch { $('#pop-tr').textContent = 'Çeviri alınamadı'; }
}
function hidePop() { $('#pop').hidden = true; document.querySelectorAll('.w.act').forEach(x => x.classList.remove('act')); }
function say(t) { if (!('speechSynthesis' in window)) return toast('Cihaz sesli okumayı desteklemiyor'); speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = .9; speechSynthesis.speak(u); }
$('#pop-x').onclick = hidePop;
$('#pop-say').onclick = () => say(curWord.w);
$('#pop-sent').onclick = () => say(curWord.ex);
$('#pop-save').onclick = () => {
  if (S.words.some(x => x.w.toLowerCase() === curWord.w.toLowerCase())) return toast('Zaten kayıtlı');
  S.words.unshift({ ...curWord, d: Date.now() }); LS.set('words', S.words); toast('⭐ Kaydedildi'); renderWords();
};

/* ---------- Kelimeler ---------- */
function renderWords() {
  $('#words').innerHTML = S.words.length ? S.words.map((x, i) => `<div class="word"><button class="del icon" data-i="${i}">✕</button>
    <b>${esc(x.w)}</b> <button class="icon" data-say="${i}">🔊</button><div class="tr">${esc(x.tr || '')}</div>
    ${x.alt ? `<div class="small muted">${esc(x.alt)}</div>` : ''}<div class="ex">“${esc(x.ex)}”</div></div>`).join('')
    : '<div class="empty">Henüz kelime yok.</div>';
}
$('#words').onclick = e => {
  const d = e.target.closest('[data-i]'); const s = e.target.closest('[data-say]');
  if (s) return say(S.words[s.dataset.say].w);
  if (d) { S.words.splice(+d.dataset.i, 1); LS.set('words', S.words); renderWords(); }
};

/* ---------- Ayarlar ---------- */
function renderSettings() {
  $('#topic-toggles').innerHTML = S.data.topics.map(t => `<label class="row">${t.emoji} ${esc(t.name)} <input type="checkbox" data-t="${t.id}" ${isOn(t) ? 'checked' : ''}></label>`).join('');
  $('#opt-titletr').checked = S.titletr; $('#opt-hideread').checked = S.hideread;
}
$('#topic-toggles').onchange = e => { const id = e.target.dataset.t; S.topicOn[id] = e.target.checked; LS.set('topicOn', S.topicOn); renderChips(); renderList(); };
$('#opt-titletr').onchange = e => { S.titletr = e.target.checked; LS.set('titletr', S.titletr); renderList(); };
$('#opt-hideread').onchange = e => { S.hideread = e.target.checked; LS.set('hideread', S.hideread); renderList(); };
function setFs(d) { S.fs = Math.min(26, Math.max(14, S.fs + d)); LS.set('fs', S.fs); document.documentElement.style.setProperty('--fs', S.fs + 'px'); toast('Yazı boyutu ' + S.fs); }
$('#font-up').onclick = () => setFs(1); $('#font-down').onclick = () => setFs(-1);

/* ---------- Sekmeler ---------- */
document.querySelector('.tabbar').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('.tabbar button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== 'view-' + b.dataset.view);
  if (b.dataset.view === 'words') renderWords();
  scrollTo(0, 0);
};
$('#refresh').onclick = () => load(true);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
history.replaceState(null, '', location.pathname);
load();
