// The same scoring as backend/model.py, for when the server can't be reached. tests/test_model.py checks they agree.
export const FACTORS = [
  ['n', 'nitrogen', 80, true],
  ['p', 'phosphorus', 60, true],
  ['k', 'potassium', 60, true],
  ['temperature', 'temp', 11, false],
  ['humidity', 'humidity', 32, false],
  ['ph', 'ph', 1.9, false],
  ['rainfall', 'rain', 75, false],
];
export const OK = 0.85;
const LOCAL = { true: 1, null: 0.9, false: 0.65 };
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0),
  round3 = v => Math.round(v * 1000) / 1000;

function reasons(checks) {
  const bad = checks
    .filter(c => c.fit !== 'ok' && (!c.fixable || c.score < 0.6))
    .sort((a, b) => a.fixable - b.fixable || a.score - b.score || order(a.factor, b.factor))
    .slice(0, 2);
  const good = checks
    .filter(c => c.fit === 'ok' && !c.fixable)
    .sort((a, b) => a.centre - b.centre || order(a.factor, b.factor))
    .slice(0, Math.max(1, 3 - bad.length));
  return [...bad, ...good].slice(0, 3).map(c => ({ factor: c.factor, fit: c.fit }));
}
export const grownIn = (states, state, crop) => {
  const s = states[state];
  return !s ? null : crop in s.area ? true : s.absent.includes(crop) ? false : null;
};

export function recommend(model, states, farm, count = 3) {
  const x = FACTORS.map(f => farm[f[0]]),
    total = new Array(model.classes.length).fill(0);
  for (const tree of model.trees) {
    let node = tree[0];
    while (node.length && !Array.isArray(node[0])) node = tree[x[node[0]] <= node[1] ? node[2] : node[3]];
    for (const [c, p] of node) total[c] += p;
  }
  const probs = total.map(t => t / model.trees.length),
    top = Math.max(...probs) || 1;
  const all = model.classes
    .map((crop, i) => {
      let product = 1,
        worst = 1;
      const checks = FACTORS.map(([field, factor, span, fixable], j) => {
        const [lo, hi] = model.ranges[crop][field],
          score = Math.max(0, 1 - Math.max(lo - x[j], x[j] - hi, 0) / span);
        product *= fixable ? 0.5 + 0.5 * score : score;
        if (!fixable) worst = Math.min(worst, score);
        return {
          factor,
          fixable,
          score,
          fit: score >= OK ? 'ok' : x[j] < lo ? 'low' : 'high',
          centre: Math.abs(x[j] - (lo + hi) / 2) / Math.max(hi - lo, 1e-6),
        };
      });
      const grown = grownIn(states, farm.state, crop),
        exact = Math.sqrt(product) * (0.5 + (0.5 * probs[i]) / top) * LOCAL[grown];
      return {
        exact,
        crop_id: crop,
        score: round3(exact),
        risk: worst >= OK ? 'low' : worst >= 0.5 ? 'medium' : 'high',
        reasons: reasons(checks),
        grown_in_state: grown,
      };
    })
    .sort((a, b) => b.exact - a.exact || order(a.crop_id, b.crop_id));
  const s = states[farm.state];
  return {
    recommendations: all.slice(0, count).map(({ exact, ...r }) => r),
    also_grown: s
      ? Object.keys(s.area)
          .slice(0, 4)
          .filter(c => !model.classes.includes(c))
      : [],
  };
}
