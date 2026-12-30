/* ---------- вход ---------- */
function enterSite(data){
  letters = data;
  gate.hidden = true;
  app.hidden = false;
  buildGrid();
  renderAdminBar();
  tick();
}
$('gate-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('gate-btn'), err = $('gate-err'), input = $('pw');
  err.hidden = true;
  if (!input.value.trim()){ input.focus(); return; }
  btn.disabled = true; btn.textContent = 'Проверяем…';
  try{
    await sealedReady;
    if (!SEALED) throw new Error('sealed missing');
    let data = null, isAdmin = false;
    try{
      data = await decryptLetters(input.value, SEALED);
    }catch(e){
      if (SEALED_ADMIN){
        try{ data = await decryptLetters(input.value, SEALED_ADMIN); isAdmin = true; }catch(e2){}
      }
    }
    if (!data || !validLetters(data)) throw new Error('bad password');
    if (isAdmin){ adminMode = true; sessionStorage.setItem('tl.admin', '1'); }
    localStorage.setItem(LS_LETTERS, JSON.stringify(data));
    input.value = '';
    enterSite(data);
  }catch(ex){
    err.textContent = SEALED ? 'Неверный пароль. Попробуй ещё раз.' : 'Не удалось загрузить данные. Обнови страницу.';
    err.hidden = false;
    const card = $('gate-card');
    card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
    input.select();
  }finally{
    btn.disabled = false; btn.textContent = 'Открыть';
  }
});

$('logout').addEventListener('click', () => {
  localStorage.removeItem(LS_LETTERS);
  sessionStorage.removeItem('tl.admin');
  adminMode = false; simUtc = null;
  letters = null;
  closeAll();
  renderAdminBar();
  app.hidden = true;
  gate.hidden = false;
  $('pw').focus();
});

/* ---------- звук ---------- */
function playOpenSound(){
  if (muted) return;
  try{
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const ctx = audioCtx, t = ctx.currentTime;
    const dur = .5;
    const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 1.7);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2500; bp.Q.value = .7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(.0001, t);
    g.gain.exponentialRampToValueAtTime(.15, t + .06);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    src.connect(bp); bp.connect(g); g.connect(ctx.destination); src.start(t);
    [523.25, 783.99].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const og = ctx.createGain(); const st = t + .6 + i * .2;
      og.gain.setValueAtTime(.0001, st);
      og.gain.exponentialRampToValueAtTime(.06, st + .04);
      og.gain.exponentialRampToValueAtTime(.0001, st + 1.15);
      o.connect(og); og.connect(ctx.destination); o.start(st); o.stop(st + 1.25);
    });
  }catch(e){ /* звук не критичен */ }
}
function renderSoundBtn(){
  $('sound-icon').setAttribute('href', muted ? '#i-sound-off' : '#i-sound-on');
  const btn = $('sound-btn');
  btn.setAttribute('aria-pressed', String(muted));
  btn.setAttribute('aria-label', muted ? 'Включить звук' : 'Выключить звук');
}
$('sound-btn').addEventListener('click', () => {
  muted = !muted;
  localStorage.setItem(LS_MUTE, muted ? '1' : '0');
  renderSoundBtn();
});

