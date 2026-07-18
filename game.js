/* ============================================================
   PLIEGO — una aventura de papel
   Mini-RPG estilo "paper cutout": exploración en diorama +
   combates por turnos con comandos de acción con timing.
   Canvas 2D + WebAudio, sin dependencias ni imágenes.
   ============================================================ */
'use strict';

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const W = 960, H = 540;
ctx.setTransform(2, 0, 0, 2, 0, 0);

const FONT = '"Chalkboard SE","Comic Sans MS","Trebuchet MS",cursive';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
function srand(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
const easeOutQuad  = t => 1 - (1 - t) * (1 - t);
const easeInQuad   = t => t * t;
const easeOutBack  = t => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const easeInOut    = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

function rr(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- textura de papel (pre-render) ----------
const texCv = document.createElement('canvas');
texCv.width = texCv.height = 256;
{
  const tc = texCv.getContext('2d');
  tc.fillStyle = '#808080';
  tc.fillRect(0, 0, 256, 256);
  const img = tc.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 118 + Math.random() * 20;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
  }
  tc.putImageData(img, 0, 0);
  // fibras
  tc.strokeStyle = 'rgba(90,90,90,0.5)';
  tc.lineWidth = 1;
  for (let i = 0; i < 60; i++) {
    tc.beginPath();
    const x = Math.random() * 256, y = Math.random() * 256;
    tc.moveTo(x, y);
    tc.lineTo(x + rnd(-14, 14), y + rnd(-5, 5));
    tc.stroke();
  }
}
let paperPattern = null;
function drawPaperOverlay() {
  if (!paperPattern) paperPattern = ctx.createPattern(texCv, 'repeat');
  ctx.globalAlpha = 0.13;
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = paperPattern;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  // luz de mesa
  const g = ctx.createRadialGradient(W * 0.5, H * 0.3, 100, W * 0.5, H * 0.55, H);
  g.addColorStop(0, 'rgba(255,250,230,0.10)');
  g.addColorStop(1, 'rgba(60,30,20,0.16)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

// ---------- audio ----------
let AC = null, master = null, musicGain = null, noiseBuf = null;
let musicOn = true, musStep = 0, musNext = 0, track = 'world';
function initAudio() {
  if (AC) return;
  AC = new (window.AudioContext || window.webkitAudioContext)();
  master = AC.createGain(); master.gain.value = 0.5; master.connect(AC.destination);
  musicGain = AC.createGain(); musicGain.gain.value = 0.15; musicGain.connect(master);
  noiseBuf = AC.createBuffer(1, AC.sampleRate * 0.5, AC.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  musNext = AC.currentTime + 0.1;
}
const nf = n => 440 * Math.pow(2, (n - 69) / 12);
function tone(freq, dur, type, vol, slide, dest) {
  if (!AC) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), AC.currentTime + dur);
  g.gain.value = vol;
  g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
  o.connect(g); g.connect(dest || master);
  o.start(); o.stop(AC.currentTime + dur + 0.02);
}
function noise(dur, vol, freq, q) {
  if (!AC) return;
  const s = AC.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 2000; f.Q.value = q || 0.7;
  const g = AC.createGain(); g.gain.value = vol;
  g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(); s.stop(AC.currentTime + dur + 0.02);
}
const sfx = {
  rustle()  { noise(0.14, 0.10, 1400, 0.5); },
  flip()    { noise(0.22, 0.12, 900, 0.5); tone(500, 0.15, 'triangle', 0.05, 900); },
  step()    { noise(0.05, 0.04, 2400); },
  jump()    { tone(320, 0.16, 'square', 0.08, 640); },
  coin()    { tone(nf(88), 0.08, 'square', 0.08); setTimeout(() => tone(nf(95), 0.16, 'square', 0.08), 60); },
  talk()    { tone(rnd(500, 700), 0.05, 'square', 0.05); },
  menuMove(){ tone(700, 0.05, 'square', 0.06); },
  confirm() { tone(600, 0.08, 'square', 0.08); setTimeout(() => tone(900, 0.1, 'square', 0.08), 60); },
  cancel()  { tone(400, 0.1, 'square', 0.06, 250); },
  hit()     { noise(0.1, 0.14, 700); tone(200, 0.12, 'square', 0.1, 90); },
  timed()   { tone(nf(91), 0.09, 'square', 0.1); setTimeout(() => tone(nf(98), 0.14, 'square', 0.1), 60); },
  guard()   { tone(1100, 0.07, 'square', 0.1); noise(0.06, 0.06, 3200); },
  hurt()    { tone(260, 0.28, 'sawtooth', 0.13, 70); noise(0.14, 0.09, 500); },
  heal()    { [79, 83, 88].forEach((n, i) => setTimeout(() => tone(nf(n), 0.18, 'sine', 0.1), i * 90)); },
  crumple() { noise(0.35, 0.16, 1100, 0.4); noise(0.3, 0.1, 500, 0.4); },
  plane()   { noise(0.5, 0.08, 1800, 2); },
  staple()  { tone(1600, 0.05, 'square', 0.1); noise(0.05, 0.1, 4000); },
  chomp()   { tone(180, 0.12, 'square', 0.12, 60); noise(0.08, 0.08, 900); },
  fanfare() { [76, 79, 83, 88].forEach((n, i) => setTimeout(() => tone(nf(n), i === 3 ? 0.6 : 0.15, 'square', 0.1), i * 140)); },
  lose()    { [64, 60, 57, 52].forEach((n, i) => setTimeout(() => tone(nf(n), 0.3, 'triangle', 0.12), i * 220)); },
};
const TRACKS = {
  world: {
    step: 0.21,
    mel:  [76,0,79,0, 84,0,79,0, 81,79,77,76, 74,0,72,0, 76,0,79,0, 83,0,79,0, 81,83,84,81, 79,0,76,0],
    bass: [48,52,53,55, 48,52,50,43],
    wave: 'triangle',
  },
  battle: {
    step: 0.145,
    mel:  [69,0,72,76, 75,76,72,69, 67,0,71,74, 76,74,71,67, 69,72,76,79, 78,79,76,72, 81,79,77,76, 74,72,71,67],
    bass: [45,45,43,43, 41,41,43,43],
    wave: 'square',
  },
};
function updateMusic() {
  if (!AC || !musicOn || !TRACKS[track]) return;
  const tr = TRACKS[track];
  while (musNext < AC.currentTime + 0.12) {
    const s = musStep % 32;
    const m = tr.mel[s];
    if (m) tone(nf(m), tr.step + 0.05, tr.wave, tr.wave === 'square' ? 0.28 : 0.5, 0, musicGain);
    if (s % 4 === 0) tone(nf(tr.bass[(musStep >> 2) % 8]), tr.step * 2, 'sine', 0.7, 0, musicGain);
    if (s % 2 === 1 && track === 'battle') noise(0.03, 0.02, 6000);
    musStep++;
    musNext += tr.step;
  }
}
function setTrack(name) { if (track !== name) { track = name; musStep = 0; } }

// ---------- entrada ----------
const keys = {}, pressed = {};
addEventListener('keydown', e => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
  if (!e.repeat) { keys[e.code] = true; pressed[e.code] = true; }
  initAudio();
  if (AC && AC.state === 'suspended') AC.resume();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('pointerdown', () => { initAudio(); if (AC && AC.state === 'suspended') AC.resume(); });
const kLeft   = () => keys.ArrowLeft || keys.KeyA;
const kRight  = () => keys.ArrowRight || keys.KeyD;
const kUpP    = () => pressed.ArrowUp || pressed.KeyW;
const kDownP  = () => pressed.ArrowDown || pressed.KeyS;
const kLeftP  = () => pressed.ArrowLeft || pressed.KeyA;
const kRightP = () => pressed.ArrowRight || pressed.KeyD;
const kZP     = () => pressed.KeyZ || pressed.Space || pressed.Enter;
const kXP     = () => pressed.KeyX || pressed.KeyK;

// ============================================================
//  ESTADO GLOBAL
// ============================================================
let state = 'title'; // title | world | battle | victory | gameover
let t = 0, shake = 0, freeze = 0;
let camX = 0;
let parts = [];   // partículas {space:'w'|'s', ...}
let popups = [];  // números/texto {space, x,y,val,col,t,scale}

const GY = 430;            // suelo del mundo
const WORLD_W = 4300;

const hero = {
  x: 120, y: GY, vy: 0, onGround: true, face: 1, dispFace: 1, flipT: 1,
  walkT: 0, hp: 12, maxHp: 12, confeti: 4, caramelos: 2, defending: false,
};

let worldEnemies = [], confetis = [], dialog = null, transition = null;
let victoryT = 0, overT = 0, titleT = 0;

const ENC = [
  { id: 0, x: 760,  group: ['clip'] },
  { id: 1, x: 1450, group: ['chincheta'] },
  { id: 2, x: 2100, group: ['clip', 'clip'] },
  { id: 3, x: 2750, group: ['borron'] },
  { id: 4, x: 3350, group: ['borron', 'chincheta'] },
  { id: 5, x: 3990, group: ['grapadora'], boss: true },
];
const CONFETI_POS = [300, 480, 640, 950, 1100, 1250, 1600, 1780, 1950, 2300, 2450, 2600, 2900, 3050, 3200, 3500, 3650, 3800];

function resetGame() {
  Object.assign(hero, { x: 120, y: GY, vy: 0, onGround: true, face: 1, dispFace: 1, flipT: 1,
    walkT: 0, hp: 12, maxHp: 12, confeti: 4, caramelos: 2, defending: false });
  worldEnemies = ENC.map(e => ({ ...e, defeated: false, wx: e.x, dir: -1, ph: srand(e.id) * 6 }));
  confetis = CONFETI_POS.map((x, i) => ({ x, y: GY - 60 - (i % 3) * 42, got: false, ph: srand(i) * 6 }));
  parts = []; popups = []; dialog = null; battle = null;
  camX = 0; shake = 0; victoryT = 0; overT = 0;
  bossIntroDone = false;
}
let bossIntroDone = false;

// ---------- transición de pasar página ----------
function startTransition(cb) {
  if (transition) return;
  transition = { t: 0, cb, fired: false };
  sfx.flip();
}
function updateTransition(dt) {
  if (!transition) return;
  transition.t += dt * 1.9;
  if (transition.t >= 1 && !transition.fired) { transition.fired = true; transition.cb(); }
  if (transition.t >= 2) transition = null;
}
function drawTransition() {
  if (!transition) return;
  const tt = transition.t;
  const p = tt < 1 ? easeInOut(tt) : 1 - easeInOut(tt - 1);
  // hoja que barre la pantalla en diagonal
  const reach = p * (W + H + 300);
  ctx.save();
  ctx.translate(W + 150 - reach, -150);
  ctx.rotate(0.06);
  ctx.fillStyle = 'rgba(60,40,30,0.25)';
  ctx.fillRect(-18, -200, W + H + 400, H + 700);
  const g = ctx.createLinearGradient(0, 0, 240, 0);
  g.addColorStop(0, '#e8ddc8');
  g.addColorStop(0.04, '#fdf6e6');
  g.addColorStop(1, '#f6ecd8');
  ctx.fillStyle = g;
  ctx.fillRect(0, -200, W + H + 400, H + 700);
  // rayas de cuaderno en la hoja
  ctx.strokeStyle = 'rgba(120,160,220,0.35)';
  ctx.lineWidth = 1.5;
  for (let y = -140; y < H + 400; y += 34) {
    ctx.beginPath(); ctx.moveTo(30, y); ctx.lineTo(W + H + 380, y); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(230,120,120,0.5)';
  ctx.beginPath(); ctx.moveTo(90, -200); ctx.lineTo(90, H + 500); ctx.stroke();
  ctx.restore();
}

// ============================================================
//  DIBUJO DE PERSONAJES (compartido mundo/batalla)
// ============================================================
// Todos con pies en (x, y). s = escala.
function outlined(fill, drawPath, lw) {
  drawPath();
  ctx.strokeStyle = '#fdf6e6';
  ctx.lineWidth = lw || 7;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.fill();
}
function charShadow(x, y, w) {
  ctx.fillStyle = 'rgba(80,50,30,0.22)';
  ctx.beginPath(); ctx.ellipse(x + 7, y + 5, w, w * 0.22, 0, 0, 7); ctx.fill();
}

function drawPliego(x, y, o) {
  o = o || {};
  const s = o.s || 1;
  const face = o.face !== undefined ? o.face : 1;
  const walk = o.walk || 0;
  const bounce = o.noBounce ? 0 : Math.abs(Math.sin(walk * 7)) * 5;
  const rock = Math.sin(walk * 7) * 0.07 + (o.rot || 0);
  charShadow(x, y, 30 * s);
  ctx.save();
  ctx.translate(x, y - bounce * s);
  ctx.scale(s * (o.sx !== undefined ? o.sx : 1), s * (o.sy !== undefined ? o.sy : 1));
  ctx.rotate(rock);
  ctx.scale(face, 1);

  // piernas
  if (!o.plane) {
    const lp = Math.sin(walk * 7) * 6;
    ctx.strokeStyle = '#4a3040'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-9, -14); ctx.lineTo(-9 - lp * 0.4, -2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9, -14); ctx.lineTo(9 + lp * 0.4, -2); ctx.stroke();
    ctx.fillStyle = '#4a3040';
    ctx.beginPath(); ctx.ellipse(-10 - lp * 0.4, -1, 8, 4.5, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(10 + lp * 0.4, -1, 8, 4.5, 0, 0, 7); ctx.fill();
  }

  // cuerpo — papel recortado con borde blanco
  const by = -40; // centro del cuerpo
  outlined('#ff6b57', () => {
    ctx.beginPath();
    ctx.moveTo(-26, by + 20);
    ctx.quadraticCurveTo(-30, by - 8, -18, by - 22);
    ctx.quadraticCurveTo(0, by - 32, 18, by - 22);
    ctx.quadraticCurveTo(30, by - 8, 26, by + 20);
    ctx.quadraticCurveTo(0, by + 30, -26, by + 20);
    ctx.closePath();
  });
  // pliegue del papel
  ctx.strokeStyle = 'rgba(180,40,30,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-20, by + 12); ctx.lineTo(20, by - 2); ctx.stroke();
  // barriga
  ctx.fillStyle = '#ffe8d0';
  ctx.beginPath(); ctx.ellipse(2, by + 12, 15, 11, 0, 0, 7); ctx.fill();

  // brazos
  const armSwing = o.armsUp ? -0.9 : Math.sin(walk * 7 + 3) * 0.4;
  ctx.strokeStyle = '#e04a38'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-24, by + 4); ctx.lineTo(-32, by + 12 + armSwing * 12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(24, by + 4); ctx.lineTo(32, by + 12 - armSwing * 12); ctx.stroke();

  // gorro de papel de periódico
  outlined('#fdf6e6', () => {
    ctx.beginPath();
    ctx.moveTo(-22, by - 22);
    ctx.lineTo(0, by - 44);
    ctx.lineTo(22, by - 22);
    ctx.closePath();
  }, 5);
  ctx.fillStyle = '#fdf6e6';
  rr(-24, by - 26, 48, 8, 3); ctx.fill();
  ctx.strokeStyle = 'rgba(100,100,120,0.5)'; ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(-10 + i * 2, by - 38 + i * 5); ctx.lineTo(8 + i * 2, by - 33 + i * 5); ctx.stroke();
  }

  // cara
  const mood = o.mood || 'happy';
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(4, by - 8, 5, o.blink ? 1 : 6.5, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(17, by - 8, 5, o.blink ? 1 : 6.5, 0, 0, 7); ctx.fill();
  if (!o.blink) {
    ctx.fillStyle = '#2a1a20';
    ctx.beginPath(); ctx.arc(5.5, by - 7, 2.6, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(18.5, by - 7, 2.6, 0, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath(); ctx.ellipse(-8, by + 2, 4, 2.5, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#5c1f18'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  if (mood === 'happy') { ctx.beginPath(); ctx.arc(11, by + 2, 5, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke(); }
  else if (mood === 'ouch') { ctx.beginPath(); ctx.arc(11, by + 8, 4, 1.2 * Math.PI, 1.8 * Math.PI); ctx.stroke(); }
  else if (mood === 'brave') { ctx.beginPath(); ctx.moveTo(6, by + 4); ctx.lineTo(17, by + 4); ctx.stroke(); }
  ctx.restore();
}

function drawPlane(x, y, rot, s) {
  // avión de papel
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  ctx.scale(s || 1, s || 1);
  outlined('#fdf6e6', () => {
    ctx.beginPath();
    ctx.moveTo(34, 0); ctx.lineTo(-26, -16); ctx.lineTo(-14, 0); ctx.lineTo(-26, 16);
    ctx.closePath();
  }, 5);
  ctx.strokeStyle = 'rgba(120,120,140,0.6)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(34, 0); ctx.lineTo(-14, 0); ctx.stroke();
  ctx.fillStyle = '#e8dcc8';
  ctx.beginPath(); ctx.moveTo(34, 0); ctx.lineTo(-26, 16); ctx.lineTo(-14, 0); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawClip(x, y, o) {
  o = o || {};
  const s = o.s || 1;
  charShadow(x, y, 24 * s);
  ctx.save();
  ctx.translate(x, y - 24 * s + Math.sin((o.ph || 0) + t * 3) * 3 * s);
  ctx.scale(s * (o.face || 1), s);
  ctx.rotate(Math.sin(t * 2 + (o.ph || 0)) * 0.08 + (o.rot || 0));
  ctx.lineCap = 'round';
  // alambre del clip (tres pasadas para grosor + borde)
  const loops = [[0, 0, 16, 22], [0, 2, 10, 15], [0, 4, 5, 8]];
  ctx.strokeStyle = '#fdf6e6'; ctx.lineWidth = 11;
  for (const [cx2, cy2, rx, ry] of loops) { ctx.beginPath(); ctx.ellipse(cx2, cy2, rx, ry, 0, -2.6, 1.8); ctx.stroke(); }
  ctx.strokeStyle = '#9aa3b8'; ctx.lineWidth = 6;
  for (const [cx2, cy2, rx, ry] of loops) { ctx.beginPath(); ctx.ellipse(cx2, cy2, rx, ry, 0, -2.6, 1.8); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 2;
  for (const [cx2, cy2, rx, ry] of loops) { ctx.beginPath(); ctx.ellipse(cx2, cy2 - 1, rx, ry, 0, -2.4, 0.6); ctx.stroke(); }
  // cara
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(-5, -8, 4, 5, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(6, -8, 4, 5, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#22283a';
  ctx.beginPath(); ctx.arc(-4, -7, 2, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(7, -7, 2, 0, 7); ctx.fill();
  ctx.strokeStyle = '#22283a'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-9, -14); ctx.lineTo(-2, -12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(10, -14); ctx.lineTo(3, -12); ctx.stroke();
  ctx.restore();
}

function drawChincheta(x, y, o) {
  o = o || {};
  const s = o.s || 1;
  charShadow(x, y, 20 * s);
  ctx.save();
  ctx.translate(x, y + (o.dy || 0));
  ctx.scale(s * (o.face || 1), s);
  ctx.rotate((o.rot || 0) + Math.sin(t * 2.4 + (o.ph || 0)) * 0.06);
  // punta
  outlined('#c8ccd8', () => {
    ctx.beginPath(); ctx.moveTo(-4, -18); ctx.lineTo(0, 0); ctx.lineTo(4, -18); ctx.closePath();
  }, 5);
  // cuerpo
  outlined('#ff4d5e', () => {
    ctx.beginPath();
    ctx.moveTo(-13, -18);
    ctx.lineTo(13, -18);
    ctx.lineTo(8, -30);
    ctx.lineTo(16, -34);
    ctx.quadraticCurveTo(0, -46, -16, -34);
    ctx.lineTo(-8, -30);
    ctx.closePath();
  }, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.ellipse(-6, -38, 6, 3, -0.4, 0, 7); ctx.fill();
  // cara en la cabeza
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(-5, -26, 3.4, 4.2, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(5, -26, 3.4, 4.2, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#3a1218';
  ctx.beginPath(); ctx.arc(-4, -25, 1.8, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(6, -25, 1.8, 0, 7); ctx.fill();
  ctx.strokeStyle = '#3a1218'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-8, -31); ctx.lineTo(-2, -29); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(8, -31); ctx.lineTo(2, -29); ctx.stroke();
  ctx.restore();
}

function drawBorron(x, y, o) {
  o = o || {};
  const s = o.s || 1;
  charShadow(x, y, 26 * s);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s * (o.face || 1), s);
  const wob = Math.sin(t * 3 + (o.ph || 0));
  outlined('#20202c', () => {
    ctx.beginPath();
    ctx.moveTo(-24, 0);
    ctx.quadraticCurveTo(-30, -18 + wob * 2, -16, -30);
    ctx.quadraticCurveTo(-6, -40 - wob * 3, 6, -34);
    ctx.quadraticCurveTo(14, -42, 20, -30);
    ctx.quadraticCurveTo(30, -16 - wob * 2, 24, 0);
    ctx.closePath();
  }, 6);
  // goterones
  ctx.fillStyle = '#20202c';
  ctx.beginPath(); ctx.ellipse(-14, -2 + wob, 4, 6 + wob, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(18, -3 - wob, 3, 5 - wob, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.ellipse(-8, -26, 7, 4, -0.5, 0, 7); ctx.fill();
  // ojos
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(-6, -20, 5, 6.5, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(8, -20, 5, 6.5, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#20202c';
  ctx.beginPath(); ctx.arc(-5, -18, 2.4, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(9, -18, 2.4, 0, 7); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(1, -9, 5, 0.2, Math.PI - 0.2); ctx.stroke();
  ctx.restore();
}

function drawGrapadora(x, y, o) {
  o = o || {};
  const s = o.s || 1;
  const open = o.open !== undefined ? o.open : (0.25 + Math.sin(t * 1.6) * 0.12);
  charShadow(x, y, 55 * s);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s * (o.face || 1), s);
  // base
  outlined('#c0392b', () => {
    ctx.beginPath();
    ctx.moveTo(-55, 0);
    ctx.quadraticCurveTo(-58, -14, -46, -16);
    ctx.lineTo(40, -16);
    ctx.quadraticCurveTo(58, -14, 55, 0);
    ctx.closePath();
  }, 7);
  // dientes de la base
  ctx.fillStyle = '#e8e8f0';
  rr(-40, -15, 70, 6, 2); ctx.fill();
  // brazo superior (mandíbula) — gira sobre bisagra trasera
  ctx.save();
  ctx.translate(-46, -18);
  ctx.rotate(-open);
  outlined('#d64535', () => {
    ctx.beginPath();
    ctx.moveTo(-6, 2);
    ctx.quadraticCurveTo(-10, -16, 8, -18);
    ctx.lineTo(88, -12);
    ctx.quadraticCurveTo(102, -10, 100, 0);
    ctx.lineTo(92, 4);
    ctx.lineTo(0, 8);
    ctx.closePath();
  }, 7);
  // cabezal metálico
  ctx.fillStyle = '#aab2c4';
  rr(78, -10, 22, 12, 3); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  rr(80, -8, 18, 3, 1.5); ctx.fill();
  // ojo enfadado sobre el brazo
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(52, -22, 8, 9, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(72, -22, 8, 9, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#3a0f0a';
  ctx.beginPath(); ctx.arc(54, -20, 3.5, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(74, -20, 3.5, 0, 7); ctx.fill();
  ctx.strokeStyle = '#3a0f0a'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(42, -32); ctx.lineTo(58, -28); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(84, -32); ctx.lineTo(68, -28); ctx.stroke();
  ctx.restore();
  // bisagra
  ctx.fillStyle = '#7c2318';
  ctx.beginPath(); ctx.arc(-46, -18, 7, 0, 7); ctx.fill();
  ctx.fillStyle = '#e8b820';
  ctx.beginPath(); ctx.arc(-46, -18, 3, 0, 7); ctx.fill();
  ctx.restore();
}

function drawSobre(x, y) {
  // NPC: sobre de carta con patitas
  charShadow(x, y, 26);
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 2.2) * 2);
  ctx.strokeStyle = '#4a3040'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-10, -8); ctx.lineTo(-11, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(10, -8); ctx.lineTo(11, 0); ctx.stroke();
  outlined('#fdf6e6', () => { rr(-26, -46, 52, 38, 4); }, 6);
  ctx.strokeStyle = '#d0b8a0'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-26, -46); ctx.lineTo(0, -26); ctx.lineTo(26, -46); ctx.stroke();
  ctx.fillStyle = '#ff6b8a';
  ctx.beginPath(); ctx.arc(14, -18, 5, 0, 7); ctx.fill();
  ctx.fillStyle = '#2a1a20';
  ctx.beginPath(); ctx.arc(-10, -20, 2.4, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(0, -20, 2.4, 0, 7); ctx.fill();
  ctx.strokeStyle = '#2a1a20'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(-5, -15, 4, 0.3, Math.PI - 0.3); ctx.stroke();
  ctx.restore();
}

// ============================================================
//  MUNDO (diorama)
// ============================================================
function scallop(x0, y, x1, r, dir) {
  // borde festoneado horizontal de x0 a x1
  for (let x = x0; x < x1; x += r * 2) ctx.arc(x + r, y, r, Math.PI, 0, dir === -1);
}
function drawWorldBg() {
  // fondo: papel crema
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#fdf3dd');
  g.addColorStop(1, '#f3e2c2');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // sol de cartulina con rayos
  const sx = 800, sy = 90;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(t * 0.1);
  ctx.fillStyle = '#ffd24d';
  for (let i = 0; i < 10; i++) {
    ctx.rotate(Math.PI / 5);
    ctx.beginPath(); ctx.moveTo(0, -38); ctx.lineTo(8, -58); ctx.lineTo(-8, -58); ctx.closePath(); ctx.fill();
  }
  outlined('#ffcf3d', () => { ctx.beginPath(); ctx.arc(0, 0, 38, 0, 7); }, 6);
  ctx.strokeStyle = 'rgba(200,120,20,0.4)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, 26, 0.5, 5.2); ctx.stroke();
  ctx.beginPath(); ctx.arc(2, 2, 18, 1.2, 5.8); ctx.stroke();
  ctx.restore();

  // nubes colgando de hilos
  for (let i = 0; i < 6; i++) {
    const wx = 200 + i * 720;
    const x = wx - camX * 0.35;
    if (x < -150 || x > W + 150) continue;
    const sway = Math.sin(t * 0.8 + i * 2) * 8;
    const y = 70 + srand(i + 20) * 60;
    ctx.strokeStyle = 'rgba(90,70,50,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x - sway * 0.3, -5); ctx.lineTo(x + sway, y - 18); ctx.stroke();
    ctx.save();
    ctx.translate(x + sway, y);
    ctx.rotate(sway * 0.006);
    ctx.fillStyle = 'rgba(80,50,30,0.15)';
    ctx.beginPath(); ctx.ellipse(6, 8, 46, 16, 0, 0, 7); ctx.fill();
    outlined('#ffffff', () => {
      ctx.beginPath();
      ctx.arc(-26, 0, 16, 0, 7);
      ctx.arc(0, -8, 21, 0, 7);
      ctx.arc(26, 2, 15, 0, 7);
    }, 6);
    ctx.restore();
  }

  // colinas festoneadas (3 capas parallax)
  hillLayer(0.45, 300, '#cfe8b8', 60);
  hillLayer(0.65, 345, '#a8d98a', 80);
  hillLayer(0.85, 392, '#7cc95e', 100);
}
function hillLayer(par, baseY, col, seed) {
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(-20, H);
  ctx.lineTo(-20, baseY);
  const off = camX * par;
  for (let sx2 = -20; sx2 <= W + 40; sx2 += 30) {
    const wx = off + sx2;
    const y = baseY + Math.sin(wx * 0.004 + seed) * 26 + Math.sin(wx * 0.011 + seed * 2) * 10;
    ctx.lineTo(sx2, y);
  }
  ctx.lineTo(W + 20, H);
  ctx.closePath();
  ctx.fill();
  // borde blanco del recorte
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let sx2 = -20; sx2 <= W + 40; sx2 += 30) {
    const wx = off + sx2;
    const y = baseY + Math.sin(wx * 0.004 + seed) * 26 + Math.sin(wx * 0.011 + seed * 2) * 10;
    sx2 === -20 ? ctx.moveTo(sx2, y) : ctx.lineTo(sx2, y);
  }
  ctx.stroke();
}
function drawTree(wx, s) {
  const x = wx - camX;
  if (x < -120 || x > W + 120) return;
  ctx.save();
  ctx.translate(x, GY + 4);
  ctx.scale(s, s);
  ctx.rotate(Math.sin(t * 1.1 + wx) * 0.015);
  // soporte pop-up
  ctx.fillStyle = '#c9a06a';
  ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(26, 0); ctx.lineTo(14, -12); ctx.lineTo(-14, -12); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#a37c48'; ctx.lineWidth = 2;
  ctx.strokeRect(-15, -11, 30, 10);
  // tronco
  outlined('#a3703f', () => { rr(-8, -66, 16, 58, 5); }, 5);
  // copa festoneada
  outlined('#5cb548', () => {
    ctx.beginPath();
    ctx.arc(-22, -80, 20, 0, 7);
    ctx.arc(0, -98, 26, 0, 7);
    ctx.arc(24, -80, 20, 0, 7);
    ctx.arc(0, -70, 22, 0, 7);
  }, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath(); ctx.arc(-8, -95, 8, 0, 7); ctx.fill();
  ctx.restore();
}
function drawFlower(wx) {
  const x = wx - camX;
  if (x < -30 || x > W + 30) return;
  ctx.save();
  ctx.translate(x, GY + 2);
  ctx.strokeStyle = '#4e9e3a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(2, -12, 0, -22); ctx.stroke();
  ctx.translate(0, -26);
  ctx.rotate(t * (0.5 + srand(wx) * 0.7));
  const col = ['#ff8fb5', '#ffd24d', '#b48cf7', '#7dd3ff'][Math.floor(srand(wx * 3) * 4)];
  ctx.fillStyle = col;
  for (let i = 0; i < 5; i++) {
    ctx.rotate(Math.PI * 2 / 5);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(8, -4); ctx.lineTo(8, 4); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(0, 0, 3, 0, 7); ctx.fill();
  ctx.restore();
}
function drawGround() {
  const y = GY;
  // cartón corrugado
  ctx.fillStyle = '#d8b17c';
  ctx.fillRect(-10, y, W + 20, H - y + 10);
  ctx.fillStyle = '#c9a06a';
  ctx.fillRect(-10, y + 16, W + 20, H - y);
  // borde superior blanco de recorte
  ctx.strokeStyle = '#fdf6e6';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-10, y - 1); ctx.lineTo(W + 10, y - 1); ctx.stroke();
  // canal corrugado (sección)
  ctx.strokeStyle = 'rgba(140,100,55,0.8)';
  ctx.lineWidth = 3;
  const off = -((camX % 26) + 26) % 26;
  for (let x = off; x < W + 26; x += 26) {
    ctx.beginPath();
    ctx.arc(x, y + 27, 9, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(140,100,55,0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-10, y + 40); ctx.lineTo(W + 10, y + 40); ctx.stroke();
  // sombra proyectada del diorama al fondo
  ctx.fillStyle = 'rgba(80,50,30,0.1)';
  ctx.fillRect(-10, y - 8, W + 20, 8);
}
function drawSpiralEnd() {
  // el final del cuaderno: espiral gigante
  const x = 4260 - camX;
  if (x < -100 || x > W + 100) return;
  for (let i = 0; i < 7; i++) {
    const y = 40 + i * 70;
    ctx.strokeStyle = '#8a95ad';
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.ellipse(x, y, 26, 20, -0.3, -1.2, 2.6); ctx.stroke();
    ctx.strokeStyle = '#c8d0e0';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(x, y - 2, 26, 20, -0.3, -1.1, 2.4); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(90,70,50,0.2)';
  ctx.fillRect(x + 30, 0, 100, H);
}
function drawSign(wx, lines) {
  const x = wx - camX;
  if (x < -80 || x > W + 80) return;
  ctx.save();
  ctx.translate(x, GY);
  ctx.rotate(srand(wx) * 0.08 - 0.04);
  outlined('#c9a06a', () => { rr(-5, -52, 10, 52, 3); }, 4);
  outlined('#e8cb98', () => { rr(-42, -86, 84, 40, 6); }, 5);
  ctx.fillStyle = '#6a4a28';
  ctx.font = `bold 12px ${FONT}`;
  ctx.textAlign = 'center';
  lines.forEach((l, i) => ctx.fillText(l, 0, -70 + i * 15));
  ctx.restore();
  ctx.textAlign = 'left';
}

function drawWorldEnemy(e) {
  if (e.defeated) return;
  const x = e.wx - camX;
  if (x < -100 || x > W + 100) return;
  const type = e.group[0];
  const o = { face: e.dir, ph: e.ph };
  if (type === 'clip') drawClip(x, GY, o);
  else if (type === 'chincheta') drawChincheta(x, GY, o);
  else if (type === 'borron') drawBorron(x, GY, o);
  else if (type === 'grapadora') drawGrapadora(x, GY, { face: -1, s: 1.1 });
  if (e.group.length > 1) {
    // indicador de grupo: mini doble
    const t2 = e.group[1];
    const o2 = { face: e.dir, ph: e.ph + 2, s: 0.7 };
    if (t2 === 'clip') drawClip(x + 34 * e.dir, GY, o2);
    else if (t2 === 'chincheta') drawChincheta(x + 34 * e.dir, GY, o2);
    else if (t2 === 'borron') drawBorron(x + 34 * e.dir, GY, o2);
  }
  if (e.boss && !e.defeated) {
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c0392b';
    ctx.fillText('LA GRAPADORA', x, GY - 78 + Math.sin(t * 3) * 3);
    ctx.textAlign = 'left';
  }
}

function drawConfetiPickup(c) {
  const x = c.x - camX;
  if (x < -20 || x > W + 20) return;
  const y = c.y + Math.sin(c.ph + t * 2.5) * 5;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(t * 1.8 + c.ph) * 0.3);
  const cols = ['#ff6b8a', '#ffd24d', '#5cc3f0'];
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate(i * 2.1 + c.ph);
    ctx.translate(6, 0);
    ctx.fillStyle = cols[i];
    ctx.strokeStyle = '#fdf6e6'; ctx.lineWidth = 2;
    ctx.strokeRect(-5, -3.5, 10, 7);
    ctx.fillRect(-5, -3.5, 10, 7);
    ctx.restore();
  }
  ctx.restore();
}

// ---------- update del mundo ----------
function updateWorld(dt) {
  const dir = (kRight() ? 1 : 0) - (kLeft() ? 1 : 0);
  const canMove = !dialog;
  if (canMove && dir !== 0) {
    hero.x += dir * 240 * dt;
    hero.x = clamp(hero.x, 30, 4180);
    if (hero.face !== dir) { hero.face = dir; hero.flipT = 0; sfx.rustle(); }
    hero.walkT += dt;
    if (hero.onGround && Math.random() < dt * 9) sfx.step();
  }
  hero.flipT = Math.min(1, hero.flipT + dt * 5);
  // salto
  if (canMove && kZP() && hero.onGround && !nearInteractable()) {
    hero.vy = -430; hero.onGround = false; sfx.jump();
  }
  if (!hero.onGround) {
    hero.vy += 1400 * dt;
    hero.y += hero.vy * dt;
    if (hero.y >= GY) {
      hero.y = GY; hero.vy = 0; hero.onGround = true;
      puffS(hero.x - camX, GY, 4, '#e8dcc8', 60, 3, 0.3, 'w');
    }
  }

  // confeti
  for (const c of confetis) {
    if (c.got) continue;
    if (Math.abs(c.x - hero.x) < 26 && Math.abs(c.y - (hero.y - 35)) < 40) {
      c.got = true; hero.confeti++; sfx.coin();
      popups.push({ space: 'w', x: c.x, y: c.y - 10, val: '+1', col: '#e8a020', t: 0 });
    }
  }

  // interacción / diálogo
  if (dialog) { updateDialog(dt); }
  else {
    const ni = nearInteractable();
    if (ni && kZP()) openDialog(ni.lines, ni.speaker);
  }

  // encuentros
  if (!dialog && !transition) {
    for (const e of worldEnemies) {
      if (e.defeated) continue;
      // patrulla
      if (!e.boss) {
        e.wx += e.dir * 26 * dt;
        if (Math.abs(e.wx - e.x) > 60) e.dir = -Math.sign(e.wx - e.x);
      }
      if (Math.abs(e.wx - hero.x) < 34 && hero.y > GY - 60) {
        if (e.boss && !bossIntroDone) {
          bossIntroDone = true;
          openDialog([
            '¡GRRAP! ¿Quién osa acercarse al final del cuaderno?',
            'Yo, LA GRAPADORA, he grapado todas las páginas...',
            '¡Y este cuento se queda SIN final feliz!',
          ], 'boss', () => startBattleTransition(e));
        } else {
          startBattleTransition(e);
        }
        break;
      }
    }
  }

  camX = clamp(lerp(camX, hero.x - W * 0.42, 1 - Math.pow(0.002, dt)), 0, WORLD_W - W);
}
function nearInteractable() {
  if (Math.abs(hero.x - 340) < 50) {
    return { speaker: 'sobre', lines: [
      '¡Pliego! La Grapadora ha grapado el final del cuaderno.',
      'Sin final, ¡todas las historias quedaremos a medias!',
      'En combate: pulsa Z JUSTO al golpear para hacer más daño...',
      '...y Z justo antes de recibir un golpe para defenderte.',
      '¡El confeti que recojas alimenta tu ataque de avioncito!',
    ] };
  }
  return null;
}
function startBattleTransition(worldEnemy) {
  startTransition(() => {
    startBattle(worldEnemy);
    state = 'battle';
    setTrack('battle');
  });
}

// ---------- diálogo ----------
function openDialog(lines, speaker, onEnd) {
  dialog = { lines, idx: 0, chars: 0, speaker, onEnd };
}
function updateDialog(dt) {
  const line = dialog.lines[dialog.idx];
  if (dialog.chars < line.length) {
    dialog.chars += dt * 40;
    if (Math.random() < dt * 16) sfx.talk();
    if (kZP()) dialog.chars = line.length;
  } else if (kZP()) {
    dialog.idx++;
    dialog.chars = 0;
    sfx.confirm();
    if (dialog.idx >= dialog.lines.length) {
      const cb = dialog.onEnd;
      dialog = null;
      if (cb) cb();
    }
  }
}
function drawDialog() {
  if (!dialog) return;
  const line = dialog.lines[dialog.idx];
  const shown = line.slice(0, Math.floor(dialog.chars));
  const bw = 620, bx = W / 2 - bw / 2, by = H - 130;
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(-0.004);
  ctx.fillStyle = 'rgba(80,50,30,0.25)';
  rr(8, 10, bw, 86, 14); ctx.fill();
  outlined('#fdf6e6', () => { rr(0, 0, bw, 86, 14); }, 6);
  ctx.fillStyle = '#5a4632';
  ctx.font = `16px ${FONT}`;
  wrapText(shown, 24, 32, bw - 48, 22);
  const who = dialog.speaker === 'boss' ? 'LA GRAPADORA' : 'DOÑA POSTAL';
  ctx.fillStyle = dialog.speaker === 'boss' ? '#c0392b' : '#3a76c9';
  ctx.font = `bold 13px ${FONT}`;
  ctx.fillText(who, 24, 14);
  if (dialog.chars >= line.length && Math.sin(t * 5) > -0.3) {
    ctx.fillStyle = '#c98a2a';
    ctx.font = `bold 15px ${FONT}`;
    ctx.fillText('Z ▸', bw - 50, 72);
  }
  ctx.restore();
}
function wrapText(text, x, y, maxW, lh) {
  const words = text.split(' ');
  let line = '', yy = y;
  for (const w2 of words) {
    const test = line ? line + ' ' + w2 : w2;
    if (ctx.measureText(test).width > maxW) {
      ctx.fillText(line, x, yy); line = w2; yy += lh;
    } else line = test;
  }
  ctx.fillText(line, x, yy);
}

function drawWorld() {
  drawWorldBg();
  // árboles y decoración detrás del suelo... (sobre las colinas)
  for (let i = 0; i < 14; i++) drawTree(260 + i * 310 + srand(i) * 120, 0.8 + srand(i + 5) * 0.5);
  drawGround();
  for (let i = 0; i < 40; i++) drawFlower(150 + i * 105 + srand(i + 9) * 60);
  drawSign(230, ['¡Habla con', 'Doña Postal!', '(Z)']);
  drawSign(3700, ['¡PELIGRO!', 'Grapadora', 'suelta']);
  drawSpiralEnd();
  drawSobre(340 - camX, GY);
  for (const c of confetis) if (!c.got) drawConfetiPickup(c);
  for (const e of worldEnemies) drawWorldEnemy(e);
  const blink = Math.sin(t * 0.7) > 0.96;
  // volteo tipo papel: al girar, el cuerpo pasa por el canto
  const flipScale = 0.05 + 0.95 * Math.sin(clamp(hero.flipT, 0, 1) * Math.PI / 2);
  drawPliego(hero.x - camX, hero.y, {
    face: hero.face * flipScale,
    walk: hero.walkT, blink,
    noBounce: !(kLeft() || kRight()) || !!dialog,
  });
  drawHUDWorld();
  drawDialog();
}

function drawHUDWorld() {
  // etiqueta de papel con stats
  ctx.save();
  ctx.translate(14, 12);
  ctx.rotate(-0.02);
  ctx.fillStyle = 'rgba(80,50,30,0.2)';
  rr(5, 6, 210, 64, 10); ctx.fill();
  outlined('#fdf6e6', () => { rr(0, 0, 210, 64, 10); }, 5);
  // agujerito de etiqueta
  ctx.fillStyle = '#e8cb98';
  ctx.beginPath(); ctx.arc(16, 14, 5, 0, 7); ctx.fill();
  ctx.fillStyle = '#5a4632';
  ctx.font = `bold 15px ${FONT}`;
  ctx.fillText('PLIEGO', 34, 20);
  // corazón + HP
  ctx.fillStyle = '#ff4d5e';
  heartPath(24, 40, 9); ctx.fill();
  ctx.fillStyle = '#5a4632';
  ctx.font = `bold 14px ${FONT}`;
  ctx.fillText(`${hero.hp}/${hero.maxHp}`, 40, 45);
  // confeti
  ctx.fillStyle = '#ffd24d'; ctx.strokeStyle = '#fdf6e6'; ctx.lineWidth = 2;
  ctx.save(); ctx.translate(104, 40); ctx.rotate(0.5); ctx.strokeRect(-5, -3.5, 10, 7); ctx.fillRect(-5, -3.5, 10, 7); ctx.restore();
  ctx.fillText(`× ${hero.confeti}`, 118, 45);
  // caramelo
  ctx.fillStyle = '#ff8fb5';
  ctx.beginPath(); ctx.arc(168, 40, 6, 0, 7); ctx.fill();
  ctx.fillStyle = '#5a4632';
  ctx.fillText(`× ${hero.caramelos}`, 180, 45);
  ctx.restore();
}
function heartPath(x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.75);
  ctx.bezierCurveTo(x - s * 1.3, y - s * 0.15, x - s * 0.65, y - s, x, y - s * 0.3);
  ctx.bezierCurveTo(x + s * 0.65, y - s, x + s * 1.3, y - s * 0.15, x, y + s * 0.75);
  ctx.closePath();
}

// ============================================================
//  BATALLA
// ============================================================
const ENEMY_STATS = {
  clip:      { name: 'Clip',       hp: 3,  dmg: 2, w: 40 },
  chincheta: { name: 'Chincheta',  hp: 3,  dmg: 3, w: 36 },
  borron:    { name: 'Borrón',     hp: 4,  dmg: 2, w: 52 },
  grapadora: { name: 'La Grapadora', hp: 14, dmg: 3, w: 120 },
};
const FLOOR = 424;      // suelo del escenario
const PHOME = { x: 240, y: FLOOR };
let battle = null;

function startBattle(worldEnemy) {
  const foes = worldEnemy.group.map((type, i) => ({
    type, ...ENEMY_STATS[type],
    hp: ENEMY_STATS[type].hp, maxHp: ENEMY_STATS[type].hp,
    x: 640 + i * 140 + (type === 'grapadora' ? 40 : 0), y: FLOOR,
    homeX: 640 + i * 140 + (type === 'grapadora' ? 40 : 0),
    dx: 0, dy: 0, rot: 0, scale: 1, hitT: 0, dead: false, crumT: 0, ph: i * 2,
  }));
  battle = {
    worldEnemy, foes, phase: 'curtain', t: 0,
    menuIdx: 0, targetIdx: 0, pickingTarget: false,
    anim: null, enemyIdx: 0, msg: '', msgT: 0,
    px: PHOME.x, py: PHOME.y, prot: 0, pscale: 1, pmood: 'brave', pplane: false,
    reward: foes.reduce((a, f) => a + f.maxHp, 0) >> 1,
  };
  hero.defending = false;
  parts = []; popups = [];
}
function bMsg(m) { battle.msg = m; battle.msgT = 1.6; }

// --- definición de acciones del jugador ---
function beginPlayerAction(kind) {
  const b = battle;
  hero.defending = false;
  if (kind === 'salto') {
    const foe = b.foes[b.targetIdx];
    b.anim = { kind, t: 0, dur: 1.5, foe,
      events: [{ tImpact: 0.62, tW0: 0.47, tW1: 0.63, base: 2, bonus: 1, done: false, timed: false }] };
    bMsg('¡Salto!');
  } else if (kind === 'avion') {
    hero.confeti -= 3;
    const evs = b.foes.filter(f => !f.dead).map(f => {
      const tp = 0.42 + (f.x - 500) / 900; // momento de paso
      return { tImpact: tp, tW0: 0.36, tW1: 0.52, base: 2, bonus: 1, done: false, timed: false, foe: f };
    });
    b.anim = { kind, t: 0, dur: 2.1, events: evs };
    bMsg('¡Avioncito!');
    sfx.plane();
  } else if (kind === 'objeto') {
    hero.caramelos--;
    b.anim = { kind, t: 0, dur: 1.3, events: [] };
    bMsg('Caramelo de fresa');
  } else if (kind === 'defensa') {
    hero.defending = true;
    b.anim = { kind, t: 0, dur: 0.9, events: [] };
    bMsg('¡En guardia!');
  }
  b.phase = 'playerAnim';
  sfx.confirm();
}

function applyHitToFoe(foe, dmg, timed) {
  foe.hp -= dmg;
  foe.hitT = 0.35;
  shake = timed ? 7 : 4;
  freeze = timed ? 0.09 : 0.03;
  sfx.hit();
  if (timed) { sfx.timed(); popups.push({ space: 's', x: foe.x, y: foe.y - 70, val: '¡GENIAL!', col: '#e8a020', t: 0, small: true }); }
  popups.push({ space: 's', x: foe.x + rnd(-8, 8), y: foe.y - 40, val: dmg, col: timed ? '#ff8a20' : '#5a4632', t: 0 });
  starsS(foe.x, foe.y - 30, timed ? 9 : 5);
  if (foe.hp <= 0 && !foe.dead) { foe.dead = true; foe.crumT = 0.0001; sfx.crumple(); }
}

function updateBattle(dt) {
  const b = battle;
  b.t += dt;
  b.msgT -= dt;
  for (const f of b.foes) {
    f.hitT -= dt;
    if (f.crumT > 0) f.crumT = Math.min(1, f.crumT + dt * 1.6);
  }

  if (b.phase === 'curtain') {
    if (b.t > 1.1) { b.phase = 'menu'; b.menuIdx = 0; }
  }

  else if (b.phase === 'menu') {
    const opts = menuOptions();
    if (b.pickingTarget) {
      const alive = b.foes.filter(f => !f.dead);
      if (kLeftP() || kRightP()) {
        let i = alive.indexOf(b.foes[b.targetIdx]);
        i = (i + (kRightP() ? 1 : -1) + alive.length) % alive.length;
        b.targetIdx = b.foes.indexOf(alive[i]);
        sfx.menuMove();
      }
      if (kZP()) { b.pickingTarget = false; beginPlayerAction('salto'); }
      else if (kXP()) { b.pickingTarget = false; sfx.cancel(); }
    } else {
      if (kUpP())   { b.menuIdx = (b.menuIdx + opts.length - 1) % opts.length; sfx.menuMove(); }
      if (kDownP()) { b.menuIdx = (b.menuIdx + 1) % opts.length; sfx.menuMove(); }
      if (kZP()) {
        const o = opts[b.menuIdx];
        if (o.disabled) { sfx.cancel(); bMsg(o.why); }
        else if (o.id === 'salto') {
          const alive = b.foes.filter(f => !f.dead);
          if (alive.length === 1) { b.targetIdx = b.foes.indexOf(alive[0]); beginPlayerAction('salto'); }
          else { b.pickingTarget = true; b.targetIdx = b.foes.indexOf(alive[0]); sfx.confirm(); }
        }
        else beginPlayerAction(o.id);
      }
    }
  }

  else if (b.phase === 'playerAnim') {
    const a = b.anim;
    a.t += dt / a.dur;
    // ventana de timing
    for (const ev of a.events) {
      if (!ev.done && kZP() && a.t >= ev.tW0 && a.t <= ev.tW1) ev.timed = true;
      if (!ev.done && a.t >= ev.tImpact) {
        ev.done = true;
        const foe = ev.foe || a.foe;
        if (!foe.dead) applyHitToFoe(foe, ev.base + (ev.timed ? ev.bonus : 0), ev.timed);
      }
    }
    updatePlayerAnimPose(a);
    if (a.t >= 1) {
      b.anim = null;
      b.px = PHOME.x; b.py = PHOME.y; b.prot = 0; b.pplane = false; b.pscale = 1;
      if (b.foes.every(f => f.dead)) { b.phase = 'winPause'; b.t = 0; }
      else { b.phase = 'enemyPre'; b.t = 0; b.enemyIdx = -1; }
    }
  }

  else if (b.phase === 'enemyPre') {
    if (b.t > 0.5) {
      // siguiente enemigo vivo
      let i = b.enemyIdx + 1;
      while (i < b.foes.length && b.foes[i].dead) i++;
      if (i >= b.foes.length) {
        b.phase = 'menu'; b.menuIdx = 0; hero.defending = false;
      } else {
        b.enemyIdx = i;
        beginEnemyAttack(b.foes[i]);
      }
    }
  }

  else if (b.phase === 'enemyAnim') {
    const a = b.anim;
    a.t += dt / a.dur;
    for (const ev of a.events) {
      if (!ev.done && kZP() && a.t >= ev.tW0 && a.t <= ev.tW1) { ev.guard = true; }
      if (!ev.done && a.t >= ev.tImpact) {
        ev.done = true;
        let dmg = ev.dmg;
        if (ev.guard) { dmg = Math.max(0, dmg - 2); sfx.guard(); popups.push({ space: 's', x: b.px, y: b.py - 80, val: '¡BLOQUEO!', col: '#3a76c9', t: 0, small: true }); freeze = 0.07; }
        if (hero.defending) dmg = Math.max(0, dmg - 1);
        if (dmg > 0) {
          hero.hp = Math.max(0, hero.hp - dmg);
          sfx.hurt(); shake = 6;
          popups.push({ space: 's', x: b.px, y: b.py - 50, val: dmg, col: '#c0392b', t: 0 });
          b.pmood = 'ouch';
        }
        starsS(b.px, b.py - 35, 5);
      }
    }
    updateEnemyAnimPose(a);
    if (a.t >= 1) {
      b.anim = null;
      const f = b.foes[b.enemyIdx];
      f.dx = 0; f.dy = 0; f.rot = 0;
      b.pmood = 'brave';
      if (hero.hp <= 0) { b.phase = 'losePause'; b.t = 0; }
      else { b.phase = 'enemyPre'; b.t = 0; }
    }
  }

  else if (b.phase === 'winPause') {
    if (b.t > 1.1) {
      hero.confeti += b.reward;
      const isBoss = !!b.worldEnemy.boss;
      b.worldEnemy.defeated = true;
      sfx.fanfare();
      startTransition(() => {
        if (isBoss) { state = 'victory'; victoryT = 0; track = null; }
        else {
          state = 'world'; setTrack('world');
          popups.push({ space: 'w', x: hero.x, y: hero.y - 90, val: `+${b.reward} confeti`, col: '#e8a020', t: 0, small: true });
          battle = null;
        }
      });
      b.phase = 'done';
    }
  }
  else if (b.phase === 'losePause') {
    if (b.t > 1.4) {
      sfx.lose();
      startTransition(() => { state = 'gameover'; overT = 0; track = null; battle = null; });
      b.phase = 'done';
    }
  }
}

function menuOptions() {
  return [
    { id: 'salto',   label: 'SALTAR',  icon: 'boot',   sub: '2 dmg · Z al caer' },
    { id: 'avion',   label: 'AVIÓN',   icon: 'plane',  sub: '2 dmg a todos · 3 confeti',
      disabled: hero.confeti < 3, why: '¡Necesitas 3 de confeti!' },
    { id: 'objeto',  label: 'CARAMELO', icon: 'candy', sub: `cura 5 · quedan ${hero.caramelos}`,
      disabled: hero.caramelos < 1, why: '¡No te quedan caramelos!' },
    { id: 'defensa', label: 'DEFENDER', icon: 'shield', sub: 'daño -1 este turno' },
  ];
}

// --- poses de animación del jugador ---
function updatePlayerAnimPose(a) {
  const b = battle;
  if (a.kind === 'salto') {
    const foe = a.foe;
    const tt = a.t;
    if (tt < 0.62) {
      // arco hasta el enemigo
      const p = tt / 0.62;
      b.px = lerp(PHOME.x, foe.x, easeInOut(p));
      b.py = FLOOR - Math.sin(p * Math.PI) * 150 - easeInQuad(p) * (FLOOR - foe.y);
      b.prot = p * 0.5;
    } else if (tt < 0.8) {
      // rebote sobre el enemigo
      const p = (tt - 0.62) / 0.18;
      b.px = foe.x + p * 30;
      b.py = foe.y - 55 - Math.sin(p * Math.PI) * 60;
      b.prot = -p * 0.4;
    } else {
      // vuelta a casa
      const p = (tt - 0.8) / 0.2;
      b.px = lerp(foe.x + 30, PHOME.x, easeOutQuad(p));
      b.py = FLOOR - Math.sin(p * Math.PI) * 80;
      b.prot = (1 - p) * -0.4;
    }
  } else if (a.kind === 'avion') {
    const tt = a.t;
    b.pplane = true;
    if (tt < 0.25) {
      // plegarse y despegar
      const p = tt / 0.25;
      b.px = PHOME.x; b.py = FLOOR - p * 90;
      b.pscale = 1;
      b.prot = 0;
    } else if (tt < 0.75) {
      const p = (tt - 0.25) / 0.5;  // pasa por los enemigos
      b.px = lerp(PHOME.x, 920, easeInOut(p));
      b.py = FLOOR - 90 - Math.sin(p * Math.PI) * -30 + Math.sin(p * 14) * 6;
      b.prot = Math.sin(p * 14) * 0.1;
    } else {
      // loop de vuelta
      const p = (tt - 0.75) / 0.25;
      b.px = lerp(920, PHOME.x, easeInOut(p));
      b.py = FLOOR - 90 - Math.sin(p * Math.PI) * 90;
      b.prot = Math.PI * (1 - p) * 0.15 + Math.PI; // vuelve del revés
      if (p > 0.9) { b.pplane = false; b.prot = 0; b.py = FLOOR; }
    }
  } else if (a.kind === 'objeto') {
    if (a.t > 0.55 && !a.healed) {
      a.healed = true;
      hero.hp = Math.min(hero.maxHp, hero.hp + 5);
      sfx.heal();
      popups.push({ space: 's', x: b.px, y: b.py - 60, val: '+5', col: '#4aa54a', t: 0 });
      for (let i = 0; i < 10; i++)
        parts.push({ space: 's', x: b.px + rnd(-20, 20), y: b.py - rnd(20, 60), vx: rnd(-20, 20), vy: rnd(-60, -20),
                     life: rnd(0.4, 0.9), max: 0.9, size: rnd(2, 4), col: '#ff8fb5', grav: -30, shape: 'c' });
    }
  }
  // defensa: pose estática (se dibuja escudo)
}

// --- ataques enemigos ---
function beginEnemyAttack(foe) {
  const b = battle;
  let a;
  if (foe.type === 'clip') {
    a = { kind: 'lunge', foe, t: 0, dur: 1.4,
      events: [{ tImpact: 0.55, tW0: 0.42, tW1: 0.56, dmg: foe.dmg, done: false, guard: false }] };
    bMsg('¡El clip se lanza!');
  } else if (foe.type === 'chincheta') {
    a = { kind: 'dive', foe, t: 0, dur: 1.6,
      events: [{ tImpact: 0.62, tW0: 0.5, tW1: 0.64, dmg: foe.dmg, done: false, guard: false }] };
    bMsg('¡Chincheta en picado!');
  } else if (foe.type === 'borron') {
    a = { kind: 'spit', foe, t: 0, dur: 1.7,
      events: [{ tImpact: 0.66, tW0: 0.53, tW1: 0.67, dmg: foe.dmg, done: false, guard: false }] };
    bMsg('¡Borrón escupe tinta!');
  } else { // grapadora
    if ((foe.turn = (foe.turn || 0) + 1) % 2 === 1) {
      a = { kind: 'chomp', foe, t: 0, dur: 1.8,
        events: [{ tImpact: 0.58, tW0: 0.44, tW1: 0.59, dmg: 3, done: false, guard: false }] };
      bMsg('¡MORDISCO de grapadora!');
      sfx.chomp();
    } else {
      a = { kind: 'staples', foe, t: 0, dur: 2.3,
        events: [
          { tImpact: 0.5,  tW0: 0.38, tW1: 0.51, dmg: 2, done: false, guard: false },
          { tImpact: 0.78, tW0: 0.66, tW1: 0.79, dmg: 2, done: false, guard: false },
        ] };
      bMsg('¡Ráfaga de grapas!');
    }
  }
  b.anim = a;
  b.phase = 'enemyAnim';
}
function updateEnemyAnimPose(a) {
  const foe = a.foe, b = battle, tt = a.t;
  if (a.kind === 'lunge' || a.kind === 'chomp') {
    if (tt < 0.3) { foe.dx = easeInQuad(tt / 0.3) * -20; foe.rot = tt / 0.3 * -0.15; }
    else if (tt < 0.55) {
      const p = (tt - 0.3) / 0.25;
      foe.dx = lerp(-20, b.px - foe.homeX + 40, easeInQuad(p));
      foe.rot = lerp(-0.15, 0.2, p);
    } else {
      const p = (tt - 0.55) / 0.45;
      foe.dx = lerp(b.px - foe.homeX + 40, 0, easeOutQuad(p));
      foe.rot = lerp(0.2, 0, p);
    }
    if (a.kind === 'chomp') foe.open = tt < 0.5 ? 0.7 : 0.05;
  } else if (a.kind === 'dive') {
    if (tt < 0.35) { const p = tt / 0.35; foe.dx = -p * 30; foe.dy = -easeOutQuad(p) * 160; }
    else if (tt < 0.62) {
      const p = (tt - 0.35) / 0.27;
      foe.dx = lerp(-30, b.px - foe.homeX, easeInQuad(p));
      foe.dy = lerp(-160, -10, easeInQuad(p));
      foe.rot = p * 0.5;
    } else {
      const p = (tt - 0.62) / 0.38;
      foe.dx = lerp(b.px - foe.homeX, 0, easeInOut(p));
      foe.dy = lerp(-10, 0, p) - Math.sin(p * Math.PI) * 70;
      foe.rot = (1 - p) * 0.5;
    }
  } else if (a.kind === 'spit') {
    // el borrón se hincha y escupe un glob (dibujado en drawBattle según t)
    foe.dx = tt < 0.4 ? Math.sin(tt * 30) * 2 : 0;
  } else if (a.kind === 'staples') {
    foe.open = 0.35 + Math.sin(tt * 26) * 0.15;
    foe.dx = tt < 0.85 ? Math.sin(tt * 26) * 3 : 0;
    if (!a.s1 && tt >= 0.32) { a.s1 = true; sfx.staple(); }
    if (!a.s2 && tt >= 0.6)  { a.s2 = true; sfx.staple(); }
  }
}

// ---------- dibujo de la batalla ----------
function drawBattle() {
  const b = battle;
  // telón de fondo del teatro
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2a1a30');
  g.addColorStop(1, '#4a2a3a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // decorado: colinas de atrezo sobre soportes
  ctx.save();
  ctx.globalAlpha = 0.9;
  hillFlat(180, 300, '#cfe8b8', 30);
  hillFlat(560, 330, '#a8d98a', 70);
  ctx.restore();

  // suelo de tablas
  ctx.fillStyle = '#b3854f';
  ctx.fillRect(0, FLOOR, W, H - FLOOR);
  ctx.strokeStyle = 'rgba(90,60,30,0.5)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.moveTo(0, FLOOR + 14 + i * 16); ctx.lineTo(W, FLOOR + 14 + i * 16); ctx.stroke(); }
  for (let i = 0; i < 12; i++) {
    const x = (i * 173 + (i % 2) * 60) % W;
    ctx.beginPath(); ctx.moveTo(x, FLOOR + (i % 3) * 16 + 14); ctx.lineTo(x, FLOOR + (i % 3) * 16 + 30); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,240,200,0.08)';
  ctx.beginPath(); ctx.ellipse(W / 2, FLOOR + 20, 320, 40, 0, 0, 7); ctx.fill();

  // foco sobre el actor activo
  let spotX = b.px;
  if (b.phase === 'enemyAnim' && b.anim) spotX = b.anim.foe.homeX + b.anim.foe.dx;
  const sg = ctx.createRadialGradient(spotX, FLOOR - 60, 20, spotX, FLOOR - 60, 240);
  sg.addColorStop(0, 'rgba(255,244,200,0.20)');
  sg.addColorStop(1, 'rgba(255,244,200,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, W, H);

  // motas de polvo
  for (let i = 0; i < 14; i++) {
    const x = (srand(i) * W + t * (4 + srand(i + 3) * 6)) % W;
    const y = 100 + srand(i + 8) * 300 + Math.sin(t + i) * 10;
    ctx.fillStyle = 'rgba(255,240,200,0.16)';
    ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 7); ctx.fill();
  }

  // enemigos
  for (const f of b.foes) {
    if (f.dead && f.crumT >= 1) continue;
    const flash = f.hitT > 0 && Math.floor(t * 30) % 2 === 0;
    ctx.save();
    if (f.crumT > 0) {
      // arrugarse: encoge con rotación y se vuelve bola gris
      const p = easeInQuad(f.crumT);
      ctx.translate(f.homeX + f.dx, f.y + f.dy - 20 * p);
      ctx.rotate(p * 5);
      ctx.scale(1 - p * 0.85, 1 - p * 0.85);
      ctx.translate(-(f.homeX + f.dx), -(f.y + f.dy - 20 * p));
      if (f.crumT > 0.5 && Math.random() < 0.4)
        parts.push({ space: 's', x: f.homeX, y: f.y - 20, vx: rnd(-60, 60), vy: rnd(-120, -20),
                     life: 0.6, max: 0.6, size: rnd(2, 4), col: '#c8c8c8', grav: 300, shape: 'c' });
    }
    if (flash) { ctx.globalAlpha = 0.5; }
    drawFoe(f);
    ctx.restore();
    ctx.globalAlpha = 1;
    if (!f.dead) drawFoeHpBar(f);
  }

  // glob de tinta del borrón / grapas voladoras
  if (b.anim && b.phase === 'enemyAnim') drawEnemyProjectiles(b.anim);

  // jugador
  if (b.pplane) {
    drawPlane(b.px, b.py - 40, b.prot > Math.PI ? 0.15 : b.prot, 1.1);
    // estela
    if (Math.random() < 0.6)
      parts.push({ space: 's', x: b.px - 30, y: b.py - 40, vx: rnd(-20, 0), vy: rnd(-8, 8),
                   life: 0.4, max: 0.4, size: 2.5, col: '#fdf6e6', grav: 0, shape: 'c' });
  } else {
    const blink = Math.sin(t * 0.8) > 0.96;
    drawPliego(b.px, b.py, { face: 1, rot: b.prot, mood: b.pmood, blink, noBounce: true, sy: b.pscale });
    if (hero.defending || (b.anim && b.anim.kind === 'defensa')) {
      // abanico-escudo
      ctx.save();
      ctx.translate(b.px + 30, b.py - 40);
      ctx.rotate(-0.2 + Math.sin(t * 3) * 0.05);
      for (let i = -2; i <= 2; i++) {
        ctx.save();
        ctx.rotate(i * 0.28);
        outlined(i % 2 ? '#ffd24d' : '#ff8fb5', () => { rr(-6, -46, 12, 46, 5); }, 4);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // ventanas de timing: aro que se cierra
  if (b.anim) drawTimingRings(b.anim);

  drawCurtains(b.phase === 'curtain' ? clamp(b.t / 1.1, 0, 1) : 1);

  // público de siluetas
  for (let i = 0; i < 9; i++) {
    const x = 40 + i * 110 + Math.sin(i * 3) * 20;
    const bob = Math.sin(t * (1.5 + srand(i) * 1.5) + i) * 4;
    ctx.fillStyle = '#181018';
    ctx.beginPath();
    ctx.arc(x, H + 34 + bob - srand(i + 40) * 26, 38, Math.PI, 0);
    ctx.fill();
  }

  drawBattleUI();
  drawBattleMsg();
}
function hillFlat(x, y, col, seed) {
  // colina de atrezo con soporte visible
  ctx.save();
  ctx.translate(x, 0);
  ctx.strokeStyle = '#8a6a48'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(60, FLOOR); ctx.lineTo(90, y + 60); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(180, FLOOR); ctx.lineTo(150, y + 60); ctx.stroke();
  outlined(col, () => {
    ctx.beginPath();
    ctx.moveTo(-40, FLOOR + 2);
    ctx.quadraticCurveTo(20, y + (seed % 40), 120, y);
    ctx.quadraticCurveTo(220, y + 20 + (seed % 30), 280, FLOOR + 2);
    ctx.closePath();
  }, 6);
  ctx.restore();
}
function drawFoe(f) {
  const o = { face: -1, ph: f.ph, s: f.type === 'grapadora' ? 1.15 : 1.05, rot: f.rot, dy: 0, open: f.open };
  const x = f.homeX + f.dx, y = f.y + f.dy;
  if (f.type === 'clip') drawClip(x, y, o);
  else if (f.type === 'chincheta') drawChincheta(x, y, o);
  else if (f.type === 'borron') drawBorron(x, y, o);
  else if (f.type === 'grapadora') drawGrapadora(x, y, o);
}
function drawFoeHpBar(f) {
  const x = f.homeX, y = f.y + 16;
  const w2 = 54;
  ctx.fillStyle = 'rgba(30,20,30,0.6)';
  rr(x - w2 / 2 - 2, y - 2, w2 + 4, 9, 4); ctx.fill();
  ctx.fillStyle = '#68d060';
  const frac = clamp(f.hp / f.maxHp, 0, 1);
  if (frac > 0) { rr(x - w2 / 2, y, w2 * frac, 5, 2); ctx.fill(); }
  ctx.font = `bold 11px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f0e8d8';
  ctx.fillText(f.name, x, y - 6);
  ctx.textAlign = 'left';
}
function drawEnemyProjectiles(a) {
  const b = battle;
  if (a.kind === 'spit') {
    const tt = a.t;
    if (tt > 0.42 && tt < 0.68) {
      const p = (tt - 0.42) / 0.24;
      const x0 = a.foe.homeX - 30, y0 = a.foe.y - 25;
      const x = lerp(x0, b.px, p);
      const y = lerp(y0, b.py - 30, p) - Math.sin(p * Math.PI) * 70;
      ctx.fillStyle = '#20202c';
      ctx.strokeStyle = '#fdf6e6'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(x, y, 10, 8 + Math.sin(p * 20) * 2, 0, 0, 7);
      ctx.stroke(); ctx.fill();
    }
  } else if (a.kind === 'staples') {
    const segs2 = [[0.32, 0.5], [0.6, 0.78]];
    for (const [t0, t1] of segs2) {
      if (a.t > t0 && a.t < t1) {
        const p = (a.t - t0) / (t1 - t0);
        const x = lerp(a.foe.homeX - 60, b.px, p);
        const y = b.py - 35 - Math.sin(p * Math.PI) * 40;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p * 8);
        ctx.strokeStyle = '#c8d0e0'; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-8, -5); ctx.lineTo(-8, 3); ctx.moveTo(-8, -5); ctx.lineTo(8, -5); ctx.moveTo(8, -5); ctx.lineTo(8, 3); ctx.stroke();
        ctx.restore();
      }
    }
  }
}
function drawTimingRings(a) {
  const b = battle;
  for (const ev of a.events) {
    if (ev.done || a.t < ev.tW0 - 0.12) continue;
    const isGuard = ev.dmg !== undefined;
    const cx = isGuard ? b.px : (ev.foe ? ev.foe.homeX : (a.foe ? a.foe.homeX : b.px));
    const cy = (isGuard ? b.py : (ev.foe || a.foe || { y: FLOOR }).y) - 90;
    const p = clamp((a.t - (ev.tW0 - 0.12)) / (ev.tW1 - ev.tW0 + 0.12), 0, 1);
    const inWin = a.t >= ev.tW0 && a.t <= ev.tW1;
    const r = lerp(34, 11, p);
    ctx.strokeStyle = (ev.timed || ev.guard) ? '#68d060' : inWin ? '#ffd24d' : 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
    ctx.fillStyle = (ev.timed || ev.guard) ? '#68d060' : '#fdf6e6';
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('Z', cx, cy + 5);
    ctx.textAlign = 'left';
  }
}
function drawCurtains(open) {
  // valance superior
  ctx.fillStyle = '#a01d30';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 40);
  for (let x = W; x > 0; x -= 80) ctx.arc(x - 40, 40, 40, 0, Math.PI);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  for (let x = 30; x < W; x += 80) { ctx.beginPath(); ctx.arc(x + 10, 38, 38, 0.2, Math.PI * 0.8); ctx.fill(); }
  ctx.fillStyle = '#c8a24d';
  ctx.fillRect(0, 0, W, 8);
  // cortinas laterales
  const cw = lerp(W / 2 + 20, 90, easeInOut(open));
  for (const side of [-1, 1]) {
    ctx.save();
    if (side === 1) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    const g = ctx.createLinearGradient(0, 0, cw, 0);
    g.addColorStop(0, '#8a1626');
    g.addColorStop(1, '#c02540');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(cw, 0);
    ctx.quadraticCurveTo(cw + 28, H * 0.5, cw - 30, H);
    ctx.lineTo(0, H);
    ctx.closePath(); ctx.fill();
    // pliegues
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 10;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(cw * i / 4, 10);
      ctx.quadraticCurveTo(cw * i / 4 + 18, H * 0.5, cw * i / 4 - 14, H - 6);
      ctx.stroke();
    }
    ctx.restore();
  }
}
function drawBattleUI() {
  const b = battle;
  // panel de vida del héroe (etiqueta)
  ctx.save();
  ctx.translate(16, H - 88);
  ctx.rotate(-0.015);
  ctx.fillStyle = 'rgba(80,50,30,0.3)';
  rr(5, 5, 170, 58, 10); ctx.fill();
  outlined('#fdf6e6', () => { rr(0, 0, 170, 58, 10); }, 5);
  ctx.fillStyle = '#5a4632';
  ctx.font = `bold 14px ${FONT}`;
  ctx.fillText('PLIEGO', 14, 20);
  ctx.fillStyle = '#ff4d5e';
  heartPath(24, 38, 8); ctx.fill();
  ctx.fillStyle = '#5a4632';
  ctx.fillText(`${hero.hp}/${hero.maxHp}`, 38, 43);
  ctx.fillStyle = '#ffd24d'; ctx.strokeStyle = '#fdf6e6'; ctx.lineWidth = 2;
  ctx.save(); ctx.translate(102, 38); ctx.rotate(0.5); ctx.strokeRect(-5, -3.5, 10, 7); ctx.fillRect(-5, -3.5, 10, 7); ctx.restore();
  ctx.fillText(`× ${hero.confeti}`, 116, 43);
  ctx.restore();

  // menú de cartas
  if (b.phase === 'menu' && !b.pickingTarget) {
    const opts = menuOptions();
    const baseX = W - 200, baseY = H - 64;
    for (let i = opts.length - 1; i >= 0; i--) {
      const o = opts[i];
      const sel = i === b.menuIdx;
      const y = baseY - (opts.length - 1 - i) * 44 - (sel ? 8 : 0);
      ctx.save();
      ctx.translate(baseX, y);
      ctx.rotate(sel ? -0.03 : 0.012 * (i % 2 ? 1 : -1));
      ctx.fillStyle = 'rgba(30,20,30,0.4)';
      rr(4, 5, 178, 40, 9); ctx.fill();
      outlined(o.disabled ? '#c9beac' : sel ? '#ffe9b8' : '#fdf6e6', () => { rr(0, 0, 178, 40, 9); }, 4);
      drawMenuIcon(o.icon, 22, 20, o.disabled);
      ctx.fillStyle = o.disabled ? '#9a8f7c' : '#5a4632';
      ctx.font = `bold 15px ${FONT}`;
      ctx.fillText(o.label, 42, 18);
      ctx.font = `10px ${FONT}`;
      ctx.fillStyle = o.disabled ? '#a89d8a' : '#8a765a';
      ctx.fillText(o.sub, 42, 33);
      if (sel) {
        ctx.fillStyle = '#c0392b';
        ctx.font = `bold 17px ${FONT}`;
        ctx.fillText('▸', -14, 26);
      }
      ctx.restore();
    }
  }
  // selección de objetivo
  if (b.pickingTarget) {
    const foe = b.foes[b.targetIdx];
    const y = foe.y - 110 + Math.sin(t * 6) * 5;
    ctx.fillStyle = '#ffd24d';
    ctx.beginPath();
    ctx.moveTo(foe.homeX, y + 16);
    ctx.lineTo(foe.homeX - 11, y);
    ctx.lineTo(foe.homeX + 11, y);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fdf6e6'; ctx.lineWidth = 3; ctx.stroke();
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fdf6e6';
    ctx.fillText('←→ elegir · Z saltar · X atrás', W / 2, H - 20);
    ctx.textAlign = 'left';
  }
}
function drawMenuIcon(icon, x, y, dis) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = dis ? 0.5 : 1;
  if (icon === 'boot') {
    ctx.fillStyle = '#8a5a3a';
    rr(-6, -10, 9, 14, 3); ctx.fill();
    rr(-6, 0, 14, 7, 3); ctx.fill();
  } else if (icon === 'plane') {
    drawPlane(0, 0, -0.4, 0.32);
  } else if (icon === 'candy') {
    ctx.fillStyle = '#ff8fb5';
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffc3d8';
    ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(-13, -5); ctx.lineTo(-13, 5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(13, -5); ctx.lineTo(13, 5); ctx.closePath(); ctx.fill();
  } else if (icon === 'shield') {
    ctx.fillStyle = '#5c8ac9';
    ctx.beginPath();
    ctx.moveTo(0, -9); ctx.lineTo(8, -5); ctx.lineTo(7, 4); ctx.lineTo(0, 9); ctx.lineTo(-7, 4); ctx.lineTo(-8, -5);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
function drawBattleMsg() {
  const b = battle;
  if (b.msgT <= 0 || !b.msg) return;
  const a = clamp(b.msgT * 3, 0, 1);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(W / 2, 74);
  ctx.rotate(-0.008);
  ctx.font = `bold 17px ${FONT}`;
  const w2 = ctx.measureText(b.msg).width + 60;
  ctx.fillStyle = 'rgba(80,50,30,0.3)';
  rr(-w2 / 2 + 4, 4, w2, 36, 8); ctx.fill();
  outlined('#fdf6e6', () => { rr(-w2 / 2, 0, w2, 36, 8); }, 4);
  ctx.fillStyle = '#5a4632';
  ctx.font = `bold 17px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(b.msg, 0, 24);
  ctx.restore();
  ctx.textAlign = 'left';
}

// ============================================================
//  PARTÍCULAS / POPUPS
// ============================================================
function puffS(x, y, n, col, spd, size, life, space) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = rnd(0.2, 1) * spd;
    parts.push({ space: space || 's', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.5, 1) * life,
                 max: life, size: rnd(0.6, 1.2) * size, col, grav: 0, shape: 'c' });
  }
}
function starsS(x, y, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = rnd(60, 220);
    parts.push({ space: 's', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 50, life: rnd(0.4, 0.7),
                 max: 0.7, size: rnd(3, 7), col: ['#ffd24d', '#ff8fb5', '#7dd3ff'][i % 3], grav: 400, shape: 's', rot: rnd(0, 6) });
  }
}
function starPath(x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + i * Math.PI / 5, rr2 = i % 2 ? r * 0.45 : r;
    ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr2, y + Math.sin(a) * rr2);
  }
  ctx.closePath();
}
function updateParts(dt) {
  for (const p of parts) {
    p.vy += (p.grav || 0) * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.life -= dt;
    if (p.rot !== undefined) p.rot += dt * 5;
  }
  parts = parts.filter(p => p.life > 0);
  for (const p of popups) p.t += dt;
  popups = popups.filter(p => p.t < 1.1);
}
function drawParts(space) {
  for (const p of parts) {
    if (p.space !== space) continue;
    const a = clamp(p.life / p.max, 0, 1);
    const x = space === 'w' ? p.x - camX : p.x;
    ctx.globalAlpha = a;
    ctx.fillStyle = p.col;
    if (p.shape === 's') { starPath(x, p.y, p.size, p.rot || 0); ctx.fill(); }
    else { ctx.beginPath(); ctx.arc(x, p.y, p.size * (0.5 + a * 0.5), 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
  for (const p of popups) {
    if (p.space !== space) continue;
    const x = space === 'w' ? p.x - camX : p.x;
    const rise = easeOutQuad(clamp(p.t * 1.6, 0, 1)) * 34;
    const sc = p.t < 0.18 ? easeOutBack(p.t / 0.18) : 1;
    const al = p.t > 0.8 ? 1 - (p.t - 0.8) / 0.3 : 1;
    ctx.save();
    ctx.globalAlpha = clamp(al, 0, 1);
    ctx.translate(x, p.y - rise);
    ctx.scale(sc, sc);
    ctx.rotate(-0.05);
    ctx.font = `bold ${p.small ? 15 : 24}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 5; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fdf6e6';
    ctx.strokeText(String(p.val), 0, 0);
    ctx.fillStyle = p.col;
    ctx.fillText(String(p.val), 0, 0);
    ctx.restore();
  }
  ctx.textAlign = 'left';
}

// ============================================================
//  PANTALLAS
// ============================================================
function drawTitle(dt) {
  titleT += dt;
  // papel de cuaderno
  ctx.fillStyle = '#fdf6e6';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(120,160,220,0.3)';
  ctx.lineWidth = 1.5;
  for (let y = 40; y < H; y += 34) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(230,120,120,0.45)';
  ctx.beginPath(); ctx.moveTo(70, 0); ctx.lineTo(70, H); ctx.stroke();
  // garabatos de margen
  ctx.strokeStyle = 'rgba(100,100,140,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(38, 120, 12, 0, 5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(28, 300); ctx.quadraticCurveTo(45, 280, 50, 310); ctx.quadraticCurveTo(30, 330, 28, 300); ctx.stroke();
  starPath(38, 430, 12, 0.3); ctx.stroke();

  // título: letras recortadas
  const word = 'PLIEGO';
  const cols = ['#ff6b57', '#ffd24d', '#68d060', '#5cc3f0', '#b48cf7', '#ff8fb5'];
  ctx.textAlign = 'center';
  for (let i = 0; i < word.length; i++) {
    const x = W / 2 - (word.length - 1) * 42 + i * 84;
    const y = 160 + Math.sin(t * 2 + i * 0.9) * 7;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(i * 2.7) * 0.1);
    ctx.fillStyle = 'rgba(80,50,30,0.22)';
    rr(-34 + 5, -52 + 6, 68, 78, 8); ctx.fill();
    outlined(cols[i], () => { rr(-34, -52, 68, 78, 8); }, 6);
    ctx.fillStyle = '#fdf6e6';
    ctx.font = `bold 56px ${FONT}`;
    ctx.fillText(word[i], 0, 20);
    ctx.restore();
  }
  ctx.fillStyle = '#8a765a';
  ctx.font = `bold 21px ${FONT}`;
  ctx.fillText('~ una aventura de papel ~', W / 2, 248);

  // Pliego y la Grapadora en la portada
  drawPliego(W / 2 - 150, 400, { s: 1.5, walk: t, mood: 'happy' });
  drawGrapadora(W / 2 + 170, 405, { s: 1.15, face: -1 });

  ctx.font = `16px ${FONT}`;
  ctx.fillStyle = '#8a765a';
  ctx.fillText('←→ mover · Z saltar / hablar · combates por turnos con timing', W / 2, 470);
  if (Math.sin(t * 4) > -0.4) {
    ctx.font = `bold 24px ${FONT}`;
    ctx.fillStyle = '#c0392b';
    ctx.fillText('PULSA CUALQUIER TECLA', W / 2, 510);
  }
  ctx.textAlign = 'left';
}

function drawVictory(dt) {
  victoryT += dt;
  drawCurtains(0.12);
  ctx.fillStyle = 'rgba(20,10,25,0.35)';
  ctx.fillRect(0, 0, W, H);
  // confeti cayendo
  if (Math.random() < 0.5)
    parts.push({ space: 's', x: rnd(0, W), y: -10, vx: rnd(-30, 30), vy: rnd(60, 140), life: 4, max: 4,
                 size: rnd(3, 6), col: ['#ff6b57', '#ffd24d', '#68d060', '#5cc3f0', '#b48cf7'][Math.floor(rnd(0, 5))],
                 grav: 30, shape: 's', rot: rnd(0, 6) });
  const sc = victoryT < 0.4 ? easeOutBack(victoryT / 0.4) : 1;
  ctx.save();
  ctx.translate(W / 2, 180);
  ctx.scale(sc, sc);
  ctx.textAlign = 'center';
  ctx.font = `bold 54px ${FONT}`;
  ctx.lineWidth = 12; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fdf6e6';
  ctx.strokeText('¡FINAL FELIZ!', 0, 0);
  ctx.fillStyle = '#e8a020';
  ctx.fillText('¡FINAL FELIZ!', 0, 0);
  ctx.restore();
  ctx.textAlign = 'center';
  if (victoryT > 0.6) {
    ctx.font = `20px ${FONT}`;
    ctx.fillStyle = '#fdf6e6';
    ctx.fillText('La Grapadora se ha quedado sin grapas.', W / 2, 240);
    ctx.fillText('El cuaderno vuelve a tener final… ¡y es este!', W / 2, 270);
  }
  if (victoryT > 1) {
    const got = confetis.filter(c => c.got).length;
    ctx.font = `bold 20px ${FONT}`;
    ctx.fillStyle = '#ffd24d';
    ctx.fillText(`Confeti recogido: ${got}/${confetis.length} · HP final: ${hero.hp}/${hero.maxHp}`, W / 2, 330);
  }
  // Pliego saludando
  drawPliego(W / 2, 440, { s: 1.4, walk: t * 0.8, mood: 'happy', armsUp: Math.sin(t * 3) > 0 });
  if (victoryT > 1.6 && Math.sin(t * 4) > -0.4) {
    ctx.font = `bold 20px ${FONT}`;
    ctx.fillStyle = '#68d060';
    ctx.fillText('Pulsa R para volver a jugar', W / 2, 512);
  }
  ctx.textAlign = 'left';
}

function drawGameover(dt) {
  overT += dt;
  ctx.fillStyle = '#fdf6e6';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(120,160,220,0.3)'; ctx.lineWidth = 1.5;
  for (let y = 40; y < H; y += 34) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.textAlign = 'center';
  ctx.font = `bold 50px ${FONT}`;
  ctx.fillStyle = '#5a4632';
  ctx.fillText('Te has arrugado…', W / 2, 200);
  // bola de papel
  ctx.save();
  ctx.translate(W / 2, 320);
  ctx.rotate(Math.sin(t) * 0.1);
  outlined('#f0e6d0', () => {
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      const r = 40 + srand(i) * 14;
      ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
  }, 6);
  ctx.strokeStyle = 'rgba(140,120,90,0.5)'; ctx.lineWidth = 1.5;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(srand(i + 20) * 50 - 25, srand(i + 30) * 50 - 25);
    ctx.lineTo(srand(i + 40) * 60 - 30, srand(i + 50) * 60 - 30);
    ctx.stroke();
  }
  // ojos en espiral
  ctx.strokeStyle = '#5a4632'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(-12, -5, 5, 0, 5); ctx.stroke();
  ctx.beginPath(); ctx.arc(12, -5, 5, 0.5, 5.5); ctx.stroke();
  ctx.restore();
  if (overT > 0.8 && Math.sin(t * 4) > -0.4) {
    ctx.font = `bold 22px ${FONT}`;
    ctx.fillStyle = '#c0392b';
    ctx.fillText('Pulsa R para alisarte y reintentar', W / 2, 450);
  }
  ctx.textAlign = 'left';
}

// ============================================================
//  BUCLE PRINCIPAL
// ============================================================
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = clamp((now - last) / 1000, 0, 0.033);
  last = now;

  if (pressed.KeyM) musicOn = !musicOn;
  if (pressed.KeyR && (state === 'victory' || state === 'gameover' || state === 'world' || state === 'battle')) {
    resetGame();
    state = 'world';
    setTrack('world');
    for (const k in pressed) pressed[k] = false;
  }

  if (freeze > 0) { freeze -= dt; dt = 0; }
  t += dt;

  updateTransition(0.016); // la transición avanza aunque haya hit-stop

  if (state === 'title') {
    if (Object.keys(pressed).some(k => pressed[k])) {
      resetGame();
      startTransition(() => { state = 'world'; setTrack('world'); });
    }
  } else if (state === 'world' && !transition) {
    updateWorld(dt);
  } else if (state === 'battle' && battle) {
    if (!transition || battle.phase === 'done') updateBattle(dt);
  }
  updateParts(dt);
  updateMusic();

  shake = Math.max(0, shake - dt * 26);
  const shx = (Math.random() - 0.5) * shake, shy = (Math.random() - 0.5) * shake;

  ctx.save();
  ctx.translate(shx, shy);
  if (state === 'title') drawTitle(dt);
  else if (state === 'world') { drawWorld(); drawParts('w'); }
  else if (state === 'battle' && battle) { drawBattle(); drawParts('s'); }
  else if (state === 'victory') { drawVictory(dt); drawParts('s'); }
  else if (state === 'gameover') drawGameover(dt);
  ctx.restore();

  drawPaperOverlay();
  drawTransition();

  for (const k in pressed) pressed[k] = false;
}
requestAnimationFrame(frame);
