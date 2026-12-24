'use strict';
/* Matematik: dersleri İngilizce anlatmaya yardımcı bölüm. İçerik matematik/*.json dosyalarında.
   Sekmesini ve ekranlarını kendisi ekler; app.js'ten $, LS, S, esc, toast, say, sentHTML ve kelime penceresini (R, showWord, hidePop) kullanır. */
(() => {
  const BOLUM = [['program', '🗓️ 90 gün'], ['dersler', '🧑‍🏫 Dersler'], ['okunus', '🔣 Okunuşlar'], ['terimler', '📖 Terimler'], ['kaliplar', '💬 Kalıplar']];
  const veri = {};
  let bolum = 'program', ders = null, calan = 0;
  const biten = new Set(LS.get('matBiten', []));
  const gunler = new Set(LS.get('matGun', []));   // okunan günler (1-90)
  let dil = LS.get('matDil', 'en');

  const bar = $('.tabbar');
  bar.querySelector('[data-view=settings]').insertAdjacentHTML('beforebegin', '<button data-view="math"><span>📐</span>Matematik</button>');
  bar.insertAdjacentHTML('beforebegin', `<main id="view-math" class="view" hidden>
    <input id="m-ara" class="m-ara" type="search" placeholder="Ara: kesir, slope, x²…" aria-label="Matematik bölümünde ara">
    <nav id="m-chips" class="chips"></nav><div id="m-liste"></div></main>
    <article id="m-ders" hidden><header class="rbar"><button id="m-geri" class="icon" aria-label="Geri">←</button>
    <div class="seg" id="m-dil"><button data-m="en">EN</button><button data-m="tr">TR</button><button data-m="both">EN+TR</button></div>
    <button id="m-cal" class="icon" aria-label="Dersi baştan sona dinle">▶</button></header><div id="m-govde" class="m-govde"></div></article>`);

  bar.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const acik = b.dataset.view === 'math';
    $('#view-math').hidden = !acik;
    if (acik) ac();
  });

  async function ac() {
    if (!veri.dersler) {
      $('#m-liste').innerHTML = '<div class="empty">Yükleniyor…</div>';
      try {
        const d = await Promise.all(BOLUM.map(async ([k]) => { const r = await fetch(`matematik/${k}.json`); if (!r.ok) throw r.status; return r.json(); }));
        BOLUM.forEach(([k], i) => veri[k] = d[i]);
      } catch { $('#m-liste').innerHTML = '<div class="empty">İçerik yüklenemedi. Bağlantını kontrol edip sekmeye yeniden dokun.</div>'; return; }
    }
    ciz();
  }

  const kucult = s => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/i̇/g, 'i');
  const kart = d => `<button class="m-kart" data-ders="${d.id}"><span class="e">${d.emoji}</span><span><b>${esc(d.ad)}</b><small>${esc(d.ad_tr)}${d.video ? ' · 🎬 video' : ''}</small></span>${biten.has(d.id) ? '<span class="ok" aria-label="Çalışıldı">✓</span>' : ''}</button>`;
  const gunBilgi = n => { const g = veri.program[n - 1]; return g.ders ? { ...veri.dersler.find(d => d.id === g.ders), gorev: g.gorev } : { ad: g.ad, ad_tr: g.ad_tr, gorev: g.gorev, bolum: [{ ad: 'Günün metni', s: g.s }] }; };
  const gunKart = n => { const g = gunBilgi(n); return `<button class="m-kart" data-gun="${n}"><span class="no">${n}</span><span><b>${esc(g.ad)}</b><small>${esc(g.ad_tr)}${g.video ? ' · 🎬 video' : ''}</small></span>${gunler.has(n) ? '<span class="ok" aria-label="Okundu">✓</span>' : ''}</button>`; };
  const AYLAR = ['1. ay: temel cümleler', '2. ay: konu anlatımı', '3. ay: tam dersler'];
  function programCiz() {
    const top = veri.program.length;
    let sira = 1; while (sira <= top && gunler.has(sira)) sira++;
    const ay = Math.min(2, Math.floor((sira - 1) / 30));
    let h = '<p class="m-ipucu">Her gün bir metin oku ve sonundaki konuşma görevini yap. Metinler giderek zorlaşır, 90. günde kendi dersini anlatırsın.</p>';
    if (sira <= top) { const g = gunBilgi(sira); h += `<button class="m-bugun" data-gun="${sira}"><span class="kick">Sıradaki metin · Gün ${sira}</span><b>${esc(g.ad)}</b><span>${esc(g.ad_tr)}</span></button>`; }
    else h += '<div class="m-bugun"><b>90 gün tamamlandı 🎉</b><span>Artık istediğin dersi seçip İngilizce anlatabilirsin.</span></div>';
    h += `<div class="m-iler"><i style="width:${gunler.size / top * 100}%"></i></div><p class="m-ipucu">${gunler.size} / ${top} gün</p>`;
    return h + AYLAR.map((ad, a) => `<details class="m-ay" ${a === ay ? 'open' : ''}><summary>${ad}</summary>${Array.from({ length: 30 }, (_, i) => gunKart(a * 30 + i + 1)).join('')}</details>`).join('');
  }
  // Seslendirmede " / " ve parantez içi okunmasın
  const sesli = s => s.replace(/\s*\([^)]*\)/g, '').replace(/\s\/\s/g, ', ').replace(/…/g, '');
  const dugme = (en, kayit) => `<button class="icon" data-say="${esc(sesli(en))}" aria-label="Dinle">🔊</button>${kayit ? `<button class="icon" data-w="${esc(en)}" data-tr="${esc(kayit)}" aria-label="Kelimelerime ekle">⭐</button>` : ''}`;
  const satir = {
    okunus: x => `<div class="m-sat"><div><span class="sem">${esc(x[0])}</span><br>${esc(x[1])}${x[2] ? `<div class="muted small">${esc(x[2])}</div>` : ''}</div>${dugme(x[1])}</div>`,
    terimler: x => `<div class="m-sat"><div><b>${esc(x[0])}</b><div class="tr">${esc(x[1])}</div></div>${dugme(x[0], x[1])}</div>`,
    kaliplar: x => `<div class="m-sat"><div>${esc(x[0])}<div class="tr">${esc(x[1])}</div></div>${dugme(x[0])}</div>`
  };
  const gruplar = (k, q) => veri[k].map(g => {
    const t = q ? g.t.filter(x => kucult(x.join(' ')).includes(q)) : g.t;
    return t.length ? `<h3>${esc(g.ad)}</h3>` + t.map(satir[k]).join('') : '';
  }).join('');

  function ciz() {
    const q = kucult($('#m-ara').value.trim());
    $('#m-chips').hidden = !!q;
    $('#m-chips').innerHTML = BOLUM.map(([k, ad]) => `<button class="chip ${k === bolum ? 'on' : ''}" data-b="${k}">${ad}</button>`).join('');
    let h = '';
    if (q) {
      h = veri.dersler.filter(d => kucult(d.ad + ' ' + d.ad_tr).includes(q)).map(kart).join('');
      if (h) h = '<h3>Dersler</h3>' + h;
      const gs = veri.program.map((_, i) => i + 1).filter(n => { const g = gunBilgi(n); return kucult(g.ad + ' ' + g.ad_tr).includes(q); });
      if (gs.length) h += '<h3>90 gün</h3>' + gs.map(gunKart).join('');
      h += ['okunus', 'terimler', 'kaliplar'].map(k => gruplar(k, q)).join('');
      h ||= '<div class="empty">Sonuç yok.</div>';
    } else if (bolum === 'program') h = programCiz();
    else if (bolum === 'dersler') {
      h = '<p class="m-ipucu">Her ders, sınıfta söyleyebileceğin cümlelerle hazır bir anlatımdır.</p>' +
        [...new Set(veri.dersler.map(d => d.kademe))].map(k => `<h3>${esc(k)}</h3>` + veri.dersler.filter(d => d.kademe === k).map(kart).join('')).join('');
    } else h = gruplar(bolum);
    $('#m-liste').innerHTML = h;
  }
  $('#m-ara').oninput = () => veri.dersler && ciz();
  $('#m-chips').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; bolum = b.dataset.b; ciz(); scrollTo(0, 0); };
  $('#m-liste').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ders) return dersAc({ ...veri.dersler.find(d => d.id === b.dataset.ders), kume: biten, anahtar: 'matBiten' });
    if (b.dataset.gun) return dersAc({ ...gunBilgi(+b.dataset.gun), id: +b.dataset.gun, kume: gunler, anahtar: 'matGun' });
    if (b.dataset.say) return say(b.dataset.say);
    if (b.dataset.w) {
      const w = b.dataset.w;
      if (S.words.some(x => x.w.toLowerCase() === w.toLowerCase())) return toast('Zaten kayıtlı');
      S.words.unshift({ w, tr: b.dataset.tr, ex: 'Matematik terimi', d: Date.now() }); LS.set('words', S.words); toast('⭐ Kaydedildi');
    }
  };

  /* ---------- Ders ekranı ---------- */
  function dersAc(d) {
    ders = d;
    history.pushState({ m: d.id }, '');
    $('#m-ders').hidden = false; $('#m-ders').scrollTop = 0; document.body.style.overflow = 'hidden';
    dersCiz();
  }
  const bittiYazi = () => ders.kume.has(ders.id) ? '✓ Tamamlandı (geri al)' : ders.kume === gunler ? 'Bugünün metnini okudum' : 'Çalıştım olarak işaretle';
  function dersCiz() {
    dur(); hidePop();
    R = { flat: ders.bolum.flatMap(b => b.s.map(([en, tr]) => ({ en, tr }))) };
    let k = 0;
    const metin = (dilKodu, en, tr, i) => dilKodu === 'tr' ? `<div class="trk">${esc(tr)}</div>` : `<div class="s" data-i="${i}">${sentHTML({ en }, 'en')}</div>`;
    const gun = ders.kume === gunler;
    $('#m-dil').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === dil));
    const ipucu = dil === 'tr' ? 'Türkçesine bakıp İngilizcesini söylemeyi dene, sonra cümleye dokunup kontrol et.' : dil === 'en' ? 'Cümleye dokun: Türkçesi açılır. Kelimeye basılı tut: anlamı çıkar. ▶ baştan sona okur.' : '▶ baştan sona okur.';
    $('#m-govde').innerHTML = `${gun ? `<div class="kick">Gün ${ders.id} / 90</div>` : ''}<h2>${esc(ders.ad)}</h2><div class="trk muted">${esc(ders.ad_tr)}</div><p class="muted small">${ipucu}</p>` +
      (ders.video ? `<video class="m-video" controls playsinline preload="none" poster="${ders.video}.jpg" src="${ders.video}.mp4"></video>` : '') +
      ders.bolum.map(b => `<h3>${esc(b.ad)}</h3>` + b.s.map(([en, tr, tahta]) => {
        const i = k++, ters = dil === 'tr' ? 'en' : 'tr';
        return `<div class="m-c" data-en="${esc(en)}"><div class="ic">${tahta ? `<span class="m-tahta">${esc(tahta)}</span>` : ''}${metin(dil === 'tr' ? 'tr' : 'en', en, tr, i)}<div class="iki" ${dil === 'both' ? '' : 'hidden'}>${metin(ters, en, tr, i)}</div></div><button class="icon" aria-label="Dinle">🔊</button></div>`;
      }).join('')).join('') +
      (ders.gorev ? `<div class="m-gorev"><b>🎙️ Konuşma görevi</b>${esc(ders.gorev)}</div>` : '') +
      `<div class="m-alt"><button class="btn" id="m-bitti">${bittiYazi()}</button></div>`;
  }
  $('#m-dil').onclick = e => { const b = e.target.closest('button'); if (!b) return; dil = b.dataset.m; LS.set('matDil', dil); dersCiz(); };
  // Basılı tut = kelime anlamı (okuyucudaki pencere)
  let bas = null;
  const govde = $('#m-govde');
  govde.addEventListener('pointerdown', e => {
    const w = e.target.closest('.w'); bas = { x: e.clientX, y: e.clientY };
    if (w) bas.t = setTimeout(() => { bas.uzun = true; showWord(w); navigator.vibrate?.(15); }, 450);
  });
  govde.addEventListener('pointermove', e => { if (bas && Math.hypot(e.clientX - bas.x, e.clientY - bas.y) > 10) clearTimeout(bas.t); });
  ['pointerup', 'pointercancel'].forEach(ev => govde.addEventListener(ev, () => bas && clearTimeout(bas.t)));
  govde.addEventListener('contextmenu', e => e.preventDefault());
  govde.onclick = e => {
    if (bas?.uzun) { bas = null; return; }
    hidePop();
    if (e.target.closest('#m-bitti')) {
      ders.kume.has(ders.id) ? ders.kume.delete(ders.id) : ders.kume.add(ders.id);
      LS.set(ders.anahtar, [...ders.kume]);
      $('#m-bitti').textContent = bittiYazi();
      return ciz();
    }
    const c = e.target.closest('.m-c'); if (!c) return;
    if (e.target.closest('.icon')) { dur(); return say(c.dataset.en); }
    if (dil !== 'both') { const i = c.querySelector('.iki'); i.hidden = !i.hidden; }
  };

  /* Baştan sona dinleme */
  function dur() {
    calan++;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    $('#m-cal').textContent = '▶'; $('#m-cal').setAttribute('aria-label', 'Dersi baştan sona dinle');
    document.querySelectorAll('.m-c.cal').forEach(x => x.classList.remove('cal'));
  }
  $('#m-cal').onclick = () => {
    if ($('#m-cal').textContent === '■') return dur();
    if (!('speechSynthesis' in window)) return toast('Cihaz sesli okumayı desteklemiyor');
    dur();
    const no = calan, hepsi = [...document.querySelectorAll('#m-govde .m-c')];
    $('#m-cal').textContent = '■'; $('#m-cal').setAttribute('aria-label', 'Durdur');
    const oku = i => {
      if (no !== calan) return;
      if (i >= hepsi.length) return dur();
      hepsi.forEach((x, j) => x.classList.toggle('cal', j === i));
      hepsi[i].scrollIntoView({ block: 'center', behavior: 'smooth' });
      const u = new SpeechSynthesisUtterance(hepsi[i].dataset.en); u.lang = 'en-US'; u.rate = .9;
      u.onend = () => oku(i + 1);
      u.onerror = () => { if (no === calan) { dur(); toast('Ses çalınamadı'); } };
      speechSynthesis.speak(u);
    };
    oku(0);
  };
  $('#m-geri').onclick = () => history.back();
  addEventListener('popstate', () => { if ($('#m-ders').hidden) return; dur(); hidePop(); $('#m-govde video')?.pause(); R = null; $('#m-ders').hidden = true; document.body.style.overflow = ''; });
})();
