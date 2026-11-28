// Browser entry: canvas, input, fixed-tick loop, control panel, i18n.
import { Scene, W, H, TICK } from './scene.js';
import { DEFAULT_PARAMS } from './liquid.js';

const I18N = {
  ja: {
    title: 'ピクセルアート・ポーションの液体スロッシュ',
    lead: '瓶をドラッグして揺らしてみよう。瓶は回転せず、決まったマスクの中で「どのピクセルが液体か」だけが変わります。',
    hint: 'ドラッグで持ち上げ・揺らす／離すと棚に着地／Space：棚を叩く／D：デバッグ',
    sim: 'シミュレーション',
    enabled: 'スロッシュ有効',
    flatZone: 'フラットゾーン（微小な揺れを平らに描く）',
    leanVel: '速度から傾ける（よくある間違い）',
    slow: 'スローモーション ×0.25',
    debug: 'デバッグ表示',
    bands: 'シェーディング帯を色分け',
    line: 'マスクと解析的な液面ラインを表示',
    springs: 'バネ',
    tiltHz: '傾きバネ 周波数 (Hz)',
    tiltDamp: '傾きバネ 減衰比 ζ',
    bobHz: '上下バネ 周波数 (Hz)',
    bobDamp: '上下バネ 減衰比 ζ',
    leanAccel: '45°相当の加速度 (px/s²)',
    fill: '選択中の瓶の充填率',
    knock: '棚を叩く',
    test: 'テスト軌道を再生',
    reset: 'パラメータを戻す',
    readout: '選択中の瓶',
    angle: '傾き',
    bob: '上下',
    pixels: '液体ピクセル',
    scope: '傾き（橙）と上下（青）の時間変化',
    legend: '帯の色：灰=本体　青=暗い帯　黄=明るい帯　赤=液面ライン　緑=奥の面　白=泡',
    repo: 'ソースと技術解説（GitHub）',
    credit: '元ネタ：SpriteCook ブログ「Pixel art potion liquid slosh」',
  },
  en: {
    title: 'Pixel-Art Potion Liquid Slosh',
    lead: 'Drag a bottle and shake it. The bottle never rotates — only which pixels inside a fixed mask count as liquid changes.',
    hint: 'Drag to lift & shake / release to land on a shelf / Space: knock the shelf / D: debug',
    sim: 'Simulation',
    enabled: 'Slosh enabled',
    flatZone: 'Flat zone (draw tiny motion flat)',
    leanVel: 'Lean from velocity (common mistake)',
    slow: 'Slow motion ×0.25',
    debug: 'Debug view',
    bands: 'Colour-code shading bands',
    line: 'Show mask & analytic surface line',
    springs: 'Springs',
    tiltHz: 'Lean spring frequency (Hz)',
    tiltDamp: 'Lean spring damping ζ',
    bobHz: 'Bounce spring frequency (Hz)',
    bobDamp: 'Bounce spring damping ζ',
    leanAccel: 'Accel for 1 rad target (px/s²)',
    fill: 'Fill of selected bottle',
    knock: 'Knock the shelf',
    test: 'Play test path',
    reset: 'Reset params',
    readout: 'Selected bottle',
    angle: 'Lean',
    bob: 'Bounce',
    pixels: 'Liquid pixels',
    scope: 'Lean (orange) and bounce (blue) over time',
    legend: 'Bands: grey=body  blue=dark  yellow=light  red=surface  green=back face  white=bubble',
    repo: 'Source & technical write-up (GitHub)',
    credit: 'Based on the SpriteCook blog post “Pixel art potion liquid slosh”',
  },
};

let lang = new URLSearchParams(location.search).get('lang') || localStorage.getItem('slosh-lang') || 'ja';
if (!I18N[lang]) lang = 'ja';

function applyLang() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = I18N[lang][el.dataset.i18n];
  document.getElementById('lang').textContent = lang === 'ja' ? 'English' : '日本語';
  document.title = I18N[lang].title;
}

const params = { ...DEFAULT_PARAMS };
const scene = new Scene({ params });
const canvas = document.getElementById('game');
canvas.width = W;
canvas.height = H;
const ctx = canvas.getContext('2d');
const img = ctx.createImageData(W, H);
let slow = false;

// ---------- layout: integer scale when possible
function fit() {
  const box = document.getElementById('stage');
  const avail = box.clientWidth;
  const s = avail >= W ? Math.floor(avail / W) : avail / W;
  canvas.style.width = `${W * s}px`;
  canvas.style.height = `${H * s}px`;
}
addEventListener('resize', fit);

// ---------- input
const toArt = (e) => {
  const r = canvas.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
};
canvas.addEventListener('pointerdown', (e) => {
  const [x, y] = toArt(e);
  const p = scene.pick(x, y);
  if (p && p.state === 'rest') {
    scene.grab(p, x, y);
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('grabbing');
    syncFill();
  }
});
canvas.addEventListener('pointermove', (e) => {
  const [x, y] = toArt(e);
  if (scene.held) scene.drag(x, y);
  else canvas.classList.toggle('hover', !!scene.pick(x, y));
});
const up = () => {
  scene.release();
  canvas.classList.remove('grabbing');
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); scene.knock(); }
  if (e.code === 'KeyD') {
    scene.debugBands = !scene.debugBands;
    scene.debugLine = scene.debugBands;
    syncChecks();
  }
});

