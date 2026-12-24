// Haberleri toplar, tam metni çıkarır, cümle cümle Türkçeye çevirir.
// Çıktı: data/index.json + data/a/<id>.json
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import { JSDOM, VirtualConsole } from 'jsdom';
import { Readability } from '@mozilla/readability';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = path.join(ROOT, 'data');
const ART = path.join(DATA, 'a');
const KEEP_DAYS = 7;
const MAX_AGE_DAYS = 4;          // bundan eski haberi yeni olarak almayız
const PER_FEED = 5;
const PER_TOPIC = 12;
const TR_BUDGET = Number(process.env.TR_BUDGET || 200000); // tur başına çeviri karakter sınırı
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const log = (...a) => console.log(...a);
const LOW = /[–-]\s*(\w+\s)?live$|\blive (updates|blog|coverage|reaction)|\blive:|as it happened|quiz|crossword|podcast|^watch:|in pictures|photos of the (day|week)|newsletter|^video:/i;
let backfill = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
const vc = new VirtualConsole();

async function get(url, ms = 20000) {
  try { return await get1(url, ms); }
  catch (e) { if (!/HTTP (403|429|5\d\d)|abort/i.test(e.message)) throw e; await sleep(4000); return get1(url, ms); }
}
async function get1(url, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }, signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return { text: await r.text(), url: r.url };
  } finally { clearTimeout(t); }
}

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#t', processEntities: true, htmlEntities: true });
const txt = v => v == null ? '' : typeof v === 'string' ? v : Array.isArray(v) ? txt(v[0]) : (v['#t'] ?? v['@href'] ?? '').toString();
const ENT = { quot: '"', amp: '&', apos: "'", '#39': "'", lt: '<', gt: '>', nbsp: ' ', '#8217': '’', '#8216': '‘', '#8220': '“', '#8221': '”' };
const clean = s => s.replace(/&(quot|amp|apos|#39|lt|gt|nbsp|#8217|#8216|#8220|#8221);/g, (m, k) => ENT[k]).replace(/\s+/g, ' ').trim();
function strip(html) {
  if (!html) return '';
  return clean(new JSDOM(`<body>${html}</body>`, { virtualConsole: vc }).window.document.body.textContent || '');
}

function parseFeed(body) {
  const d = xml.parse(body);
  let items = [];
  if (d.rss) items = [].concat(d.rss.channel?.item || []);
  else if (d.feed) items = [].concat(d.feed.entry || []);
  else if (d['rdf:RDF']) items = [].concat(d['rdf:RDF'].item || []);
  return items.map(it => {
    let link = txt(it.link);
    if (Array.isArray(it.link)) {
      const alt = it.link.find(l => !l['@rel'] || l['@rel'] === 'alternate');
      link = alt?.['@href'] || link;
    } else if (it.link?.['@href']) link = it.link['@href'];
    const date = new Date(txt(it.pubDate) || txt(it.published) || txt(it.updated) || txt(it['dc:date']) || Date.now());
    return {
      title: strip(txt(it.title)),
      link: clean(link || txt(it.guid)),
      date: isNaN(date) ? new Date() : date,
      summaryHtml: txt(it.description) || txt(it.summary) || '',
      contentHtml: txt(it['content:encoded']) || txt(it.content) || '',
      source: strip(txt(it.source)) || '',
      img: feedImage(it)
    };
  }).filter(i => i.title && /^https?:/.test(i.link));
}

const JUNK = /^(sign up|subscribe|advertisement|read more|related:|share this|photograph:|getty images|follow us|this article (was|is) republished|newsletter|click here|support (our|the guardian)|image:|credit:)/i;
function paragraphsFromHtml(html) {
  const doc = new JSDOM(`<body>${html}</body>`, { virtualConsole: vc }).window.document;
  doc.querySelectorAll('figure,figcaption,script,style,aside,table,iframe,noscript').forEach(n => n.remove());
  const out = [];
  doc.querySelectorAll('p,h2,h3,blockquote,li').forEach(n => {
    if (n.closest('li') && n.tagName !== 'LI') return;
    if (n.tagName === 'P' && n.closest('blockquote')) return;
    const t = clean((n.textContent || '').replace(/(double|single) quotation mark/gi, ''));
    if (!t || JUNK.test(t)) return;
    const h = /^H[23]$/.test(n.tagName);
    if (!h && t.length < 40) return;
    out.push({ h, t });
  });
  // tekrarları ve aşırı uzunluğu kırp
  const seen = new Set(); const res = []; let total = 0;
  for (const p of out) {
    if (seen.has(p.t)) continue; seen.add(p.t);
    res.push(p); total += p.t.length;
    if (total > 14000) break;
  }
  while (res.length && res[res.length - 1].h) res.pop();
  return res;
}

function feedImage(it) {
  const pick = v => { const a = [].concat(v || []).filter(x => x && x['@url'] && !/video|audio/.test(x['@type'] || x['@medium'] || ''));
    a.sort((x, y) => (+y['@width'] || 0) - (+x['@width'] || 0)); return a[0]?.['@url']; };
  let u = pick(it['media:content']) || pick(it['media:group']?.['media:content']) || pick(it['media:thumbnail']);
  const enc = [].concat(it.enclosure || []).find(e => /image/.test(e['@type'] || ''));
  if (!u && enc) u = enc['@url'];
  if (!u) { const m = (txt(it['content:encoded']) + txt(it.description) + txt(it.content)).match(/<img[^>]+src=["']([^"']+)["']/i); if (m) u = m[1]; }
  return u && /^https:/.test(u) ? u.replace(/&amp;/g, '&') : null;
}
function ogImage(html) {
  const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
  return m && /^https:/.test(m[1]) ? m[1].replace(/&amp;/g, '&') : null;
}
async function pageImage(link) { try { return ogImage((await get(link, 12000)).text); } catch { return null; } }

async function extract(item) {
  let paras = item.contentHtml ? paragraphsFromHtml(item.contentHtml) : [];
  if (paras.reduce((n, p) => n + p.t.length, 0) > 1500) {
    if (!item.img) item.img = await pageImage(item.link);
    return paras;
  }
  try {
    const { text, url } = await get(item.link);
    item.img = ogImage(text) || item.img;
    const dom = new JSDOM(text, { url, virtualConsole: vc });
    const art = new Readability(dom.window.document).parse();
    if (art?.content) {
      const p2 = paragraphsFromHtml(art.content);
      if (p2.reduce((n, p) => n + p.t.length, 0) > paras.reduce((n, p) => n + p.t.length, 0)) paras = p2;
    }
  } catch (e) { log('  ! metin alınamadı', item.link, e.message); }
  return paras;
}

const seg = new Intl.Segmenter('en', { granularity: 'sentence' });
const ABBR = /\b(Dr|Mr|Mrs|Ms|Prof|St|Jr|Sr|vs|No|Gen|Gov|Sen|Rep|Inc|Co|Ltd|Mt|Fig|al|e\.g|i\.e|U\.S|U\.K|a\.m|p\.m)\.$/;
function sentences(t) {
  const out = [];
  for (const x of [...seg.segment(t)].map(s => s.segment.trim()).filter(Boolean)) {
    const prev = out[out.length - 1];
    if (prev && (ABBR.test(prev) || prev.length < 4 || /^[a-z]/.test(x))) out[out.length - 1] = prev + ' ' + x;
    else out.push(x);
  }
  return out;
}

// --- Ücretsiz çeviri (Google Translate gtx uç noktası) ---
let trUsed = 0, blocked = false;
async function gtx(text) {
  const body = new URLSearchParams({ q: text });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=tr&dt=t', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': UA }, body
      });
      if (r.status === 429) { await sleep(3000 * (attempt + 1)); continue; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      let j;
      try { j = await r.json(); } catch { blocked = true; throw new Error('çeviri servisi engelledi'); }
      return (j[0] || []).map(x => x[0] || '').join('');
    } catch (e) { if (blocked || attempt === 2) throw e; await sleep(1500); }
  }
  throw new Error('çeviri başarısız');
}
// Satırları toplu çevirir; satır sayısı tutmazsa tek tek çevirir.
async function translateLines(lines) {
  const out = new Array(lines.length).fill(null);
  let i = 0;
  while (i < lines.length) {
    let j = i, len = 0;
    while (j < lines.length && len + lines[j].length < 3500 && j - i < 60) { len += lines[j].length + 1; j++; }
    if (j === i) j = i + 1;
    const chunk = lines.slice(i, j);
    const size = chunk.join('\n').length;
    if (blocked || trUsed + size > TR_BUDGET) return out;
    trUsed += size;
    try {
      const res = (await gtx(chunk.join('\n'))).split('\n').map(s => s.trim());
      if (res.length === chunk.length) res.forEach((s, k) => out[i + k] = s);
      else for (let k = 0; k < chunk.length; k++) { out[i + k] = (await gtx(chunk[k])).trim(); await sleep(150); }
    } catch (e) { log('  ! çeviri hatası', e.message); return out; }
    await sleep(250);
    i = j;
  }
  return out;
}