/* ---------- сетка ---------- */
const envEls = [];
function buildGrid(){
  grid.innerHTML = '';
  envEls.length = 0;
  for (let m = 1; m <= 12; m++){
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'env';
    btn.dataset.month = m;
    btn.style.animationDelay = (m * 45) + 'ms';
    btn.innerHTML =
      '<span class="env-art" aria-hidden="true">' +
        '<span class="env-back"></span><span class="env-front"></span><span class="env-flap"></span>' +
        '<span class="env-seal"><span class="seal-num">' + m + '</span>' +
        '<svg class="icon seal-lock"><use href="#i-lock"/></svg></span>' +
      '</span>' +
      '<span class="env-name">' + MONTHS[m-1] + '</span>' +
      '<span class="env-status"></span>';
    btn.addEventListener('click', () => onEnvClick(m, btn));
    grid.appendChild(btn);
    envEls.push({m, btn, status: btn.querySelector('.env-status'), last: ''});
  }
}
function updateGrid(){
  for (const e of envEls){
    const open = isOpen(e.m), current = isCurrent(e.m), read = readSet.has(e.m);
    e.btn.classList.toggle('locked', !open);
    e.btn.classList.toggle('current', open && current);
    let html, cls;
    if (!open){
      cls = ''; html = '<svg class="icon"><use href="#i-lock"/></svg> закрыто';
      e.btn.setAttribute('aria-label', MONTHS[e.m-1] + ': закрыто, откроется ' + fmtDate.format(unlockUtc(e.m)));
    } else if (read){
      cls = 'read'; html = '<svg class="icon"><use href="#i-heart"/></svg> прочитано';
      e.btn.setAttribute('aria-label', MONTHS[e.m-1] + ': письмо прочитано, открыть ещё раз');
    } else {
      cls = 'open'; html = 'открыть';
      e.btn.setAttribute('aria-label', MONTHS[e.m-1] + ': письмо доступно, открыть');
    }
    const sig = cls + html;
    if (sig !== e.last){
      e.status.className = 'env-status' + (cls ? ' ' + cls : '');
      e.status.innerHTML = html;
      e.last = sig;
    }
  }
}
function onEnvClick(m, btn){
  lastFocus = btn;
  if (isOpen(m)) openLetter(m);
  else openLock(m);
}

/* ---------- модалка таймера ---------- */
function openLock(m){
  lockTarget = {month: m, utc: unlockUtc(m)};
  $('lock-when').textContent = 'Письмо месяца «' + MONTHS[m-1] + '» откроется ' +
    fmtDate.format(lockTarget.utc) + ' в 00:00 по Москве.';
  $('timer').hidden = false;
  $('lock-note').hidden = false;
  $('lock-ready').hidden = true;
  updateLock();
  showOverlay(lockModal);
}
function updateLock(){
  if (!lockTarget) return;
  const left = lockTarget.utc - nowUtc();
  if (left <= 0){
    $('timer').hidden = true;
    $('lock-note').hidden = true;
    $('lock-ready').hidden = false;
    $('lock-when').textContent = 'Дождались! Письмо месяца «' + MONTHS[lockTarget.month-1] + '» уже можно открыть.';
    return;
  }
  const s = Math.floor(left / 1000);
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), mi = Math.floor(s % 3600 / 60), se = s % 60;
  $('t-d').textContent = d; $('l-d').textContent = plural(d, ['день','дня','дней']);
  $('t-h').textContent = h; $('l-h').textContent = plural(h, ['час','часа','часов']);
  $('t-m').textContent = mi; $('l-m').textContent = plural(mi, ['минута','минуты','минут']);
  $('t-s').textContent = se; $('l-s').textContent = plural(se, ['секунда','секунды','секунд']);
}
$('lock-ready').addEventListener('click', () => {
  const m = lockTarget.month;
  hideOverlay(lockModal);
  lockTarget = null;
  openLetter(m);
});

/* ---------- модалка письма ---------- */
function openLetter(m){
  const data = letters[m-1];
  readSet.add(m);
  if (!adminMode) localStorage.setItem(LS_READ, JSON.stringify([...readSet]));
  updateGrid();

  big.classList.remove('crack','open','extract');
  stage.classList.remove('reading');
  $('big-num').textContent = m;
  $('paper-month').textContent = MONTHS[m-1];
  $('paper-title').textContent = data.title;
  const body = $('paper-body');
  body.innerHTML = '';
  const words = [];
  for (const para of data.paragraphs){
    const p = document.createElement('p');
    for (const word of para.split(/\s+/)){
      if (!word) continue;
      const span = document.createElement('span');
      span.className = 'w';
      span.textContent = word;
      p.appendChild(span);
      p.appendChild(document.createTextNode(' '));
      words.push(span);
    }
    body.appendChild(p);
  }
  $('skip-hint').classList.remove('gone');
  paper.scrollTop = 0;
  showOverlay(letterModal);

  const k = REDUCED ? .12 : 1;
  const seq = [
    [500, () => { big.classList.add('crack'); playOpenSound(); }],
    [820, () => big.classList.add('open')],
    [1550, () => big.classList.add('extract')],
    [2350, () => stage.classList.add('reading')],
    [2850, () => revealWords(words)],
  ];
  seqTimers = seq.map(([t, fn]) => setTimeout(fn, t * k));
}
function revealWords(words){
  let i = 0;
  const step = () => {
    if (i >= words.length){ $('skip-hint').classList.add('gone'); return; }
    words[i++].classList.add('on');
    wordTimer = setTimeout(step, REDUCED ? 15 : 85);
  };
  step();
}
function skipWords(){
  clearTimeout(wordTimer); wordTimer = null;
  paper.querySelectorAll('.w:not(.on)').forEach(w => w.classList.add('on'));
  $('skip-hint').classList.add('gone');
}
paper.addEventListener('click', skipWords);

