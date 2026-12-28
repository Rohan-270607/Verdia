// Verdia app. Four menus and a home screen around one 3D field. The crop plan starts with choosing a crop, and offers Best crops there too. Words are in text.js, answers come from api.js.
import { LANGS, RTL, T, PLACE_NAMES } from './text.js';
import { ask, askPlan, liveWeather, states as statesData, prepare } from './api.js';
import { speak, stop } from './speak.js';

const SOIL = [
  ['alluvial', '#75604a', 75, 40, 40, 7],
  ['red', '#9a5236', 60, 38, 36, 6.3],
  ['black', '#45403c', 60, 40, 45, 7.6],
  ['sandy', '#b3966c', 35, 30, 28, 6.9],
  ['laterite', '#7f4130', 60, 35, 35, 5.8],
]; // colour, then rough N, P, K, pH
const CROPS = [
  'rice',
  'wheat',
  'maize',
  'cotton',
  'mustard',
  'chickpea',
  'pigeonpeas',
  'mungbean',
  'blackgram',
  'lentil',
  'mothbeans',
  'kidneybeans',
  'barley',
  'jute',
  'tea',
  'coffee',
  'coconut',
  'banana',
  'mango',
  'papaya',
  'grapes',
  'pomegranate',
  'orange',
  'apple',
  'watermelon',
  'muskmelon',
]; // all 26 have a photo and a 3D field
// Starting values are rough examples of a main growing season, not measurements.
// id | landscape | crop | soil | rain | temp | humidity | season
const PLACES = `AP|coast|rice|alluvial|205|26|81|30
AR|himalaya|rice|alluvial|215|23|82|34
AS|green|tea|alluvial|210|26|82|50
BR|plains|maize|alluvial|95|25|65|55
CG|plateau|rice|red|215|26|82|40
GA|coast|rice|laterite|240|26|84|45
GJ|desert|cotton|black|85|28|62|85
HR|plains|wheat|alluvial|65|22|48|66
HP|himalaya|maize|alluvial|100|21|66|50
JH|plateau|rice|red|205|26|81|50
KA|plateau|maize|red|100|25|70|58
KL|coast|coconut|laterite|200|27|90|50
MP|plateau|wheat|black|65|23|42|86
MH|plateau|cotton|black|90|26|76|86
MN|green|rice|alluvial|200|23|81|52
ML|green|rice|laterite|245|22|84|34
MZ|green|rice|red|225|24|82|60
NL|green|rice|red|200|23|81|85
OD|delta|rice|alluvial|220|27|82|28
PB|plains|wheat|alluvial|65|21|46|92
RJ|desert|mustard|sandy|60|24|36|62
SK|himalaya|maize|alluvial|105|19|70|45
TN|coast|rice|red|200|26|81|32
TS|plateau|cotton|red|90|26|74|80
TR|green|rice|alluvial|215|26|82|28
UP|plains|wheat|alluvial|70|22|56|52
UK|himalaya|wheat|alluvial|80|18|48|80
WB|delta|rice|alluvial|235|27|83|16
*AN|coast|coconut|sandy|215|28|90|50
*CH|plains|wheat|alluvial|70|21|48|72
*DD|coast|rice|laterite|235|27|83|38
*DL|plains|wheat|alluvial|62|23|55|78
*JK|himalaya|rice|alluvial|100|21|62|70
*LA|cold|barley|sandy|63|12|25|84
*LD|delta|coconut|sandy|170|28|88|50
*PY|delta|rice|alluvial|205|26|82|40`
  .split('\n')
  .map(l => {
    const [i, land, crop, soil, ...n] = l.split('|'),
      id = i.replace('*', '');
    return { id, land, crop, soil, n: n.map(Number), ...Object.fromEntries(LANGS.map(([c]) => [c, PLACE_NAMES[c][id]])) };
  });
const REGION = {
  north: 'JK LA HP UK PB HR CH DL',
  west: 'RJ GJ MH GA DD',
  central: 'UP MP CG',
  east: 'BR JH OD WB',
  south: 'TN KL KA AP TS PY LD AN',
  northeast: 'AS AR ML MN MZ NL SK TR',
};
// id, min, max, step, unit, spectrum, words, word limits
const DIALS = [
  ['rain', 20, 300, 1, 'mm', ['#c79c62', '#bdb488', '#7fb0a2', '#3f88b8', '#22559a', '#1b2f5c'], 'level', 80, 160],
  ['temp', 5, 42, 0.5, '°C', ['#3b6fd1', '#4fb3d9', '#93d2a2', '#f2d15a', '#ee8a3a', '#cf3a2c'], 'heat', 18, 30],
  ['humidity', 20, 100, 1, '%', ['#e3cd9a', '#ccd8b2', '#97cdc3', '#4fabb6', '#246f8a'], 'level', 45, 70],
  ['growth', 0, 100, 1, '', ['#7a5a3a', '#a5d163', '#4f9a3a', '#2f7a32', '#b9b43c', '#e6ae2f'], 'stages', 30, 62, 88],
  ['nitrogen', 0, 140, 1, '', ['#e6d250', '#bccb45', '#80b13d', '#3f8c35', '#1c552a'], 'level', 40, 90],
  ['phosphorus', 0, 145, 1, '', ['#ead9c0', '#e3ac78', '#d07d45', '#a24d2c', '#6d2c20'], 'level', 30, 70],
  ['potassium', 0, 205, 1, '', ['#f6ebc8', '#ebcf74', '#d6a92c', '#9c7415', '#5e440c'], 'level', 35, 90],
  ['ph', 3.5, 9.5, 0.1, '', ['#d6452f', '#ef9a34', '#ead74c', '#5faf4c', '#2f86a8', '#1f4f86'], 'acid', 6.5, 7.5],
];
const VIEWS = ['home', 'farm', 'best', 'plan', 'field'],
  MAX_FARMS = 10;