async function readJson(p, def) { try { return JSON.parse(await fs.readFile(p, 'utf8')); } catch { return def; } }

async function main() {
  const topics = JSON.parse(await fs.readFile(path.join(ROOT, 'topics.json'), 'utf8'));
  await fs.mkdir(ART, { recursive: true });
  const prev = await readJson(path.join(DATA, 'index.json'), { items: [] });
  const prevById = new Map(prev.items.map(i => [i.id, i]));
  const now = Date.now();
  const fresh = [];
  const feedReport = {};

  for (const tp of topics) {
    log('#', tp.name);
    let cand = [];
    if (tp.people) {
      for (const person of tp.people) {
        const u = `https://news.google.com/rss/search?q=${encodeURIComponent('"' + person + '" when:14d')}&hl=tr&gl=TR&ceid=TR:tr`;
        try {
          const items = parseFeed((await get(u)).text).slice(0, 4);
          items.forEach(i => { const m = i.title.match(/^(.*) - ([^-]+)$/); if (m) { i.title = m[1]; i.source = i.source || m[2]; } i.person = person; i.lang = 'tr'; });
          cand.push(...items); feedReport[u] = items.length;
        } catch (e) { feedReport[u] = 'HATA ' + e.message; }
      }
    } else {
      for (const f of tp.feeds) {
        try {
          const items = parseFeed((await get(f)).text)
            .filter(i => now - i.date < (tp.maxAge || MAX_AGE_DAYS) * 864e5)
            .sort((a, b) => b.date - a.date).slice(0, PER_FEED);
          const host = new URL(f).hostname.replace(/^www\.|^feeds\./, '');
          items.forEach(i => i.source = i.source || host);
          cand.push(...items); feedReport[f] = items.length;
          await sleep(600);
        } catch (e) { feedReport[f] = 'HATA ' + e.message; log('  ! besleme', f, e.message); }
      }
    }
    cand.sort((a, b) => b.date - a.date);
    const seenT = new Set();
    cand = cand.filter(i => !LOW.test(i.title));
    cand = cand.filter(i => { const k = i.title.toLowerCase().slice(0, 60); if (seenT.has(k)) return false; seenT.add(k); return true; })
      .slice(0, tp.max || PER_TOPIC);

    for (const it of cand) {
      const id = hash(it.link);
      const old = prevById.get(id);
      if (old && (old.lang === 'tr' || old.hasBody || old.tried)) {
        if (old.lang === 'en' && !old.imgTried && backfill++ < 150) { old.img = it.img || await pageImage(old.link); old.imgTried = true; }
        fresh.push({ ...old, topic: tp.id }); continue;
      }
      const meta = {
        id, topic: tp.id, lang: it.lang || 'en', title: it.title, source: it.source, link: it.link,
        date: it.date.toISOString(), summary: strip(it.summaryHtml).slice(0, 400), person: it.person
      };
      if (meta.lang === 'tr') { fresh.push(meta); continue; }
      log('  +', it.title.slice(0, 70));
      const paras = await extract(it);
      meta.tried = true; meta.img = it.img || null; meta.imgTried = true;
      meta.hasBody = paras.length >= 3;
      meta.words = paras.reduce((n, p) => n + p.t.split(/\s+/).length, 0);
      const body = paras.filter(p => !(p.h && meta.title.toLowerCase().includes(p.t.toLowerCase()))).map(p => ({ h: p.h || undefined, s: sentences(p.t).map(en => ({ en })) }));
      // başlık + özet + cümleler tek seferde çevrilir
      const lines = [meta.title, meta.summary || '-', ...body.flatMap(p => p.s.map(x => x.en))].map(l => l.replace(/\n/g, ' '));
      const tr = await translateLines(lines);
      meta.title_tr = tr[0] || null;
      meta.summary_tr = meta.summary ? tr[1] : '';
      let k = 2; for (const p of body) for (const s of p.s) { s.tr = tr[k++] || undefined; }
      meta.translated = tr.every(Boolean);
      if (meta.hasBody) await fs.writeFile(path.join(ART, id + '.json'), JSON.stringify({ id, title: meta.title, title_tr: meta.title_tr, body }));
      fresh.push(meta);
    }
  }

  // eski ama hâlâ taze olan önceki haberleri koru (besleme düşürmüş olabilir)
  const ids = new Set(fresh.map(i => i.id));
  for (const o of prev.items) {
    const tpo = topics.find(t => t.id === o.topic);
    if (!ids.has(o.id) && tpo && !LOW.test(o.title) && now - new Date(o.date) < Math.max(KEEP_DAYS, tpo.maxAge || 0) * 864e5) {
      if (o.lang === 'en' && !o.imgTried && backfill++ < 150) { o.img = await pageImage(o.link); o.imgTried = true; }
      fresh.push(o); ids.add(o.id);
    }
  }
  // çeviri yarım kalmışları sonraki turda tamamla
  for (const m of fresh) {
    if (m.lang !== 'en' || m.translated || blocked || trUsed > TR_BUDGET * 0.9) continue;
    const f = path.join(ART, m.id + '.json');
    const a = await readJson(f, null);
    const lines = [m.title, m.summary || '-', ...(a?.body || []).flatMap(p => p.s.map(x => x.en))];
    const tr = await translateLines(lines);
    if (tr[0]) m.title_tr = tr[0];
    if (m.summary && tr[1]) m.summary_tr = tr[1];
    if (a) { let k = 2; for (const p of a.body) for (const s of p.s) { s.tr = s.tr || tr[k] || undefined; k++; } a.title_tr = m.title_tr; await fs.writeFile(f, JSON.stringify(a)); }
    m.translated = tr.every(Boolean);
  }

  fresh.sort((a, b) => new Date(b.date) - new Date(a.date));
  const out = {
    updated: new Date().toISOString(),
    topics: topics.map(t => ({ id: t.id, name: t.name, emoji: t.emoji, desc: t.desc || '', lang: t.lang || 'en', off: !!t.off })),
    items: fresh
  };
  await fs.writeFile(path.join(DATA, 'index.json'), JSON.stringify(out));
  // artık kullanılmayan makale dosyalarını sil
  for (const f of await fs.readdir(ART)) if (f.endsWith('.json') && !ids.has(f.slice(0, -5))) await fs.unlink(path.join(ART, f));
  await fs.writeFile(path.join(DATA, 'report.json'), JSON.stringify({ updated: out.updated, trUsed, blocked, feeds: feedReport }, null, 1));
  log(`Bitti: ${fresh.length} haber, ${fresh.filter(i => i.hasBody).length} tam metin, çeviri ${trUsed} karakter`);
}

main().catch(e => { console.error(e); process.exit(1); });