/* ---------- оверлеи ---------- */
function showOverlay(el){
  el.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
  el.querySelector('.overlay-close').focus();
}
function hideOverlay(el){
  el.classList.remove('show');
  document.body.classList.remove('modal-open');
  setTimeout(() => { el.hidden = true; }, REDUCED ? 0 : 280);
  if (lastFocus){ lastFocus.focus(); lastFocus = null; }
}
function closeAll(){
  seqTimers.forEach(clearTimeout); seqTimers = [];
  clearTimeout(wordTimer); wordTimer = null;
  lockTarget = null;
  if (!lockModal.hidden) hideOverlay(lockModal);
  if (!letterModal.hidden) hideOverlay(letterModal);
}
[lockModal, letterModal].forEach(ov => {
  ov.addEventListener('click', (e) => { if (e.target === ov) closeAll(); });
  ov.querySelector('[data-close]').addEventListener('click', closeAll);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });

/* ---------- тик ---------- */
function tick(){
  const now = nowUtc();
  $('msk-clock').textContent = 'Сейчас в Москве: ' + fmtDate.format(now) + ', ' + fmtTime.format(now) +
    (simUtc !== null ? ' (симуляция)' : '');
  if (letters) updateGrid();
  updateLock();
}
setInterval(tick, 1000);
setInterval(syncTime, 10 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden){ syncTime(); tick(); } });

/* ---------- режим проверки ---------- */
function renderAdminBar(){
  $('admin-bar').hidden = !adminMode;
  document.body.classList.toggle('admin-on', adminMode);
}
$('admin-all').addEventListener('change', (e) => { adminAllOpen = e.target.checked; updateGrid(); });
$('admin-month').addEventListener('change', (e) => {
  const v = e.target.value;
  if (!v){ simUtc = null; }
  else {
    const [y, m] = v.split('-').map(Number);
    simUtc = Date.UTC(y, m - 1, 15, 10, 0, 0) - MSK_OFFSET;
    adminAllOpen = false;
    $('admin-all').checked = false;
  }
  tick();
});
$('admin-real').addEventListener('click', () => { simUtc = null; $('admin-month').value = ''; tick(); });
$('admin-exit').addEventListener('click', () => {
  sessionStorage.removeItem('tl.admin');
  adminMode = false; simUtc = null;
  localStorage.removeItem(LS_LETTERS);
  letters = null;
  closeAll();
  renderAdminBar();
  app.hidden = true;
  gate.hidden = false;
  $('pw').focus();
});

/* ---------- старт ---------- */
renderSoundBtn();
const artImg = $('gate-art');
if (artImg.dataset.art){
  Promise.all(['art-1.b64', 'art-2.b64'].map(u => fetch(u).then(r => r.text()))).then(ts => {
    artImg.src = 'data:image/webp;base64,' + ts.join('').replace(/\s/g, '');
    artImg.classList.add('ready');
  }).catch(() => artImg.classList.add('ready'));
}
syncTime().then(() => {
  try{
    const cached = JSON.parse(localStorage.getItem(LS_LETTERS) || 'null');
    if (validLetters(cached)) enterSite(cached);
  }catch(e){}
  if (!letters) $('pw').focus();
  tick();
});
