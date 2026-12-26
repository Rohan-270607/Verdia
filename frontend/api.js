// Ask the server. If it can't be reached, work out the answer here with the same model.
import { recommend } from './model.js';
import { plan, sowing, sowingIn } from './plan.js';

const load = path =>
  fetch(path).then(r => {
    if (!r.ok) throw new Error(path);
    return r.json();
  });
export const states = load('data/states.json');
const server = load('api/health').then(
  h => h.status === 'ok',
  () => false,
);
// each file is fetched once, and again only if that failed
const files = {},
  file = name =>
    (files[name] ??= load(`data/${name}.json`).catch(e => {
      delete files[name];
      throw e;
    }));

async function answer(path, body, local) {
  if (await server) {
    try {
      const r = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6000),
      });
      if (r.ok) return await r.json();
    } catch {
      /* connection lost: carry on below */
    }
  }
  return { ...(await local()), offline: await server };
}
export const ask = farm =>
  answer('api/recommend', farm, async () => {
    const [m, s, c] = await Promise.all([file('model'), states, file('calendar')]),
      r = recommend(m, s, farm);
    return { ...r, recommendations: r.recommendations.map(o => ({ ...o, sow: sowing(c, o.crop_id, farm.state) })) };
  });
export const askPlan = q => answer('api/plan', q, async () => plan(await file('model'), await states, await file('calendar'), q));

export const sowNow = async (state, month) => sowingIn(await states, await file('calendar'), state, month);

// only our own server talks to the weather service
export async function liveWeather(state) {
  if (!(await server)) throw new Error('no server');
  const r = await fetch('api/weather/' + state, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('no weather');
  return r.json();
}
// fetch what offline use needs early, in case the connection drops later
export const prepare = () =>
  setTimeout(() => {
    for (const f of ['model', 'calendar']) file(f).catch(() => {});
  }, 4000);
