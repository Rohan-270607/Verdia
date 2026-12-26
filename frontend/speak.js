// Read aloud with the voices already on the device. Nothing is sent anywhere by this app.
const synth = window.speechSynthesis;
// a close relative that reads the same script, for languages few devices have a voice for
const NEAR = { mai: ['hi'], ne: ['hi'], kok: ['mr', 'hi'], mr: ['hi'] };
let run = 0;

async function voices() {
  let v = synth?.getVoices() || [];
  for (let i = 0; synth && !v.length && i < 10; i++) {
    await new Promise(r => setTimeout(r, 100)); // some browsers load them late
    v = synth.getVoices();
  }
  return v;
}
const pick = (all, lang) => {
  for (const l of [lang, ...(NEAR[lang] || [])]) {
    const same = all.filter(v => v.lang.toLowerCase().split(/[-_]/)[0] === l);
    if (same.length) return same.find(v => /[-_]in$/i.test(v.lang)) || same[0];
  }
};
export function stop() {
  run++;
  synth?.cancel();
}
// Reads the lines one after another. Resolves to false if there is no voice for the language.
export async function speak(lines, lang) {
  stop();
  const mine = run,
    voice = pick(await voices(), lang);
  if (!voice) return false;
  for (const line of lines) {
    if (mine !== run) break;
    await new Promise(done => {
      const u = new SpeechSynthesisUtterance(line);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 0.92;
      u.onend = u.onerror = done;
      synth.speak(u);
    });
  }
  return true;
}