const $ = i => document.getElementById(i),
  q = s => document.querySelector(s),
  all = s => document.querySelectorAll(s),
  esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`),
  find = id => PLACES.find(p => p.id == id),
  t = () => T[lang];
let lang = [...(navigator.languages || [])].map(l => l.split('-')[0]).find(l => T[l]) || 'en',
  field,
  view = 'home',
  dry = false, // comparing with failed rains
  allCrops = false,
  picked = false; // false until a first farm has been set up

// ---- farms: F is the open one ----
const soilValues = f => {
  if (!f.report) [f.nitrogen, f.phosphorus, f.potassium, f.ph] = SOIL.find(s => s[0] == f.soil).slice(2);
};
const fresh = state => {
  const p = find(state),
    f = { name: '', state, soil: p.soil, crop: p.crop, report: false };
  [f.rain, f.temp, f.humidity, f.growth] = p.n;
  soilValues(f);
  return f;
};
// saved farms are checked before use: anything odd falls back to the state's starting values
const clean = o => {
  if (!o || !find(o.state)) return null;
  const f = fresh(o.state);
  if (SOIL.some(s => s[0] == o.soil)) f.soil = o.soil;
  if (CROPS.includes(o.crop)) f.crop = o.crop;
  if (typeof o.name == 'string') f.name = o.name.slice(0, 40);
  f.report = o.report === true;
  for (const [k, min, max] of DIALS) if (Number.isFinite(o[k])) f[k] = Math.min(max, Math.max(min, o[k]));
  soilValues(f);
  return f;
};
let farms = [fresh('PB')],
  F = farms[0],
  liveFor = null; // the farm whose wheels were last set from live weather
const place = () => find(F.state);
// a farm without a name of its own is called after its state, numbered if there are several
const nameOf = f => {
  const same = farms.filter(o => !o.name && o.state == f.state);
  return f.name || find(f.state)[lang] + (same.length > 1 ? ' ' + (same.indexOf(f) + 1) : '');
};
const save = () => {
  try {
    localStorage.verdia3 = JSON.stringify(snapshot());
  } catch {}
};
const snapshot = () => ({ farms, at: farms.indexOf(F), lang, picked });

const img = n => `background-image:url(img/${n}.jpg)`,
  START = 210,
  SWEEP = 300;
const mix = (c, f) => {
  const x = Math.min(f, 0.9999) * (c.length - 1),
    i = x | 0,
    h = s => [1, 3, 5].map(k => parseInt(s.slice(k, k + 2), 16)),
    a = h(c[i]),
    b = h(c[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * (x - i)))})`;
};
const dryRain = () => Math.round(F.rain * 0.25);
// the board in the field: the logo above, the crop's name below in the farmer's own language
const logo = new Image();
logo.src = 'logo.svg';
let painted = '';
async function paintSign() {
  const name = t()[F.crop],
    c = document.createElement('canvas'),
    g = c.getContext('2d'),
    { fontFamily: face, fontWeight: heavy } = getComputedStyle($('ct')); // the lettering of the headings
  if (!field || painted == lang + name) return;
  painted = lang + name;
  await Promise.all([logo.decode(), document.fonts.load(`${heavy} 100px ${face}`, name)]).catch(() => {});
  if (painted != lang + name) return; // a newer name is on its way
  c.width = 1024;
  c.height = 716;
  g.fillStyle = '#ece6d3';
  g.fillRect(0, 0, 1024, 716);
  g.drawImage(logo, 162, 64, 700, (700 * logo.height) / logo.width);
  g.fillStyle = '#4f6130';
  g.fillRect(0, 370, 1024, 346);
  g.fillStyle = '#f7f4ea';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = 250;
  const font = () => (g.font = `${heavy} ${size}px ${face}`);
  for (font(); g.measureText(name).width > 900 && size > 60; font()) size -= 6;
  const m = g.measureText(name);
  g.fillText(name, 512, 543 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  g.fillStyle = '#0005';
  for (const [x, y] of [
    [150, 34],
    [874, 34],
    [150, 682],
    [874, 682],
  ])
    g.fillRect(x - 9, y - 9, 18, 18);
  field?.sign(c);
}

const send = () => {
  paintSign();
  field?.set({
    rain: dry && view == 'best' ? Math.min(dryRain(), 32) : F.rain,
    temp: F.temp,
    humidity: F.humidity,
    nitrogen: F.nitrogen,
    soil: F.soil,
    crop: F.crop,
    land: place().land,
    growth: F.growth / 100,
  });
};

// little plant in the middle of the season wheel, growing with it
const sprout = (f, c) => {
  const h = 8 + 26 * Math.min(1, f / 0.7),
    y = 38 - h,
    leaf = (at, s, k) =>
      f < at
        ? ''
        : `<path d="M20 ${38 - h * k}q${s * 11 * Math.min(1, (f - at) * 5)} ${-2} ${s * 13 * Math.min(1, (f - at) * 5)} ${-11 * Math.min(1, (f - at) * 5)}q${-s * 10 * Math.min(1, (f - at) * 5)} 0 ${-s * 13 * Math.min(1, (f - at) * 5)} ${11 * Math.min(1, (f - at) * 5)}" fill="${c}"/>`;
  return `<path d="M10 38.500h20" stroke="#7a5a3a" stroke-width="2.500" stroke-linecap="round"/><path d="M20 38V${y}" stroke="${c}" stroke-width="2.400" stroke-linecap="round"/>${leaf(0, 1, 0.45)}${leaf(0.12, -1, 0.6)}${leaf(0.34, 1, 0.8)}${f < 0.6 ? '' : [0, 1, 2, 3].map(i => `<ellipse cx="${20 + (i % 2 ? 2.6 : -2.6)}" cy="${y + i * 3.3}" rx="2.100" ry="2.900" fill="${c}" stroke="#fff" stroke-width=".6"/>`).join('')}`;
};
// one wheel per category
const wheels = DIALS.map((d, i) => {
  const [k, min, max, step, unit, cols, words, ...cuts] = d,
    grow = k == 'growth',
    el = grow ? $('growth') : document.createElement('div');
  el.innerHTML =
    (grow ? '' : '<h3></h3>') +
    `<div class="wheel" role="slider" tabindex="0"><div class="ring"></div><div class="read">${grow ? '<svg viewBox="0 0 40 40" aria-hidden="true"></svg>' : '<b></b><span></span>'}</div><div class="knob"></div></div><p></p>` +
    (grow ? '<span class="note" data-t="turn"></span>' : '');
  if (!grow) {
    el.className = 'dial';
    $(i < 3 ? 'weather' : 'tests').append(el);
  }
  const w = el.querySelector('.wheel'),
    word = el.querySelector('p'),
    name = el.querySelector('h3'),
    [ring, read, knob] = w.children;
  w.id = 'w-' + k;
  w.setAttribute('aria-valuemin', min);
  w.setAttribute('aria-valuemax', max);
  ring.style.background = `conic-gradient(from ${START}deg,${cols.map((c, j) => `${c} ${(j / (cols.length - 1)) * SWEEP}deg`)},#0000 ${SWEEP}deg)`;
  const put = f => {
    F[k] = +(Math.round((min + Math.min(1, Math.max(0, f)) * (max - min)) / step) * step).toFixed(1);
    if (k == 'temp' || k == 'humidity') liveFor = null; // turned by hand
    draw();
    send();
    save();
    if (i < 3) sky();
  };
  const draw = () => {
    const f = (F[k] - min) / (max - min),
      a = ((START + f * SWEEP) * Math.PI) / 180,
      say = t()[words][cuts.filter((c, j) => (grow || !j ? F[k] >= c : F[k] > c)).length];
    knob.style.cssText = `left:${50 + Math.sin(a) * 42.6}%;top:${50 - Math.cos(a) * 42.6}%;background:${mix(cols, f)}`;
    if (grow) read.firstChild.innerHTML = sprout(f, mix(cols, f));
    else {
      name.textContent = t()[k];
      read.firstChild.textContent = F[k];
      read.lastChild.textContent = unit;
    }
    word.textContent = say;
    w.setAttribute('aria-valuenow', F[k]);
    w.setAttribute('aria-valuetext', grow ? say : `${F[k]} ${unit}, ${say}`);
    w.setAttribute('aria-label', t()[k]);
  };
  let on = false,
    last = 0;
  const at = e => {
    const r = w.getBoundingClientRect(),
      x = e.clientX - r.left - r.width / 2,
      y = e.clientY - r.top - r.height / 2;
    let a = ((Math.atan2(x, -y) * 180) / Math.PI - START + 720) % 360;
    if (a > SWEEP) a = a > SWEEP + (360 - SWEEP) / 2 ? 0 : SWEEP;
    return a / SWEEP;
  };
  w.onpointerdown = e => {
    on = true;
    w.setPointerCapture(e.pointerId);
    put((last = at(e)));
  };
  w.onpointermove = e => {
    if (!on) return;
    const f = at(e);
    if (Math.abs(f - last) > 0.5) return;
    put((last = f));
  };
  w.onpointerup = w.onpointercancel = () => (on = false); // never jumps across the gap
  w.onkeydown = e => {
    const s = step / (max - min),
      f = (F[k] - min) / (max - min),
      g = { ArrowUp: f + s, ArrowRight: f + s, ArrowDown: f - s, ArrowLeft: f - s, PageUp: f + 0.1, PageDown: f - 0.1, Home: 0, End: 1 }[e.key];
    if (g != null) {
      e.preventDefault();
      put(g);
    }
  };
  return draw;
});

$('soil').innerHTML = SOIL.map(
  ([k, c]) => `<label><input type="radio" name="soil" id="s-${k}" value="${k}" style="--c:${c}"><span data-t="${k}"></span></label>`,
).join('');

// ---- crops ----
let grown = {}; // crops by state, from government records
const photo = (c, under = '', on) =>
  `<button data-crop="${c}"${on == null ? '' : ` aria-pressed="${on}"`}><span class="pic" style="${img(c)}"></span>${t()[c]}${under}</button>`;
// the state's usual look first, then its biggest crops by area
const common = () => [...new Set([place().crop, ...Object.keys(grown[F.state]?.area || {})])].filter(c => CROPS.includes(c)).slice(0, 3);
const others = () => [...common(), ...CROPS.filter(c => !common().includes(c))];
function crops() {
  const c = common(),
    l = allCrops ? others() : c.includes(F.crop) ? c : [...c.slice(0, 2), F.crop];
  $('crops').innerHTML = l.map(k => photo(k, '', k == F.crop)).join('');
  $('more').textContent = allCrops ? t().less : t().more;
}

// ---- live weather ----
const skies = {}; // by state: 'wait', 'none' or the answer
function sky() {
  const x = t(),
    s = skies[F.state];
  $('live').hidden = s == 'wait' || liveFor == F;
  $('sky').innerHTML =
    s == 'wait'
      ? `<p class="wait">${x.getting}</p>`
      : s == 'none'
        ? `<p class="note">${x.liveno}</p>`
        : !s
          ? ''
          : `${liveFor == F ? `<p class="done">${x.liveon}</p>` : ''}${rainStrip(s)}<p class="note">${x.wnote} (Open-Meteo.com)</p>`;
}
const rainStrip = s =>
  `<h3>${t().week}</h3><ol class="days">${s.days
    .map(d => {
      const drops = d.rain < 1 ? 0 : d.rain < 10 ? 1 : d.rain < 35 ? 2 : 3;
      return `<li><b>${+d.date.slice(8)}</b><svg viewBox="0 0 30 24" aria-hidden="true">${
        drops
          ? [...Array(drops)]
              .map(
                (_, i) =>
                  `<path transform="translate(${15 + (i - (drops - 1) / 2) * 9} 3)" d="M0 0c3 5 4.5 7.5 4.5 10.5a4.5 4.5 0 0 1-9 0C-4.5 7.5-3 5 0 0z" fill="#2f73a8"/>`,
              )
              .join('')
          : '<circle cx="15" cy="12" r="5.5" fill="#e0a21c"/><path d="M15 1.5v3M15 19.5v3M4.5 12h3M22.5 12h3M7.6 4.6l2.1 2.1M20.3 17.3l2.1 2.1M7.6 19.4l2.1-2.1M20.3 6.7l2.1-2.1" stroke="#e0a21c" stroke-width="1.8" stroke-linecap="round"/>'
      }</svg><span>${Math.round(d.rain)} mm</span></li>`;
    })
    .join('')}</ol>`;
$('live').onclick = async () => {
  const f = F,
    s = f.state;
  if (!skies[s]?.days) {
    skies[s] = 'wait';
    sky();
    try {
      skies[s] = await liveWeather(s);
    } catch {
      skies[s] = 'none';
    }
  }
  if (f == F && f.state == s && skies[s].days) {
    F.temp = skies[s].temperature;
    F.humidity = skies[s].humidity;
    liveFor = F;
    show();
  } else sky();
};

// ---- best crops: found holds the answers for the farm as it is now, with and without rain ----
const farm = (rain = F.rain) => ({
  n: F.nitrogen,
  p: F.phosphorus,
  k: F.potassium,
  ph: F.ph,
  temperature: F.temp,
  humidity: F.humidity,
  rainfall: rain,
  state: F.state,
});
let found = null,
  turn = 0;
async function look() {
  const mine = ++turn,
    key = JSON.stringify(farm());
  if (found?.key != key) found = { key };
  const now = found;
  if (now.wet && (!dry || now.dry)) return best();
  now.error = false;
  best();
  try {
    const [wet, failed] = await Promise.all([now.wet || ask(farm()), dry ? now.dry || ask(farm(dryRain())) : null]);
    now.wet = wet;
    if (failed) now.dry = failed;
  } catch {
    now.error = true;
  }
  if (mine == turn) best();
}
const RISK = { low: 0, medium: 1, high: 2 },
  verdict = r => {
    const x = t(),
      k = RISK[r.risk],
      m = Math.max(k, r.score >= 0.8 ? 0 : r.score >= 0.55 ? 1 : r.score >= 0.35 ? 2 : 3);
    return `<em class="r${k}">${x.match[m]}, ${x.risk[k]}</em>`;
  };
const card = (r, cls, why) =>
  `<button class="rec ${cls}" data-crop="${r.crop_id}"><span class="pic" style="${img(r.crop_id)}"></span><b>${t()[r.crop_id]}</b>${verdict(r)}${why.map(w => `<i>${w}</i>`).join('')}${cls == 'slim' ? '' : `<u>${t().seeplan}</u>`}</button>`;
const waiting = x => `<p class="wait">${x.finding}</p><div class="ghost big"></div><div class="ghost"></div><div class="ghost"></div>`;
function best() {
  if (view != 'best') return;
  const x = t(),
    f = found || {},
    { wet } = f,
    failed = dry && f.dry,
    ready = wet && (!dry || failed);
  $('retry').hidden = !f.error;
  $('whatif').hidden = !ready;
  $('whatif').textContent = dry ? x.restore : x.whatif;
  $('besttitle').textContent = dry ? x.whatif : x.best;
  $('list').setAttribute('aria-busy', !ready && !f.error);
  const lost = wet?.offline || failed?.offline ? `<p class="note lost">${x.offline}</p>` : '';
  if (f.error) $('list').innerHTML = `<p class="wait">${x.error}</p>`;
  else if (!ready) $('list').innerHTML = waiting(x);
  else if (failed)
    $('list').innerHTML =
      lost +
      `<div class="duel">${[
        [x.yours, F.rain, wet],
        [x.failed, dryRain(), failed],
      ]
        .map(
          ([title, mm, d], i) =>
            `<div class="${i ? 'dry' : ''}"><h3>${title}</h3><p>${x.rain}: ${mm} mm</p>${d.recommendations.map(r => card(r, 'slim', [])).join('')}</div>`,
        )
        .join('')}</div>`;
  else {
    const l = wet.recommendations,
      why = r => [
        ...r.reasons.map(o => `${x[o.factor]}: ${x.why[{ low: 0, ok: 1, high: 2 }[o.fit]]}`).slice(0, r == l[0] ? 3 : 1),
        ...(r.grown_in_state === true ? [x.isCommon] : []),
        `${x.sow}: <b>${spell(r.sow)}</b>`,
      ];
    $('list').innerHTML =
      lost +
      (l[0].score < 0.35 ? `<p class="wait">${x.weak}</p>` : '') +
      l.map((r, i) => card(r, i ? '' : 'top', why(r))).join('') +
      (wet.also_grown.length ? `<p class="also">${x.also}</p><div class="crops">${wet.also_grown.map(c => photo(c)).join('')}</div>` : '');
  }
}

// ---- crop plan ----
let planned = null,
  season = 0,
  planTurn = 0;
async function getPlan() {
  const ask4 = { crop: F.crop, state: F.state, n: F.nitrogen, p: F.phosphorus, k: F.potassium, ph: F.ph },
    key = JSON.stringify(ask4),
    mine = ++planTurn;
  if (planned?.key != key) {
    if (planned?.crop != F.crop || planned?.state != F.state) season = 0;
    planned = { key, crop: F.crop, state: F.state };
  }
  drawPlan();
  if (planned.data) return;
  const now = planned;
  now.error = false;
  try {
    now.data = await askPlan(ask4);
  } catch {
    now.error = true;
  }
  if (mine == planTurn) drawPlan();
}
// months as words: "June – July", or two spells, or all year
const spell = list => {
  const x = t();
  if (list.length == 12) return x.allyear;
  return x.month[list[0] - 1] + (list.length > 1 ? ' – ' + x.month[list.at(-1) - 1] : '');
};
const thisMonth = () => new Date().getMonth() + 1;
// the year as a wheel: sowing months are green on the outside, harvest months gold on the inside
function year(s) {
  const x = t(),
    now = thisMonth(),
    pt = (r, a) => [(130 + r * Math.sin(a)).toFixed(1), (130 - r * Math.cos(a)).toFixed(1)],
    slice = (m, r1, r2, c) => {
      const a = ((m - 1) * Math.PI) / 6 + 0.018,
        b = (m * Math.PI) / 6 - 0.018;
      return `<path d="M${pt(r1, a)}A${r1} ${r1} 0 0 1 ${pt(r1, b)}L${pt(r2, b)}A${r2} ${r2} 0 0 0 ${pt(r2, a)}z" fill="${c}"/>`;
    };
  let svg = '';
  for (let m = 1; m <= 12; m++) {
    const sow = s.sow.includes(m),
      [tx, ty] = pt(107, ((m - 0.5) * Math.PI) / 6);
    svg +=
      slice(m, 128, 87, sow ? '#4f6130' : '#efe2ba') +
      slice(m, 83, 71, s.harvest.includes(m) ? '#d9921a' : '#f7eecb') +
      `<text x="${tx}" y="${ty}" fill="${sow ? '#fffdf2' : '#5b3b22'}"${m == now ? ' font-weight="700"' : ''}>${x.mon[m - 1]}</text>`;
  }
  const a = ((now - 0.5) * Math.PI) / 6; // small pointer at this month
  svg += `<path d="M${pt(69, a)}L${pt(58, a - 0.1)}L${pt(58, a + 0.1)}z" fill="#2c2822"/>`;
  const open = s.sow.includes(now);
  return `<div class="year"><svg viewBox="0 0 260 260" aria-hidden="true">${svg}</svg><div><span>${open ? '' : x.nextsow}</span><b>${open ? x.sownow : x.month[s.sow[0] - 1]}</b></div></div>
<p class="when"><i style="background:#4f6130"></i>${x.sow}: <b>${spell(s.sow)}</b></p><p class="when"><i style="background:#d9921a"></i>${x.harvest}: <b>${spell(s.harvest)}</b></p>`;
}
const TIP = { nitrogen: 'n', phosphorus: 'p', potassium: 'k', ph: 'ph' },
  MARK = { low: 'M12 5v14M5 12h14', ok: 'M5 12.500l4.500 4.500L19 7.500', high: 'M5 12h14' };
function drawPlan() {
  if (view != 'plan') return;
  const x = t(),
    p = planned,
    d = p?.data;
  $('crop').querySelector('b').textContent = x[F.crop];
  $('crop').querySelector('.pic').style = img(F.crop);
  $('plan').setAttribute('aria-busy', !d && !p?.error);
  if (!d) {
    $('plan').innerHTML = p?.error ? `<p class="wait">${x.error}</p><button class="out" data-retry>${x.retry}</button>` : waiting(x);
    return;
  }
  const s = d.seasons[Math.min(season, d.seasons.length - 1)],
    n = s.next;
  $('plan').innerHTML =
    `${d.offline ? `<p class="note lost">${x.offline}</p>` : ''}${d.grown_in_state === false ? `<p class="note lost">${x.nothere}</p>` : ''}
<section><h2>${x.when}</h2>${
      d.seasons.length > 1
        ? `<div class="tabs">${d.seasons.map((o, i) => `<button data-season="${i}" aria-pressed="${o == s}">${x[o.season]}</button>`).join('')}</div>`
        : s.season == 'trees'
          ? ''
          : `<p class="note">${x[s.season]}</p>`
    }${year(s)}<p class="note">${x.plannote}</p></section>
<section><h2>${x.soiladvice}</h2>${d.soil
      .map(
        o =>
          `<div class="tip ${o.fit}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${MARK[o.fit]}"/></svg><p><b>${x[o.factor]}</b>${o.fit == 'ok' ? x.right : x[TIP[o.factor] + o.fit]}</p></div>`,
      )
      .join('')}<p class="note">${d.soil.length < 4 ? x.nosoil + ' ' : ''}${F.report ? '' : x.typical + ' ' + x.testsoil}</p></section>
<section><h2>${x.nextcrop}</h2>${
      s.season == 'trees'
        ? `<p class="note">${x.stays}</p>`
        : !n
          ? `<p class="note">${x.nonext}</p>`
          : `<p class="note">${x[n.season]}</p><div class="crops">${n.crops.map(c => photo(c.crop_id, c.pulse || c.common ? `<small>${c.pulse ? x.pulse : x.isCommon}</small>` : '')).join('')}</div>`
    }${d.records_from == F.state ? '' : `<p class="note">${x.recordsfrom}: ${find(d.records_from)[lang]}.</p>`}</section>`;
}

// ---- home: a verse, the painting and the four menus ----
const asked = {}; // when each thing was last asked for, so that a failure is not asked again at once
const again = k => !(asked[k] > Date.now() - 60000) && !!(asked[k] = Date.now());
// My farm also shows the coming week's rain. Asked for once the farmer stays on a state, not for each one passed on the way
let staying;
function weekAhead() {
  const state = F.state;
  clearTimeout(staying);
  if (view == 'farm' && !skies[state])
    staying = setTimeout(async () => {
      if (!again('sky' + state)) return;
      const s = await liveWeather(state).catch(() => null); // quietly: the button is still there to ask again
      if (!s || skies[state]?.days) return;
      skies[state] = s;
      sky();
    }, 1200);
}
function home() {
  const x = t();
  $('homename').textContent = x.verse;
  $('verseby').textContent = x.verseby;
  $('cards').innerHTML = VIEWS.slice(1)
    .map(v => `<button data-view="${v}"><b class="brush">${x['m' + v]}</b></button>`)
    .join('');
}
// ---- full-screen choices: language, farms, region, state, crop ----
let step = 'lang',
  region = null,
  adding = false,
  from = null, // the button to go back to
  naming = -1,
  sure = -1;
const TITLE = { lang: 'language', farms: 'farms', region: 'where', state: 'which', crop: 'pick' };
function choose() {
  const x = t();
  $('ct').textContent = x[TITLE[step]];
  for (const [i, s] of [
    ['langs', 'lang'],
    ['farms', 'farms'],
    ['regions', 'region'],
    ['states', 'state'],
    ['allcrops', 'crop'],
  ])
    $(i).hidden = step != s;
  $('suggest').hidden = step != 'crop';
  $('close').textContent = step == 'state' ? x.regionsBack : x.close;
  $('close').hidden = step != 'state' && !picked;
  if (step == 'lang')
    $('langs').innerHTML = LANGS.map(
      ([c, own, en]) => `<button data-l="${c}" aria-pressed="${c == lang}"><b lang="${c}">${own}</b><span lang="en">${en}</span></button>`,
    ).join('');
  else if (step == 'farms')
    $('farms').innerHTML =
      farms
        .map((f, i) => {
          const n = esc(nameOf(f));
          return `<div class="plot"><button data-farm="${i}" aria-pressed="${f == F}"><span class="pic" style="${img(f.crop)}"></span><span><b>${n}</b>${x[f.crop]}, ${find(f.state)[lang]}</span></button>${
            naming == i
              ? `<div class="name"><input id="fname" maxlength="40" value="${esc(f.name)}" placeholder="${n}" aria-label="${x.fname}"><button data-save="${i}">${x.save}</button></div>`
              : `<div><button class="link" data-name="${i}" aria-label="${x.rename}: ${n}">${x.rename}</button>${farms.length > 1 ? `<button class="link${sure == i ? ' sure' : ''}" data-drop="${i}" aria-label="${x.remove}: ${n}">${x.remove}</button>` : ''}</div>`
          }</div>`;
        })
        .join('') +
      (farms.length < MAX_FARMS
        ? `<button class="add" data-add><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>${x.addfarm}</button>`
        : '');
  else if (step == 'state')
    $('states').innerHTML = REGION[region]
      .split(' ')
      .map(find)
      .map(p => `<button data-id="${p.id}"><span class="pic" style="${img(p.crop)}"></span>${p[lang]}</button>`)
      .join('');
  else if (step == 'crop')
    $('allcrops').innerHTML = others()
      .map(c => photo(c, '', c == F.crop))
      .join('');
  else
    $('regions').innerHTML = Object.entries(REGION)
      .map(
        ([k, v]) =>
          `<button data-r="${k}" style="${img('region-' + k)}"><div><b>${x.regions[k]}</b><span>${v
            .split(' ')
            .map(i => find(i)[lang])
            .join(lang == 'ur' ? '، ' : ', ')}</span></div></button>`,
      )
      .join('');
}
function go(s) {
  step = s;
  naming = sure = -1;
  choose();
  $('choose').scrollTop = 0;
  $('ct').focus();
}
function open(s) {
  quiet();
  from = document.activeElement;
  $('choose').hidden = false;
  q('main').inert = q('aside').inert = $('menu').inert = $('brand').inert = true;
  go(s);
}
function shut() {
  $('choose').hidden = true;
  q('main').inert = q('aside').inert = $('menu').inert = $('brand').inert = false;
  adding = false;
  from?.focus?.();
}
const back = () => {
  if (step == 'state') go('region');
  else if (step == 'region' && adding && picked) {
    adding = false;
    go('farms');
  } else if (step == 'crop' && history.state?.pick) history.back();
  else if (picked) shut();
};
// the crop plan opens by asking which crop. The browser's Back button closes the question again
function pickCrop() {
  if (!$('choose').hidden) return;
  if (view != 'plan')
    try {
      history.pushState({ v: view, pick: true }, '');
    } catch {}
  open('crop');
}
// a chosen crop opens its plan
function planFor(c) {
  if (isUp()) {
    field.home();
    setUp(false);
  }
  setCrop(c);
  visit('plan');
  q('[data-page=plan]').scrollTop = 0;
  scrollTo(0, 0);
  $('crop').focus({ preventScroll: true });
}

// ---- drawing the open menu ----
function show(now = true) {
  const x = t();
  document.documentElement.lang = lang;
  document.documentElement.dir = RTL.includes(lang) ? 'rtl' : 'ltr';
  document.body.dataset.view = view;
  document.title = 'Verdia: ' + (view == 'home' ? x.home : x['m' + view]);
  q('#lang span').textContent = LANGS.find(l => l[0] == lang)[1];
  $('lang').setAttribute('aria-label', x.language + ': ' + q('#lang span').textContent);
  all('[data-t]').forEach(e => (e.textContent = x[e.dataset.t]));
  liftButton();
  all('#menu button').forEach(b => (b.dataset.view == view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  all('.page').forEach(p => (p.hidden = p.dataset.page != view));
  $('go').hidden = view != 'farm';
  if (view != 'best') $('whatif').hidden = true;
  sayButton();
  const n = nameOf(F);
  q('#mine b').textContent = n;
  q('#mine .pic').style = img(F.crop);
  q('#mine small').textContent = F.name ? place()[lang] : '';
  $('view').setAttribute('aria-label', n + ', ' + x[F.crop]);
  all('#walk button').forEach((b, i) => b.setAttribute('aria-label', x.walk[i]));
  $('s-' + F.soil).checked = true;
  wheels.forEach(d => d());
  crops();
  $('tests').hidden = !F.report;
  $('report').setAttribute('aria-expanded', F.report);
  sky();
  weekAhead();
  if (view == 'home') home();
  if (view == 'best') look();
  if (view == 'plan') getPlan();
  if (!$('choose').hidden) choose();
  if (now) send();
  readyMap();
  save();
}
function visit(v, remember = true) {
  if (!VIEWS.includes(v)) return;
  quiet();
  const moved = v != view;
  view = v;
  if (v != 'best') dry = false;
  if (moved && isUp()) setUp(false);
  show();
  if (!moved) return;
  field?.home();
  q(`[data-page=${v}]`).scrollTop = 0;
  scrollTo(0, 0);
  if (remember)
    try {
      history.pushState({ v }, '');
    } catch {}
}
addEventListener('popstate', e => {
  if (!$('choose').hidden && picked) shut();
  visit(e.state?.v || 'home', false);
  if (e.state?.pick) open('crop');
});
// short fade while a new landscape or crop is built
let job = 0;
function swap() {
  show(false);
  const j = ++job;
  $('veil').classList.add('on');
  setTimeout(() => {
    if (j != job) return;
    send();
    field?.snap();
    requestAnimationFrame(() => requestAnimationFrame(() => $('veil').classList.remove('on')));
  }, 300);
}
const setCrop = c => {
  if (isUp()) {
    // chosen from the list while on the map: fly down into that crop
    const p = field.spots().find(p => p.crop == c);
    if (p) return land(p);
    field.home();
    setUp(false);
  }
  if (c == F.crop) return show();
  F.crop = c;
  swap();
};

// ---- read aloud ----
let talking = false,
  told = 0;
const sayButton = () => {
  const x = t();
  $('say').setAttribute('aria-pressed', talking);
  q('#say span').textContent = talking ? x.stop : x.listen;
  $('say').setAttribute('aria-label', q('#say span').textContent);
};
function quiet() {
  if (talking) stop();
  talking = false;
  sayButton();
}
// what is on the screen, as short lines
function lines() {
  const x = t(),
    words = e => (e.innerText || '').trim().replace(/([:.।۔?…])?\s*\n\s*/g, (_, end) => (end ? end + ' ' : ', ')),
    pick = s => [...all(s)].filter(e => e.offsetParent).map(words);
  if (!$('choose').hidden) return [words($('ct')), ...pick('#suggest, #regions b, #states button, #langs b, #farms b, #allcrops button')];
  if (view == 'home') return [...pick('#top .line'), ...pick('#cards button')];
  if (view == 'farm')
    return [
      nameOf(F),
      `${x.soilq}: ${x[F.soil]}`,
      ...['rain', 'temp', 'humidity'].map(k => `${x[k]}: ${$('w-' + k).getAttribute('aria-valuetext')}`),
      ...pick('#sky .done, #sky .note'),
    ];
  if (view == 'field') return [`${x[F.crop]}: ${$('w-growth').getAttribute('aria-valuetext')}`, ...pick('#field-note')];
  if (view == 'best') return [words($('besttitle')), ...pick('#list > p, #list .duel h3, #list .rec, #list > .crops button')];
  return [x[F.crop], ...pick('#plan h2, #plan .year div, #plan p, #plan .crops button')];
}
function tell(text) {
  $('tell').textContent = text;
  $('tell').hidden = false;
  clearTimeout(told);
  told = setTimeout(() => ($('tell').hidden = true), 5000);
}
$('say').onclick = async () => {
  if (talking) return quiet();
  talking = true;
  sayButton();
  const heard = await speak(lines().filter(Boolean), lang);
  if (!heard) tell(t().novoice);
  if (heard || talking) {
    talking = false;
    sayButton();
  }
};

// ---- taps ----
const tap = e => e.target.closest('button');
$('brand').onclick =
  $('menu').onclick =
  $('cards').onclick =
    e => {
      const v = tap(e)?.dataset.view;
      if (v == 'plan') pickCrop();
      else if (v) visit(v);
    };
$('mine').onclick = () => open('farms');
$('where').onclick = () => open('region');
$('crop').onclick = () => open('crop');
$('lang').onclick = () => ($('choose').hidden ? open('lang') : picked ? shut() : go('lang'));
$('langs').onclick = e => {
  const l = tap(e)?.dataset.l;
  if (!l) return;
  lang = l;
  if (picked) shut();
  else {
    adding = false;
    go('region');
  }
  show(false);
};
$('farms').onclick = e => {
  const d = tap(e)?.dataset;
  if (!d) return;
  if ('add' in d) {
    adding = true;
    go('region');
  } else if (d.farm) {
    F = farms[d.farm];
    shut();
    swap();
  } else if (d.name) {
    naming = +d.name;
    choose();
    $('fname').focus();
  } else if (d.save) rename();
  else if (d.drop && sure != d.drop) {
    sure = +d.drop; // asks again by turning red
    choose();
    q(`[data-drop="${sure}"]`).focus();
  } else if (d.drop) {
    const [gone] = farms.splice(sure, 1);
    sure = -1;
    if (gone == F) {
      F = farms[0];
      swap();
    } else show(false);
    $('ct').focus();
  }
};
const rename = () => {
  farms[naming].name = $('fname').value.replace(/\s+/g, ' ').trim();
  const i = naming;
  naming = -1;
  show(false);
  q(`[data-name="${i}"]`).focus();
};
$('farms').onkeydown = e => {
  if (e.target.id == 'fname' && e.key == 'Enter') rename();
};
$('regions').onclick = e => {
  const r = tap(e)?.dataset.r;
  if (r) {
    region = r;
    go('state');
  }
};
$('states').onclick = e => {
  const id = tap(e)?.dataset.id;
  if (!id) return;
  const f = fresh(id);
  if (adding) farms.push(f);
  else {
    f.name = F.name;
    farms[farms.indexOf(F)] = f;
  }
  F = f;
  liveFor = null;
  picked = true;
  allCrops = false;
  shut();
  swap();
};
$('allcrops').onclick = e => {
  const c = tap(e)?.dataset.crop;
  if (c) {
    shut();
    planFor(c);
  }
};
$('suggest').onclick = () => {
  shut();
  visit('best');
  $('besttitle').focus({ preventScroll: true });
};
$('close').onclick = back;
$('choose').addEventListener('keydown', e => {
  if (e.key == 'Escape') back();
});
$('crops').onclick = e => {
  const c = tap(e)?.dataset.crop;
  if (c) {
    setCrop(c);
    q(`#crops [data-crop=${c}]`)?.focus();
  }
};
// a crop card anywhere else opens that crop's plan
$('list').onclick =
  $('plan').onclick =
    e => {
      const d = tap(e)?.dataset;
      if (d?.crop) planFor(d.crop);
      else if (d?.season) {
        season = +d.season;
        drawPlan();
        q(`[data-season="${season}"]`).focus();
      } else if (d && 'retry' in d) getPlan();
    };
$('more').onclick = () => {
  allCrops = !allCrops;
  show(false);
};
$('report').onclick = () => {
  F.report = !F.report;
  soilValues(F);
  show();
};
$('soil').onchange = e => {
  F.soil = e.target.value;
  soilValues(F);
  show();
};
// ---- the map: up over the fields, and down into the one you tap ----
const NEAR = { DL: 'HR', LD: 'KL' }, // no records of their own: use the state next to them
  signs = new Map(); // names shown over the plots
const isUp = () => document.body.classList.contains('up');
function liftButton() {
  const x = t(),
    up = isUp();
  q('#lift span').textContent = up ? x.below : x.above;
  $('hint').textContent = up ? x.tapfield : x.hint;
}
function setUp(on) {
  document.body.classList.toggle('up', on);
  if (!on) {
    signs.forEach(b => b.remove());
    signs.clear();
  }
  liftButton();
}
// real crops of this state with the land under them, biggest first
const landUse = () =>
  Object.entries(grown[NEAR[F.state] || F.state]?.area || {})
    .filter(([c, a]) => a > 0 && CROPS.includes(c))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
let early = 0;
// made ready while you look around on the ground
const readyMap = () => {
  clearTimeout(early);
  if (view == 'field' && field) early = setTimeout(() => view == 'field' && !isUp() && field.prepare(landUse()).catch(() => {}), 1800);
};
function goUp() {
  if (!field || field.flying == 'land') return;
  const crops = landUse();
  for (const [c] of crops) if (c != 'coconut') new Image().src = `photos/${c}.webp`; // so that landing is quick
  setUp(true);
  $('hint').classList.remove('off');
  field.fly(crops, land);
  requestAnimationFrame(names);
}
function land(plot) {
  if (!isUp()) return;
  $('hint').classList.add('off');
  signs.forEach(b => b.classList.add('gone'));
  field.land(plot, async () => {
    // the last picture of the flight stays on top while the new field is made ready
    const from = $('view'),
      top = $('fly');
    top.width = from.width >> 1;
    top.height = from.height >> 1;
    top.getContext('2d').drawImage(from, 0, 0, top.width, top.height);
    top.className = 'on';
    F.crop = plot.crop;
    setUp(false);
    show(false);
    send();
    field.snap();
    field.arrive();
    const still = isUp() ? null : field.ready;
    await Promise.race([still, new Promise(r => setTimeout(r, 4000))]);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
    top.className = 'out';
    setTimeout(() => (top.className = ''), 950);
    $('view').focus({ preventScroll: true });
  });
}
// how much room a name takes, measured once
const sizes = {};
function signSize(name) {
  if (!sizes[name]) {
    const b = document.createElement('button');
    b.textContent = name;
    b.style.visibility = 'hidden';
    $('plots').append(b);
    if (b.offsetWidth) sizes[name] = [b.offsetWidth, b.offsetHeight];
    b.remove();
  }
  return sizes[name] || [120, 32];
}
// keeps the names over their plots: nearest first, never on top of each other
function names() {
  if (!isUp() || field.flying == 'land') return;
  requestAnimationFrame(names);
  const all = field.spots(),
    w = $('view').clientWidth,
    h = $('view').clientHeight,
    small = w < 600,
    put = [];
  all.sort((a, b) => signs.has(b.id) - signs.has(a.id) || a.far - b.far);
  for (const p of all) {
    if (put.length >= (small ? 7 : 13)) break;
    const [wide, tall] = signSize(t()[p.crop]);
    if (p.sx < wide / 2 + 6 || p.sx > w - wide / 2 - 6 || p.sy < 74 || p.sy > h - 70) continue;
    const near = o => Math.abs(o.sx - p.sx) < (o.wide + wide) / 2 + 6 && Math.abs(o.sy - p.sy) < tall + 10,
      again = o => o.crop == p.crop && Math.hypot(o.sx - p.sx, o.sy - p.sy) < (small ? 170 : 290);
    if (put.some(o => near(o) || again(o))) continue;
    put.push({ ...p, wide });
  }
  for (const [id, b] of signs)
    if (!put.some(p => p.id == id)) {
      b.remove();
      signs.delete(id);
    }
  for (const p of put) {
    let b = signs.get(p.id);
    if (!b) {
      b = document.createElement('button');
      b.onclick = () => land(p);
      $('plots').append(b);
      signs.set(p.id, b);
    }
    const n = t()[p.crop];
    if (b.textContent != n) b.textContent = n;
    b.style.transform = `translate(${p.sx.toFixed(1)}px,${(p.sy - 8).toFixed(1)}px) translate(-50%,-100%)`;
  }
}
$('lift').onclick = () => {
  if (isUp()) {
    if (field.flying != 'up') return;
    field.down();
    setUp(false);
    $('hint').classList.add('off');
  } else goUp();
};
// hold an arrow to keep moving, tap it for one step
{
  let t0 = 0,
    held = null;
  const seen = () => $('hint').classList.add('off'),
    end = () => {
      if (!held) return;
      field?.drive(0, 0);
      if (performance.now() - t0 < 220) field?.nudge(...held);
      held = null;
    };
  $('walk').onpointerdown = e => {
    const b = tap(e);
    if (!b) return;
    b.setPointerCapture(e.pointerId);
    held = [+b.dataset.go, +b.dataset.turn];
    t0 = performance.now();
    field?.drive(...held);
    seen();
  };
  $('walk').onpointerup = $('walk').onpointercancel = end;
  $('walk').oncontextmenu = e => e.preventDefault();
  $('walk').onclick = e => {
    const b = tap(e);
    if (b && e.detail === 0) {
      field?.nudge(+b.dataset.go, +b.dataset.turn);
      seen();
    }
  };
  $('view').addEventListener('pointerdown', seen);
  $('view').addEventListener('wheel', seen, { passive: true });
  $('view').addEventListener('keydown', seen);
}
$('go').onclick = () => {
  visit('best');
  $('besttitle').focus();
};
$('seefield').onclick = () => visit('field');
$('whatif').onclick = () => {
  quiet();
  dry = !dry;
  show();
  q('[data-page=best]').scrollTop = 0;
  scrollTo(0, 0);
  $('besttitle').focus();
};
$('retry').onclick = () => {
  found = null;
  look();
};

// ---- start ----
const hot = window.claude?.hot;
hot?.snapshot(snapshot);
async function start(d) {
  try {
    d = d?.picked ? d : JSON.parse(localStorage.verdia3 || 'null');
  } catch {}
  const kept = Array.isArray(d?.farms) ? d.farms.slice(0, MAX_FARMS).map(clean).filter(Boolean) : [];
  if (T[d?.lang]) lang = d.lang;
  if (d?.picked === true && kept.length) {
    farms = kept;
    F = farms[d.at] || farms[0];
    picked = true;
  }
  try {
    grown = await statesData;
  } catch {}
  show();
  if (!picked) open('lang');
  try {
    const { createField } = await import('./field.js');
    await new Promise(r => setTimeout(r, 30));
    field = createField($('view'), { still: location.hash == '#still' });
    window.__f = field;
    send();
    field.snap();
    // the field shows once its photos are in. The menus work all the while
    await field.ready;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        $('msg').classList.add('off');
        document.body.classList.add('open');
      }),
    );
  } catch (e) {
    console.error(e);
    document.body.classList.add('open');
    q('#msg span').removeAttribute('data-t');
    q('#msg span').textContent = t().fail;
  }
  prepare();
}
hot?.ready ? hot.ready(start) : start(hot?.data);
