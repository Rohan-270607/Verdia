// The same crop plan as backend/plan.py, for when the server can't be reached. tests/test_plan.py checks they agree.
import { FACTORS, OK, grownIn } from './model.js';

const ORDER = ['kharif', 'rabi', 'summer'],
  PULSES = ['chickpea', 'pigeonpeas', 'mungbean', 'blackgram', 'lentil', 'mothbeans', 'kidneybeans'],
  NEARBY = { DL: 'HR', LD: 'KL' };
const gap = (a, b) => (((b - a) % 12) + 12) % 12,
  round1 = v => Math.round(v * 10) / 10,
  pulse = c => PULSES.includes(c);

const seasonsOf = ({ months, seasons }, crop, place) => ('trees' in months[crop] ? { trees: 1 } : seasons[place]?.[crop] || seasons.IN[crop]);
// sowing months in the crop's main season there
export function sowing(calendar, crop, state) {
  const place = NEARBY[state] || state,
    m = calendar.months[crop][Object.keys(seasonsOf(calendar, crop, place))[0]];
  return (m[place] || m['']).sow;
}

export function plan(model, states, calendar, { crop, state, ...soil }) {
  const { months, seasons, soil_ph } = calendar,
    place = NEARBY[state] || state;
  const when = (c, s) => months[c][s][place] || months[c][s][''];
  const mine = seasonsOf(calendar, crop, place);
  const after = season => {
    const harvest = when(crop, season).harvest,
      area = Object.entries(states[place].area),
      few = area.reduce((t, x) => t + x[1], 0) * 0.002,
      ready = harvest.length <= 3 ? harvest[0] : harvest[harvest.length >> 1];
    for (const i of [1, 2, 3]) {
      const s = ORDER[(ORDER.indexOf(season) + i) % 3],
        found = [];
      for (const [c, a] of area) {
        const share = c === crop || !(s in months[c]) || (a < few && !pulse(c)) ? 0 : seasons[place]?.[c]?.[s] || 0;
        if (share && (i === 3 || gap(ready, when(c, s).sow.at(-1)) <= 8)) found.push([round1(a * share), c]);
      }
      if (found.length) {
        found.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1));
        const total = found.reduce((t, f) => t + f[0], 0);
        const best = found.slice(0, 3),
          first = found.find(f => pulse(f[1]));
        if (first && !pulse(crop) && !best.includes(first)) best[2] = first;
        return { season: s, crops: best.map(([a, c]) => ({ crop_id: c, pulse: pulse(c), common: a / total >= 0.1 })) };
      }
    }
    return null;
  };
  const ranges = model.ranges[crop] || { ph: soil_ph[crop] };
  return {
    crop_id: crop,
    grown_in_state: grownIn(states, state, crop),
    records_from: place,
    seasons: Object.entries(mine).map(([season, share]) => ({
      season,
      share,
      ...when(crop, season),
      next: season === 'trees' ? null : after(season),
    })),
    soil: ['nitrogen', 'phosphorus', 'potassium', 'ph'].flatMap(factor => {
      const [field, , span] = FACTORS.find(f => f[1] === factor);
      if (!ranges[field]) return [];
      const [lo, hi] = ranges[field],
        x = soil[field],
        fit = 1 - Math.max(lo - x, x - hi, 0) / span;
      return [{ factor, fit: fit >= OK ? 'ok' : x < lo ? 'low' : 'high' }];
    }),
  };
}

// What farmers in the state sow this month, biggest crops first. If nothing, the next month that has something.
export function sowingIn(states, calendar, state, month) {
  const place = NEARBY[state] || state,
    area = Object.entries(states[place].area),
    least = area.reduce((t, x) => t + x[1], 0) * 0.01;
  for (let wait = 0; wait < 12; wait++) {
    const m = ((month - 1 + wait) % 12) + 1,
      found = [];
    for (const [c, a] of area)
      for (const [s, share] of Object.entries(calendar.seasons[place]?.[c] || {})) {
        const w = calendar.months[c][s];
        if (a * share >= least && (w[place] || w['']).sow.includes(m)) found.push([a * share, c]);
      }
    if (found.length) return { now: !wait, month: m, crops: [...new Set(found.sort((a, b) => b[0] - a[0]).map(f => f[1]))].slice(0, 3) };
  }
  return null;
}