// ---------- panel
const $ = (id) => document.getElementById(id);
const checks = {
  enabled: () => params.enabled,
  flatZone: () => params.flatZone,
  leanVel: () => params.leanFrom === 'velocity',
  slow: () => slow,
  bands: () => scene.debugBands,
  line: () => scene.debugLine,
};
function syncChecks() {
  for (const k in checks) $(`c-${k}`).checked = checks[k]();
  $('legend').hidden = !scene.debugBands;
}
$('c-enabled').onchange = (e) => (params.enabled = e.target.checked);
$('c-flatZone').onchange = (e) => (params.flatZone = e.target.checked);
$('c-leanVel').onchange = (e) => (params.leanFrom = e.target.checked ? 'velocity' : 'accel');
$('c-slow').onchange = (e) => (slow = e.target.checked);
$('c-bands').onchange = (e) => { scene.debugBands = e.target.checked; syncChecks(); };
$('c-line').onchange = (e) => (scene.debugLine = e.target.checked);

const sliders = ['tiltHz', 'tiltDamp', 'bobHz', 'bobDamp', 'leanAccel'];
function syncSliders() {
  for (const k of sliders) {
    $(`s-${k}`).value = params[k];
    $(`v-${k}`).textContent = +(+params[k]).toFixed(2);
  }
}
for (const k of sliders) {
  $(`s-${k}`).oninput = (e) => {
    params[k] = +e.target.value;
    $(`v-${k}`).textContent = +(+params[k]).toFixed(2);
  };
}
function syncFill() {
  $('s-fill').value = scene.selected.liquid.fill;
  $('v-fill').textContent = `${Math.round(scene.selected.liquid.fill * 100)}%`;
}
$('s-fill').oninput = (e) => {
  scene.selected.liquid.setFill(+e.target.value);
  syncFill();
};
$('b-knock').onclick = () => scene.knock();
$('b-test').onclick = () => scene.playTestPath();
$('b-reset').onclick = () => {
  Object.assign(params, DEFAULT_PARAMS);
  syncSliders();
  syncChecks();
};
$('lang').onclick = () => {
  lang = lang === 'ja' ? 'en' : 'ja';
  localStorage.setItem('slosh-lang', lang);
  applyLang();
};

// ---------- scope
const scope = $('scope');
const sctx = scope.getContext('2d');
const hist = [];
function drawScope() {
  const w = scope.width, h = scope.height;
  sctx.fillStyle = '#120c18';
  sctx.fillRect(0, 0, w, h);
  sctx.strokeStyle = '#2c2238';
  sctx.beginPath();
  sctx.moveTo(0, h / 2);
  sctx.lineTo(w, h / 2);
  sctx.stroke();
  const plot = (key, color, scale) => {
    sctx.strokeStyle = color;
    sctx.lineWidth = 2;
    sctx.beginPath();
    hist.forEach((v, i) => {
      const x = (i / 240) * w, y = h / 2 - v[key] * scale;
      i ? sctx.lineTo(x, y) : sctx.moveTo(x, y);
    });
    sctx.stroke();
  };
  plot('a', '#ffa040', (h / 2 - 4) / 50);
  plot('b', '#60b8ff', (h / 2 - 4) / 4);
}

function readout() {
  const p = scene.selected, lq = p.liquid;
  $('r-name').textContent = p.def.name[lang];
  $('r-angle').textContent = `${((lq.angle * 180) / Math.PI).toFixed(1)}°`;
  $('r-bob').textContent = `${lq.bob.toFixed(2)} px`;
  $('r-pixels').textContent = `${lq.filled} / ${lq.amount}（mask ${lq.n}）`.replace('（', lang === 'ja' ? '（' : ' (').replace('）', lang === 'ja' ? '）' : ')');
}

// ---------- loop
let acc = 0, last = performance.now(), sel = null;
function frame(now) {
  acc += Math.min(0.1, (now - last) / 1000) * (slow ? 0.25 : 1);
  last = now;
  while (acc >= TICK) {
    scene.update(TICK);
    acc -= TICK;
    const lq = scene.selected.liquid;
    hist.push({ a: (lq.angle * 180) / Math.PI, b: lq.bob });
    if (hist.length > 240) hist.shift();
  }
  if (sel !== scene.selected) { sel = scene.selected; syncFill(); }
  img.data.set(scene.render().data);
  ctx.putImageData(img, 0, 0);
  readout();
  drawScope();
  requestAnimationFrame(frame);
}

applyLang();
syncChecks();
syncSliders();
syncFill();
fit();
requestAnimationFrame(frame);
