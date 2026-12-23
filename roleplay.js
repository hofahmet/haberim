'use strict';
/* Karşılıklı konuşma, bas konuş yöntemiyle. İki mod:
   - metin: karşı tarafın repliklerini uygulama seslendirir, kullanıcı kendi repliğini söyler
   - ai: karşı tarafı Gemini oynar, konuşma doğaçlamadır. Kullanıcının kendi ücretsiz anahtarı
     yalnızca bu cihazda (localStorage) durur; depoya asla yazılmaz.
   Ses tanıma tarayıcının ücretsiz Web Speech API'sidir; yoksa ya da izin verilmezse yazarak sürer. */
const Rol = (() => {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const PASS = .6;
  const el = document.createElement('section');
  el.id = 'rol'; el.hidden = true;
  el.innerHTML = `<header class="rbar"><button class="icon" id="rol-x" aria-label="Kapat">✕</button><b id="rol-t"></b><span id="rol-n" class="muted small"></span></header>
    <div id="rol-log"></div><div id="rol-turn"></div>`;
  document.body.append(el);
  let d, mode, i, run = 0, scores, rec, tries, chat;

  /* ---------- Karşılaştırma ---------- */
  const NUM = Object.fromEntries('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ').map((w, n) => [w, n]));
  'thirty forty fifty sixty seventy eighty ninety'.split(' ').forEach((w, n) => NUM[w] = (n + 3) * 10);
  function words(s) {
    const raw = s.toLowerCase().replace(/[’‘]/g, "'")
      .replace(/\bcan't\b/g, 'can not').replace(/\bwon't\b/g, 'will not').replace(/n't\b/g, ' not')
      .replace(/'m\b/g, ' am').replace(/'re\b/g, ' are').replace(/'ll\b/g, ' will').replace(/'ve\b/g, ' have').replace(/'d\b/g, ' would')
      .replace(/\b(it|that|what|where|there|here|who|how|she|he|let)'s\b/g, '$1 is').replace(/'/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
    const out = [];
    for (const w of raw) {
      const n = Object.hasOwn(NUM, w) ? NUM[w] : null, p = out[out.length - 1];
      if (n > 0 && n < 10 && p?.tens) out[out.length - 1] = { w: String(+p.w + n) };
      else out.push(n == null ? { w } : { w: String(n), tens: n >= 20 });
    }
    return out.map(x => x.w);
  }
  // En uzun ortak sıra: hedef cümlenin ne kadarı söylendi
  function score(target, said) {
    const a = words(target), b = words(said);
    const t = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let x = 1; x <= a.length; x++) for (let y = 1; y <= b.length; y++)
      t[x][y] = a[x - 1] === b[y - 1] ? t[x - 1][y - 1] + 1 : Math.max(t[x - 1][y], t[x][y - 1]);
    return a.length ? t[a.length][b.length] / a.length : 0;
  }

  /* ---------- Ses ---------- */
  function speak(text, done, rate = .9) {
    if (!('speechSynthesis' in window)) return done && setTimeout(done, 600);
    const me = run; let ended = false;
    const fin = () => { if (ended) return; ended = true; clearTimeout(t); if (me === run && done) done(); };
    const t = setTimeout(fin, 4000 + text.length * 120); // bazı cihazlarda onend hiç gelmiyor
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = speechSynthesis.getVoices().find(v => /^en[-_]/i.test(v.lang));
    if (v) u.voice = v;
    u.lang = v ? v.lang : 'en-US'; u.rate = rate;
    u.onend = u.onerror = fin;
    speechSynthesis.speak(u);
  }
  function stopAll() {
    run++;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    stopMic();
  }

  /* ---------- Akış ---------- */
  const log = $('#rol-log'), turn = $('#rol-turn');
  function bubble(who, text, me, note) {
    const b = document.createElement('div'); b.className = 'dl' + (me ? ' me' : '');
    b.innerHTML = `<b class="who">${esc(who)}</b><span>${esc(text)}</span>${note ? `<small>${esc(note)}</small>` : ''}`;
    log.append(b); b.scrollIntoView({ block: 'end', behavior: 'smooth' });
    return b;
  }
  function next() {
    if (i >= d.lines.length) return finish();
    const l = d.lines[i];
    $('#rol-n').textContent = `${i + 1}/${d.lines.length}`;
    if (l.k === 'Y') return myTurn(l);
    const b = bubble(d.who[l.k], l.en, false);
    b.dataset.tr = l.tr;
    turn.innerHTML = '<p class="muted small">🔊 Dinle… (Türkçesi için balona dokun)</p>';
    speak(l.en, () => { i++; next(); });
  }
  function myTurn(l) {
    tries = 0;
    turn.innerHTML = `<p class="small muted">Sıra sende. İngilizce söyle:</p><p class="rol-tr">${esc(l.tr)}</p>
      <p id="rol-hint" class="rol-en" hidden>${esc(l.en)}</p><p id="rol-fb" class="small" aria-live="polite"></p>
      ${INPUT}
      <div class="pop-a"><button class="btn" id="rol-tip">💡 İpucu</button><button class="btn" id="rol-hear">🔊 Nasıl denir?</button><button class="btn" id="rol-skip">Geç →</button></div>`;
    const tip = () => { $('#rol-hint').hidden = false; };
    $('#rol-tip').onclick = tip;
    $('#rol-hear').onclick = () => { stopMic(); tip(); speak(l.en, null, .8); };
    $('#rol-skip').onclick = () => { stopMic(); bubble('You', l.en, true, 'geçildi'); scores.push(0); advance(); };
    bindInput(l.en, said => check(l, said));
  }
  /* ---------- Bas konuş ---------- */
  const INPUT = `${Rec ? '<button class="go" id="rol-mic" type="button">🎤 Basılı tut ve konuş</button>' : ''}
      <form id="rol-form"><input id="rol-in" autocomplete="off" autocapitalize="sentences" lang="en" placeholder="${Rec ? 'ya da yaz' : 'İngilizcesini yaz'}…" aria-label="İngilizce yanıtın"><button class="btn">Gönder</button></form>`;
  function bindInput(target, done) {
    $('#rol-form').onsubmit = e => { e.preventDefault(); const v = $('#rol-in').value.trim(); if (v) { stopMic(); done(v); } };
    const m = $('#rol-mic'); if (!m) return;
    m.oncontextmenu = e => e.preventDefault();
    m.onpointerdown = e => { e.preventDefault(); try { m.setPointerCapture(e.pointerId); } catch { } if (!rec) listen(target, done); };
    m.onpointerup = m.onpointercancel = () => rec?.release();
  }
  function micUI(on) { const m = $('#rol-mic'); if (m) { m.textContent = on ? '🔴 Dinliyorum… bitince bırak' : '🎤 Basılı tut ve konuş'; m.classList.toggle('rec', on); } }
  function stopMic() { if (rec) { rec.kill(); rec = null; micUI(false); } }
  // Android'de parçalar birikerek tekrar gelebiliyor ("hi", "hi there"): öncekini kapsayanı onun yerine koy
  function join(parts) {
    const out = [];
    for (const p of parts.map(x => x.trim()).filter(Boolean)) {
      const last = out[out.length - 1];
      if (last && p.toLowerCase().startsWith(last.toLowerCase())) out[out.length - 1] = p; else out.push(p);
    }
    return out.join(' ');
  }
  function listen(target, done) {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    const fb = $('#rol-fb'); fb.textContent = '';
    let r, held = true, before = '', now = '', err = '', timer, restarts = 0;
    const all = () => join([before, now]);
    const end = () => {
      if (rec !== me) return;
      me.kill(); rec = null; micUI(false);
      if (all()) return done(all());
      fb.textContent = err === 'not-allowed' || err === 'service-not-allowed'
        ? 'Mikrofona izin verilmedi. Tarayıcı ayarlarından izin ver ya da yazarak devam et.'
        : err === 'network' ? 'Ses tanıma için internet gerekiyor. Yazarak devam edebilirsin.'
        : 'Seni duyamadım. Düğmeyi basılı tutup konuş, bitince bırak.';
    };
    const begin = () => {
      r = new Rec(); r.lang = 'en-US'; r.interimResults = true; r.continuous = true; r.maxAlternatives = target ? 3 : 1;
      r.onresult = e => {
        // Hazır metinde seçeneklerden hedefe en yakın olanı al
        now = join([...e.results].map(x => { const a = [...x].map(y => y.transcript); return target ? a.sort((p, q) => score(target, q) - score(target, p))[0] : a[0]; }));
        fb.textContent = all();
      };
      r.onerror = e => { if (e.error !== 'no-speech') err = e.error; };
      // Tanıma sessizlikte kendiliğinden biterse, düğme basılı oldukça sürdür
      r.onend = () => { before = all(); now = ''; if (held && !err && restarts++ < 20) { try { return begin(); } catch { } } end(); };
      r.start();
    };
    const me = rec = {
      release() { if (!held) return; held = false; micUI(false); try { r.stop(); } catch { } timer = setTimeout(end, 2500); },
      kill() { held = false; clearTimeout(timer); if (r) { r.onresult = r.onend = r.onerror = null; try { r.abort(); } catch { } } }
    };
    try { begin(); micUI(true); }
    catch { stopMic(); fb.textContent = 'Mikrofon açılamadı. Yazarak devam edebilirsin.'; }
  }
  function check(l, said) {
    const s = score(l.en, said);
    if (s >= PASS) {
      bubble('You', said, true, s > .95 ? '✓ Harika!' : '✓ Örnek: ' + l.en); scores.push(s); return advance();
    }
    tries++;
    $('#rol-hint').hidden = false;
    $('#rol-fb').innerHTML = `“${esc(said)}” dedin. Örnek cümle yukarıda; tekrar dene ya da kendi cümlenle devam et. <button class="btn" id="rol-own" type="button">Benimki de olur →</button>`;
    $('#rol-own').onclick = () => { stopMic(); bubble('You', said, true, 'Örnek: ' + l.en); scores.push(s); advance(); };
  }
  function advance() {
    turn.innerHTML = ''; i++; const me = run;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    setTimeout(() => { if (me === run) next(); }, 500);
  }
  function finish() {
    const ok = scores.filter(s => s >= PASS).length;
    $('#rol-n').textContent = '';
    turn.innerHTML = `<h3>🎉 Konuşma bitti</h3><p>${scores.length} cümlenin ${ok} tanesini örneğe yakın söyledin.</p>
      <button class="go" id="rol-again">Baştan konuş</button><div class="pop-a"><button class="btn" id="rol-end">Kapat</button></div>`;
    logRead();
    $('#rol-again').onclick = start; $('#rol-end').onclick = () => history.back();
  }
  /* ---------- Yapay zeka ile doğaçlama ---------- */
  // Hızlı ve günlük ücretsiz sınırı yüksek olanlar önce; biri dolarsa ya da kalkarsa sıradaki denenir
  const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];
  let mi = 0;
  const aiWho = () => Object.entries(d.who).find(([k]) => k !== 'Y')[1];
  const rules = () => `You are role-playing with a Turkish adult who is learning English (intermediate level).
Scene: "${d.en}". You play: ${aiWho()}. The learner plays the other person (as in this sample, but improvise freely and do not copy it):
${d.lines.slice(0, 4).map(l => (l.k === 'Y' ? 'Learner' : aiWho()) + ': ' + l.en).join('\n')}
Rules: stay in character; one or two short, natural sentences; ask something so the talk continues; react to what the learner really says, sometimes add a small surprise. The learner's words come from speech recognition, so ignore punctuation, capitals and likely mishearings.
Answer with ONLY a JSON object: {"reply": your line in English, "reply_tr": its natural Turkish translation, "fix": the learner's last sentence corrected in English, or "" if it was fine, "hint": one sentence the learner could say next, in English, "end": true only when the scene has naturally finished}`;
  async function ask() {
    const body = JSON.stringify({ systemInstruction: { parts: [{ text: rules() }] }, contents: chat });
    let last = '';
    for (let n = 0; n < MODELS.length; n++) {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 25000);
      let res, j;
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELS[mi]}:generateContent`,
          { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': LS.get('gemKey', '') }, body, signal: ac.signal });
        j = await res.json();
      } catch { throw new Error('net'); } finally { clearTimeout(t); }
      if (res.ok) {
        const txt = (j.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
        let o; try { o = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1)); } catch { o = { reply: txt.startsWith('{') ? '' : txt }; }
        if (typeof o.reply === 'string' && o.reply) return o;
        last = 'empty';
      } else {
        last = res.status === 429 ? 'quota' : 'api';
        if (res.status === 401 || res.status === 403 || /API key/i.test(j.error?.message || '')) throw new Error('key');
      }
      mi = (mi + 1) % MODELS.length;
    }
    throw new Error(last);
  }
  function keyForm(msg) {
    turn.innerHTML = `<h3>✨ Doğaçlama için ücretsiz anahtar</h3>${msg ? `<p class="small"><b>${esc(msg)}</b></p>` : ''}
      <ol class="small"><li><a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a>'yu aç, Google hesabınla gir.</li><li><b>Create API key</b>'e dokun, anahtarı kopyala. Kart bilgisi ekleme, böylece ücret çıkmaz.</li><li>Aşağıya yapıştır. Bir kez yeterli.</li></ol>
      <form id="rol-key"><input id="rol-k" type="password" autocomplete="off" placeholder="Anahtarı yapıştır" aria-label="Gemini anahtarı"><button class="btn">Kaydet</button></form>
      <p class="small muted">Anahtar yalnızca bu cihazda saklanır. Ücretsiz kullanımda Google yazışmaları ürünlerini geliştirmek için kullanabilir; özel bilgi paylaşma.</p>`;
    $('#rol-key').onsubmit = e => { e.preventDefault(); const k = $('#rol-k').value.trim(); if (!k) return; LS.set('gemKey', k); start(); };
  }
  async function aiTurn() {
    const me = run;
    turn.innerHTML = `<p class="muted small">${esc(aiWho())} düşünüyor…</p>`;
    let o;
    try { o = await ask(); } catch (e) {
      if (me !== run) return;
      if (e.message === 'key') { return keyForm('Anahtar kabul edilmedi. Kontrol edip yeniden yapıştır.'); }
      turn.innerHTML = `<p>${e.message === 'quota' ? 'Ücretsiz kullanım sınırı şimdilik doldu. Biraz sonra dene ya da hazır metinle konuş.' : e.message === 'net' ? 'Bağlantı kurulamadı.' : 'Yapay zeka şu an yanıt vermedi.'}</p><button class="go" id="rol-retry">Tekrar dene</button>`;
      $('#rol-retry').onclick = aiTurn; return;
    }
    if (me !== run) return;
    chat.push({ role: 'model', parts: [{ text: JSON.stringify(o) }] });
    const mine = log.querySelector('.dl.me:last-child');
    if (mine && o.fix) { const s = document.createElement('small'); s.textContent = '✏️ Daha doğrusu: ' + o.fix; mine.append(s); }
    bubble(aiWho(), o.reply, false).dataset.tr = o.reply_tr || '…';
    if (o.end) { speak(o.reply); return aiEnd(); }
    turn.innerHTML = `<p id="rol-fb" class="small" aria-live="polite">Sıra sende. İçinden geleni söyle.</p><p id="rol-hint" class="rol-en" hidden>${esc(o.hint || '')}</p>${INPUT}
      <div class="pop-a">${o.hint ? '<button class="btn" id="rol-tip">💡 Ne diyebilirim?</button>' : ''}<button class="btn" id="rol-re">🔊 Tekrar</button><button class="btn" id="rol-stop">Bitir</button></div>`;
    if (o.hint) $('#rol-tip').onclick = () => { $('#rol-hint').hidden = false; };
    $('#rol-re').onclick = () => { stopMic(); speak(o.reply, null, .8); };
    $('#rol-stop').onclick = () => { stopAll(); aiEnd(); };
    bindInput('', said => { bubble('You', said, true); chat.push({ role: 'user', parts: [{ text: said }] }); aiTurn(); });
    speak(o.reply);
  }
  function aiEnd() {
    const n = log.querySelectorAll('.dl.me').length;
    turn.innerHTML = `<h3>🎉 Konuşma bitti</h3><p>${n} cümle kurdun. ✏️ notlarına bir göz at.</p><button class="go" id="rol-again">Baştan konuş</button>
      <div class="pop-a"><button class="btn" id="rol-end">Kapat</button><button class="btn" id="rol-newkey">Anahtarı değiştir</button></div>`;
    if (n) logRead();
    $('#rol-again').onclick = start; $('#rol-end').onclick = () => history.back();
    $('#rol-newkey').onclick = () => keyForm();
  }

  function start() {
    stopAll(); i = 0; scores = []; log.innerHTML = ''; $('#rol-n').textContent = '';
    if (mode !== 'ai') return next();
    if (!LS.get('gemKey', '')) return keyForm();
    chat = [{ role: 'user', parts: [{ text: '(The scene starts. You speak first.)' }] }];
    aiTurn();
  }
  function open(x, m) {
    d = x; mode = m; $('#rol-t').textContent = `${d.emoji} ${d.tr}`;
    history.pushState({ rol: d.id }, ''); el.hidden = false; start();
  }
  log.onclick = e => {
    const b = e.target.closest('[data-tr]'); if (!b) return;
    const s = b.querySelector('small'); if (s) return s.remove();
    const n = document.createElement('small'); n.textContent = b.dataset.tr; b.append(n);
  };
  $('#rol-x').onclick = () => history.back();
  // Geri tuşu yalnızca bu ekranı kapatır; altındaki okuyucu, dönülen kayıtta r olduğu için açık kalır (app.js)
  addEventListener('popstate', () => { if (!el.hidden) { stopAll(); el.hidden = true; } });
  return { open, score };
})();
