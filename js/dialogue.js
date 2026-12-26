// Dialogue Engine: NPC speaks, player answers, next line. Lines come from data/scenarios.json.
import { evaluate, summarize } from './scoring.js';

export function createDialogue(scenario, { character, onLine, onTurnOpen, onTurnClosed, onHeard, onFinish }) {
  const answerable = scenario.turns.filter(t => t.answers);
  let index = 0, records = [], open = false, openedAt = 0, answeredIn = null, run = 0;
  const turn = () => scenario.turns[index];
  const wait = ms => new Promise(r => setTimeout(r, ms));

  async function present() {
    const id = ++run, t = turn();
    open = false;
    onTurnClosed();
    onLine(t);
    await character.say(t.state, { line: t.line, th: t.th });
    if (id !== run) return;
    if (!t.answers) { onFinish({ ...summarize(answerable, records), records }); return; }
    character.play('listening');
    onLine(t);
    open = true;
    openedAt = performance.now();
    answeredIn = null;
    onTurnOpen(t);
  }

  async function advance(record) {
    records.push({ turn: turn(), ...record });
    open = false;
    onTurnClosed();
    const id = run;
    if (record.pass) { character.play('nodding'); await wait(1100); }
    if (id !== run) return;
    index++;
    present();
  }

  return {
    get turn() { return turn(); },
    get open() { return open; },
    start() { index = 0; records = []; present(); },
    stop() { run++; open = false; },
    replay() { if (open || turn().answers) present(); },
    // the first sound from the player stops the response timer
    heardStart() { if (open && answeredIn === null) answeredIn = (performance.now() - openedAt) / 1000; },
    answer(texts) {
      if (!open) return;
      this.heardStart();
      const result = evaluate(turn(), texts);
      onHeard(result);
      if (result.pass) advance({ heard: result.text, pass: true, sim: result.sim, seconds: answeredIn });
    },
    skip() { if (open) advance({ heard: '', pass: false, sim: 0, seconds: 0 }); },
  };
}
