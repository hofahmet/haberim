'use strict';
/* Konuşma sekmesi: mekanlara göre İngilizce konuşmalar.
   İçerik dialogs/*.txt dosyalarında. Biçim:
   # emoji Grup adı
   @ kimlik | emoji | İngilizce ad | Türkçe ad | Kısaltma=Konuşmacı
   Y: İngilizce = Türkçe      (Y her zaman kullanıcının kendisi)
   + İngilizce = Türkçe       (işine yarayacak ek kalıp) */
(() => {
  const FILES = ['01-havayolu', '02-ulasim', '03-konaklama', '04-yeme-icme', '05-alisveris', '06-eglence',
    '07-saglik', '08-hizmetler', '09-okul', '10-is', '11-ev', '12-sosyal'];
  const D = { groups: null, cat: 'all', q: '', done: new Set(LS.get('talkDone', [])) };

  function parse(txt, gid) {
    const g = { id: gid, name: '', emoji: '', items: [] };
    let d;
    const pair = s => { const i = s.indexOf(' = '); return { en: s.slice(0, i).trim(), tr: s.slice(i + 3).trim() }; };
    for (const l of txt.split('\n').map(x => x.trim()).filter(Boolean)) {
      if (l.startsWith('# ')) { const i = l.indexOf(' ', 2); g.emoji = l.slice(2, i); g.name = l.slice(i + 1); }
      else if (l.startsWith('@ ')) {
        const [id, emoji, en, tr, sp] = l.slice(2).split('|').map(x => x.trim());
        const who = { Y: 'You' };
        sp.split(',').forEach(x => { const [k, v] = x.split('='); who[k.trim()] = v.trim(); });
        g.items.push(d = { id, emoji, en, tr, who, lines: [], extra: [] });
      }
      else if (l.startsWith('+ ')) d.extra.push(pair(l.slice(2)));
      else { const i = l.indexOf(':'); d.lines.push({ k: l.slice(0, i), ...pair(l.slice(i + 1)) }); }
    }
    return g;
  }

  let loading;
  function loadTalks() {
    return loading ||= Promise.all(FILES.map(async f => {
      const r = await fetch(`dialogs/${f}.txt`);
      if (!r.ok) throw new Error(f);
      return parse(await r.text(), f);
    })).then(gs => { D.groups = gs; }).catch(e => { loading = null; throw e; });
  }

  const norm = s => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
  function render() {
    const total = D.groups.reduce((n, g) => n + g.items.length, 0);
    $('#talk-count').textContent = `${total} mekan · ${D.done.size} tanesini okudun`;
    $('#talk-chips').innerHTML = [{ id: 'all', emoji: '', name: 'Tümü' }, ...D.groups]
      .map(g => `<button class="chip ${D.cat === g.id ? 'on' : ''}" data-c="${g.id}">${g.emoji} ${esc(g.name)}</button>`).join('');
    const q = norm(D.q);
    const html = D.groups.filter(g => q || D.cat === 'all' || g.id === D.cat).map(g => {
      const its = g.items.filter(d => !q || norm(d.tr + ' ' + d.en + ' ' + g.name).includes(q));
      return its.length ? `<h3 class="pad">${g.emoji} ${esc(g.name)}</h3><div class="talk-grid">` + its.map(d =>
        `<button class="talk-card ${D.done.has(d.id) ? 'done' : ''}" data-id="${d.id}"><span class="e">${d.emoji}</span><span><b>${esc(d.tr)}</b><small lang="en">${esc(d.en)}</small></span></button>`).join('') + '</div>' : '';
    }).join('');
    $('#talk-list').innerHTML = html || '<div class="empty">Bu aramaya uyan mekan yok.</div>';
  }

  async function show() {
    if (!D.groups) {
      $('#talk-list').innerHTML = '<div class="empty">Yükleniyor…</div>';
      try { await loadTalks(); } catch { $('#talk-list').innerHTML = '<div class="empty">Konuşmalar yüklenemedi. Bağlantını kontrol edip sekmeye tekrar dokun.</div>'; return; }
    }
    render();
  }

  /* ---------- Sesli dinleme: iki konuşmacı, iki farklı ses ---------- */
  let cur = null, run = 0;
  function stop() { run++; if ('speechSynthesis' in window) speechSynthesis.cancel(); mark(-1); btn(false); }
  function btn(on) { const b = $('#talk-play'); if (b) b.textContent = on ? '⏹ Durdur' : '▶︎ Konuşmayı dinle'; }
  function mark(i) {
    document.querySelectorAll('#r-body .dl').forEach((p, n) => p.classList.toggle('now', n === i));
    if (i >= 0) document.querySelectorAll('#r-body .dl')[i]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function play() {
    if (!('speechSynthesis' in window)) return toast('Cihaz sesli okumayı desteklemiyor');
    stop();
    const me = run, lines = cur.lines;
    const vs = speechSynthesis.getVoices().filter(v => /^en[-_]/i.test(v.lang));
    btn(true);
    const next = i => {
      if (me !== run) return;
      if (i >= lines.length) return stop();
      mark(i);
      const u = new SpeechSynthesisUtterance(lines[i].en), mine = lines[i].k === 'Y';
      const v = mine ? vs[0] : vs[1] || vs[0];
      if (v) u.voice = v;
      u.lang = v ? v.lang : 'en-US'; u.rate = .9; u.pitch = mine ? 1 : 1.25;
      u.onend = () => next(i + 1);
      u.onerror = () => { if (me === run) { stop(); toast('Ses çalınamadı'); } };
      speechSynthesis.speak(u);
    };
    next(0);
  }

  function open(d) {
    cur = d;
    const body = d.lines.map(l => ({ who: d.who[l.k], me: l.k === 'Y', s: [l] }));
    if (d.extra.length) body.push({ h: true, s: [{ en: 'Useful phrases', tr: 'İşine yarayacak kalıplar' }] }, ...d.extra.map(s => ({ s: [s] })));
    openReader({ id: 'talk-' + d.id, kick: 'Konuşma', meta: `${d.emoji} ${d.tr}`, art: { title: d.en, title_tr: d.tr, body } });
    D.done.add(d.id); LS.set('talkDone', [...D.done]); render();
  }

  // Okuyucu her çizildiğinde (EN/TR değişince de) dinle düğmesini yerine koy
  new MutationObserver(() => {
    const m = $('#r-body .rmeta');
    if (!R || !String(R.it.id).startsWith('talk-') || !m || $('#talk-play')) return;
    const b = document.createElement('button'); b.id = 'talk-play'; b.className = 'btn';
    const c = document.createElement('div'); c.id = 'talk-role';
    c.innerHTML = '<button data-m="metin">🎤 Hazır metinle konuş<small>Rolünü oku, uygulama karşılık versin</small></button><button data-m="ai">✨ Doğaçlama konuş<small>Yapay zekayla serbest sohbet</small></button>';
    c.onclick = e => { const x = e.target.closest('button'); if (x) { stop(); Rol.open(cur, x.dataset.m); } };
    m.after(b, c); btn(false); run++;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    b.onclick = () => b.textContent.startsWith('⏹') ? stop() : play();
  }).observe($('#r-body'), { childList: true });
  addEventListener('popstate', e => { if (cur && !e.state?.r) { stop(); cur = null; } });

  $('#talk-chips').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; D.cat = b.dataset.c; D.q = $('#talk-q').value = ''; render(); };
  $('#talk-q').oninput = e => { D.q = e.target.value.trim(); if (D.groups) render(); };
  $('#talk-list').onclick = e => {
    const c = e.target.closest('.talk-card'); if (!c) return;
    open(D.groups.flatMap(g => g.items).find(d => d.id === c.dataset.id));
  };
  document.querySelector('.tabbar').addEventListener('click', e => { if (e.target.closest('[data-view=talk]')) show(); });
})();
