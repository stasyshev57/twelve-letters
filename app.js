'use strict';
let SEALED = null, SEALED_ADMIN = null;
const sealedReady = Promise.all([
  fetch('sealed.json').then(r => r.json()),
  fetch('sealed-admin.json').then(r => r.json()),
]).then(([a, b]) => { SEALED = a; SEALED_ADMIN = b; }).catch(() => {});
const FONT_SPECS = [[["fonts-marck-1.b64", "fonts-marck-2.b64"], "Marck Script", "normal", "400"], [["fonts-manrope-400-1.b64", "fonts-manrope-400-2.b64"], "Manrope", "normal", "400"], [["fonts-manrope-600-1.b64", "fonts-manrope-600-2.b64"], "Manrope", "normal", "600"], [["fonts-cormorant-n.b64"], "Cormorant Garamond", "normal", "600"], [["fonts-cormorant-i.b64"], "Cormorant Garamond", "italic", "600"]];
Promise.all(FONT_SPECS.map(([urls, fam, style, weight]) =>
  Promise.all(urls.map(u => fetch(u).then(r => r.text())))
    .then(ts => {
      const bytes = Uint8Array.from(atob(ts.join('').replace(/\s/g, '')), c => c.charCodeAt(0));
      const ff = new FontFace(fam, bytes.buffer, {style, weight});
      document.fonts.add(ff);
      return ff.load();
    })
)).catch(() => {});
const START_YEAR = 2027;
const MSK_OFFSET = 3 * 3600 * 1000; /* Москва круглый год UTC+3, без перехода на летнее время */
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const LS_LETTERS = 'tl.letters.v1';
const LS_READ = 'tl.read.v1';
const LS_MUTE = 'tl.mute.v1';

const $ = (id) => document.getElementById(id);
const gate = $('gate'), app = $('app'), grid = $('grid');
const lockModal = $('lock-modal'), letterModal = $('letter-modal');
const stage = $('stage'), big = $('big'), paper = $('paper');

let letters = null;
let serverSkew = 0;
let readSet = new Set(JSON.parse(localStorage.getItem(LS_READ) || '[]'));
let muted = localStorage.getItem(LS_MUTE) === '1';
let lockTarget = null;      /* {month, utc} пока открыт таймер */
let wordTimer = null;
let seqTimers = [];
let lastFocus = null;
let audioCtx = null;
let adminMode = sessionStorage.getItem('tl.admin') === '1';
let adminAllOpen = true;
let simUtc = null;

/* ---------- время ---------- */
async function syncTime(){
  try{
    const t0 = Date.now();
    const res = await fetch(location.href, {method:'HEAD', cache:'no-store'});
    const header = res.headers.get('Date');
    if (header){
      const server = new Date(header).getTime();
      if (!Number.isNaN(server)) serverSkew = server - (t0 + Date.now()) / 2;
    }
  }catch(e){ /* офлайн или file:// — доверяем часам устройства */ }
}
const nowUtc = () => (simUtc !== null ? simUtc : Date.now() + serverSkew);
function mskYear(){ return new Date(nowUtc() + MSK_OFFSET).getUTCFullYear(); }
function unlockUtc(month){
  const year = Math.max(mskYear(), START_YEAR);
  return Date.UTC(year, month - 1, 1) - MSK_OFFSET;
}
const isOpen = (month) => (adminMode && adminAllOpen) || nowUtc() >= unlockUtc(month);
const isCurrent = (month) => {
  const d = new Date(nowUtc() + MSK_OFFSET);
  return d.getUTCFullYear() >= START_YEAR && d.getUTCMonth() + 1 === month;
};
const fmtDate = new Intl.DateTimeFormat('ru-RU', {timeZone:'Europe/Moscow', day:'numeric', month:'long', year:'numeric'});
const fmtTime = new Intl.DateTimeFormat('ru-RU', {timeZone:'Europe/Moscow', hour:'2-digit', minute:'2-digit'});
function plural(n, forms){
  const a = Math.abs(n) % 10, b = Math.abs(n) % 100;
  if (a === 1 && b !== 11) return forms[0];
  if (a >= 2 && a <= 4 && (b < 10 || b >= 20)) return forms[1];
  return forms[2];
}

/* ---------- шифрование ---------- */
const b64 = (s) => Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0));
async function decryptLetters(password, sealed){
  const enc = new TextEncoder();
  const normalized = password.normalize('NFC').trim().toLowerCase();
  const material = await crypto.subtle.importKey('raw', enc.encode(normalized), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    {name:'PBKDF2', salt:b64(sealed.salt), iterations:sealed.iterations, hash:'SHA-256'},
    material, {name:'AES-GCM', length:256}, false, ['decrypt']
  );
  const plain = await crypto.subtle.decrypt({name:'AES-GCM', iv:b64(sealed.iv)}, key, b64(sealed.ct_parts.join('')));
  return JSON.parse(new TextDecoder().decode(plain));
}
function validLetters(x){
  return Array.isArray(x) && x.length === 12 && x.every(l => l && l.month && l.title && Array.isArray(l.paragraphs));
}
