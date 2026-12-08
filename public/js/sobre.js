/* Visor del sobre: Sobre.mount({ name, frontUrl, backUrl }) -> { root, toolbar, reset, destroy } */
(function () {
  const slug = s => String(s || 'giftcard').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'giftcard';
  const TPL = `
<div class="glow"></div>
<div class="scene"><div class="float" id="float"><div class="card" id="card">
  <div class="face front" id="front"><div class="shine"></div></div>
  <div class="face back" id="back"><div class="shine"></div></div>
</div></div></div>
<div class="packwrap" id="packwrap"><div class="pack"><div class="strip" id="strip"></div><div class="pbody" id="pbody"></div></div></div>
<div class="giftmsg">¡Un regalo asombroso te espera!</div>
<div class="rotatehint">
  <svg class="rotico" viewBox="0 0 48 48" width="34" height="34" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M38 24a14 14 0 0 1-24.5 9.3"/><path d="M10 24a14 14 0 0 1 24.5-9.3"/><path d="M36 8v7h-7"/><path d="M12 40v-7h7"/></svg>
  <span>Girar</span>
</div>
<div class="packhint">Desliza sobre la parte de arriba del sobre para abrirlo</div>
<div class="controls">
  <button class="btn dl" id="dl" type="button">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>
    <span>Descarga tu tarjeta</span>
  </button>
</div>
<div class="flash"></div>
<div class="tb" id="tbl"></div>`;

  function mount(opts) {
    const root = document.createElement('div');
    root.className = 'sv closed';
    root.innerHTML = TPL;
    document.body.appendChild(root);
    const $ = id => root.querySelector('#' + id);
    const el = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };
    const body = root;                       // las clases de estado (closed, opening...) viven en el visor

    $('front').style.backgroundImage = `url("${opts.frontUrl}")`;
    $('back').style.backgroundImage = `url("${opts.backUrl}")`;

    const card = $('card'), floatEl = $('float'), scene = document.querySelector('.scene');
  const wrap = $('packwrap'), strip = $('strip'), pbody = $('pbody');
  let ry = 180, rx = 0, vy = 0, dragging = false, lastX = 0, lastY = 0, lastT = 0;
  let opened = false, prevRy = 0, prevRx = 0, shine = 0, tearing = false, busy = false, tx0 = 0;
  let mode = 'client', alive = true;
  const W = () => card.offsetWidth;
  const prime = () => { scene.style.transform = `translateY(${W() * 0.1}px)`; };

  // ---------- Giro de la carta ----------
  card.addEventListener('pointerdown', e => {
    if (!opened) return;
    dragging = true;
    body.classList.remove('showrot');
    card.setPointerCapture(e.pointerId);
    card.classList.add('dragging');
    lastX = e.clientX; lastY = e.clientY; lastT = performance.now();
    vy = vx = 0;
  });
  let vx = 0;
  card.addEventListener('pointermove', e => {
    if (!dragging) return;
    const now = performance.now(), dt = Math.max(now - lastT, 1);
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    ry += dx * 0.6;
    rx = Math.max(-28, Math.min(28, rx - dy * 0.25));
    vy = (dx * 0.6) / dt * 16;
    lastX = e.clientX; lastY = e.clientY; lastT = now;
  });
  const endDrag = () => { dragging = false; card.classList.remove('dragging'); };
  card.addEventListener('pointerup', endDrag);
  card.addEventListener('pointercancel', endDrag);

  function frame(t) {
    if (!alive) return;
    if (mode === 'client') {
      if (!dragging) {
        ry += vy; vy *= 0.95;
        if (Math.abs(vy) < 2) ry += (Math.round(ry / 180) * 180 - ry) * 0.08;
        rx += (0 - rx) * 0.08;
      }
      floatEl.style.transform = `translateY(${Math.sin(t / 700) * 8}px)`;
      card.style.transform = `rotateX(${rx + Math.sin(t / 1100) * 1.5}deg) rotateY(${ry}deg)`;
      // luz suave: se desplaza con el \u00e1ngulo y se intensifica con el movimiento
      const pos = ((((ry % 360) + 360) % 360) % 180) / 180 * 100;
      const motion = Math.abs(ry - prevRy) + Math.abs(rx - prevRx) * 1.5;
      prevRy = ry; prevRx = rx;
      shine += (Math.min(1, motion / 6) - shine) * 0.12;
      card.style.setProperty('--hp', pos + '%');
      card.style.setProperty('--hi', (0.4 + 0.6 * shine).toFixed(3));
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---------- Sonido (sintetizado, sin archivos) ----------
  let actx = null, muted = false;
  const audio = () => {
    if (muted) return null;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { return null; }
    return actx;
  };
  const noiseSrc = (c, dur) => {
    const b = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = b; return s;
  };
  function sndTear() {          // papel de aluminio rasgándose
    const c = audio(); if (!c) return;
    const t = c.currentTime, n = noiseSrc(c, 0.5), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'bandpass'; f.Q.value = 1.1;
    f.frequency.setValueAtTime(1500, t); f.frequency.exponentialRampToValueAtTime(6000, t + 0.4);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.55, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    n.connect(f); f.connect(g); g.connect(c.destination); n.start(t);
  }
  function sndWhoosh() {        // la carta sube
    const c = audio(); if (!c) return;
    const t = c.currentTime, n = noiseSrc(c, 1.1), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'lowpass'; f.frequency.setValueAtTime(250, t); f.frequency.exponentialRampToValueAtTime(2500, t + 0.9);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.25, t + 0.4); g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    n.connect(f); f.connect(g); g.connect(c.destination); n.start(t);
  }
  function sndChime() {         // destello de revelación
    const c = audio(); if (!c) return;
    const t = c.currentTime;
    [784, 988, 1175, 1568, 1976].forEach((fr, i) => {
      const o = c.createOscillator(), g = c.createGain(), s = t + i * 0.09;
      o.type = i % 2 ? 'sine' : 'triangle'; o.frequency.value = fr;
      g.gain.setValueAtTime(0.0001, s); g.gain.linearRampToValueAtTime(0.16, s + 0.02); g.gain.exponentialRampToValueAtTime(0.001, s + 1.4);
      o.connect(g); g.connect(c.destination); o.start(s); o.stop(s + 1.5);
    });
  }

  // ---------- Apertura del sobre ----------
  function setTear(p) {
    strip.dataset.p = p;
    strip.style.transform = `translate(${p * W() * 0.9}px, ${-Math.abs(p) * 14}px) rotate(${p * 10}deg)`;
  }
  strip.addEventListener('pointerdown', e => {
    if (busy || opened) return;
    tearing = true; tx0 = e.clientX; audio();
    strip.setPointerCapture(e.pointerId);
  });
  strip.addEventListener('pointermove', e => {
    if (tearing) setTear(Math.max(-1, Math.min(1, (e.clientX - tx0) / W())));
  });
  const endTear = () => {
    if (!tearing) return;
    tearing = false;
    const p = +strip.dataset.p || 0;
    if (Math.abs(p) > 0.45) openPack(p);
    else {
      strip.style.transition = 'transform .25s';
      setTear(0);
      setTimeout(() => { strip.style.transition = ''; }, 260);
    }
  };
  strip.addEventListener('pointerup', endTear);
  strip.addEventListener('pointercancel', endTear);

  const fit = () => Math.max(1, Math.min(1.3, innerWidth * 0.9 / W(), (innerHeight - 260) / (W() * 1.4)));
  async function openPack(p) {
    busy = true;
    body.classList.add('opening');
    sndTear();
    const w = W(), dir = p < 0 ? -1 : 1;
    const pr = wrap.querySelector('.pack').getBoundingClientRect();
    const cardTop0 = pr.top + pr.height / 2 - w * 0.6;
    const rise = Math.max(w * 0.2, Math.min(w * 0.8, cardTop0 - w * 0.1 - 72));
    await strip.animate([{ transform: `translate(${dir * w * 1.3}px, -140px) rotate(${dir * 28}deg)`, opacity: 0 }],
      { duration: 450, easing: 'ease-in', fill: 'forwards' }).finished;
    body.classList.add('glow-on'); sndWhoosh();
    await scene.animate([{ transform: `translateY(${w * 0.1}px)` }, { transform: `translateY(${-rise}px)` }],
      { duration: 1000, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }).finished;
    await new Promise(r => setTimeout(r, 300));
    body.classList.add('flash-on'); sndChime();
    setTimeout(() => body.classList.remove('flash-on'), 700);
    pbody.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: `translateY(${w * 0.4}px)`, opacity: 0 }],
      { duration: 600, easing: 'ease-in', fill: 'forwards' });
    const big = fit();
    await scene.animate([{ transform: `translateY(${-rise}px) scale(1)` }, { transform: `translateY(0px) scale(${big})` }],
      { duration: 700, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'forwards' }).finished;
    scene.getAnimations().forEach(a => a.cancel());
    scene.style.transform = `scale(${big})`;
    wrap.style.display = 'none';
    opened = true; busy = false;
    body.classList.remove('closed');
    body.classList.add('showrot');
    vy = -13;   // la carta da la vuelta y muestra el frente
  }

  function resetPack() {
    [strip, pbody, scene].forEach(n => n.getAnimations().forEach(a => a.cancel()));
    strip.style.transform = ''; strip.dataset.p = 0;
    tearing = false; busy = false; dragging = false; opened = false;
    ry = 180; rx = 0; vy = 0;
    wrap.style.display = 'flex';
    body.classList.remove('showrot', 'opening', 'glow-on', 'flash-on');
    body.classList.add('closed');
    prime();
  }

    // ---------- Descargas ----------
    // En celular usa la hoja de compartir (permite "Guardar imagen" en la galería); en computadora descarga el archivo.
    const files = {};
    const label = { front: 'frente', back: 'reverso' };
    async function load(side) {
      if (files[side]) return files[side];
      const blob = await (await fetch(side === 'front' ? opts.frontUrl : opts.backUrl)).blob();
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[blob.type] || 'png';
      return (files[side] = new File([blob], `${slug(opts.name)}-${label[side]}.${ext}`, { type: blob.type }));
    }
    const touch = matchMedia('(pointer: coarse)').matches;
    const save = file => {
      const a = el('a'); a.href = URL.createObjectURL(file); a.download = file.name;
      root.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    async function downloadAll() {
      try {
        // Si ya est\u00e1n precargadas se llama a compartir sin esperar (los celulares lo exigen dentro del toque).
        const list = (files.front && files.back) ? [files.front, files.back] : await Promise.all([load('front'), load('back')]);
        if (touch && navigator.canShare && navigator.canShare({ files: list })) { await navigator.share({ files: list }); return; }
        for (const f of list) { save(f); await new Promise(r => setTimeout(r, 500)); }
      } catch (e) { /* cancelado por el usuario */ }
    }
    $('dl').addEventListener('click', downloadAll);
    load('front').catch(() => {}); load('back').catch(() => {});   // precarga, para que compartir responda al instante

    resetPack();
    const onResize = () => { if (opened) scene.style.transform = `scale(${fit()})`; };
    addEventListener('resize', onResize);
    return {
      root, toolbar: $('tbl'), reset: resetPack,
      destroy() { alive = false; removeEventListener('resize', onResize); root.remove(); try { actx && actx.close(); } catch (e) {} }
    };
  }
  window.Sobre = { mount };
})();
