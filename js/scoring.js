// Scoring Engine. Compares TEXT only: it does not judge pronunciation or grammar.
const clean = s => s.toLowerCase().replace(/[’']/g, "'")
  .replace(/\bi'd\b/g, 'i would').replace(/\bthat's\b/g, 'that is')
  .replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Share of words in common (0..1)
export function similarity(a, b) {
  const x = clean(a).split(' '), y = clean(b).split(' ');
  const left = [...y];
  let same = 0;
  for (const w of x) {
    const i = left.indexOf(w);
    if (i >= 0) { same++; left.splice(i, 1); }
  }
  return (2 * same) / (x.length + y.length);
}

export function evaluate(turn, texts) {
  let best = null;
  for (const text of texts) {
    const padded = ` ${clean(text)} `;
    const keyword = turn.keywords.some(k => padded.includes(` ${clean(k)} `));
    const sim = Math.max(...turn.answers.map(a => similarity(text, a)));
    const result = { text, keyword, sim, pass: keyword || sim >= 0.6 };
    if (!best || Number(result.pass) - Number(best.pass) > 0 || (result.pass === best.pass && sim > best.sim)) best = result;
  }
  return best;
}

export function summarize(turns, records) {
  const n = turns.length;
  const passed = records.filter(r => r.pass);
  const sum = f => records.reduce((t, r) => t + f(r), 0);
  const parts = {
    content: Math.round(40 * passed.length / n),
    accuracy: Math.round(30 * sum(r => r.pass ? r.sim : 0) / n),
    completion: Math.round(20 * passed.length / n),
    timing: Math.round(10 * sum(r => r.pass ? Math.min(1, Math.max(0, (20 - r.seconds) / 12)) : 0) / n),
  };
  const total = parts.content + parts.accuracy + parts.completion + parts.timing;
  const feedback = total >= 80 ? 'เยี่ยมมาก สั่งกาแฟได้ครบและเข้าใจง่าย ลองพูดเป็นประโยคเต็มพร้อม please ต่อไปนะ'
    : total >= 55 ? 'ทำได้ดี ลองดูประโยคตัวอย่าง แล้วพูดให้ครบประโยคอีกรอบ'
    : 'ยังอยู่ระหว่างการพัฒนา ลองกด 💡 ดูตัวอย่าง แล้วพูดช้า ๆ ชัด ๆ อีกครั้ง';
  return { total, parts, passed: passed.length, stars: total >= 80 ? 3 : total >= 55 ? 2 : 1, feedback };
}
