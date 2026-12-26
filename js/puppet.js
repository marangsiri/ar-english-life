// Temporary character until real video clips exist: an AI-generated photo of a
// fictional person, animated with blinking, breathing and mouth movement, with the
// browser's synthetic voice. It is NOT a video of a person.
const LINE_STATES = ['greeting', 'speaking', 'gesture', 'goodbye'];

const image = src => new Promise((resolve, reject) => {
  const i = new Image();
  i.onload = () => resolve(i);
  i.onerror = reject;
  i.src = src;
});

export async function createPuppet(folder, cfg) {
  const [base, open, blink] = await Promise.all([cfg.base, cfg.open, cfg.blink].map(f => image(folder + f)));
  const scale = 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = base.width * scale;
  canvas.height = base.height * scale;
  const x = canvas.getContext('2d');
  let state = 'idle', since = 0, talking = false, utterance = null;

  function say(text) {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    talking = false;
    if (!text) return;
    utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = 0.9;
    utterance.voice = synth.getVoices().find(v => /^en[-_]US/.test(v.lang) && /samantha|female|zira|google us/i.test(v.name)) || null;
    utterance.onstart = () => { talking = true; };
    utterance.onend = utterance.onerror = () => { talking = false; };
    synth.speak(utterance);
  }

  return {
    canvas,
    get state() { return state; },
    play(next, line) {
      state = next;
      since = performance.now();
      say(LINE_STATES.includes(next) ? line : null);
    },
    stop() { say(null); },
    // Call once per animation frame.
    render() {
      const t = performance.now(), s = (t - since) / 1000;
      let dx = Math.sin(t / 2300) * 3, dy = Math.sin(t / 900) * 2.5;
      if (state === 'nodding' && s < 1.6) dy += Math.abs(Math.sin(s * 6)) * 14;
      if ((state === 'greeting' || state === 'goodbye') && s < 1.2) dy += Math.sin(s / 1.2 * Math.PI) * 12;
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.fillStyle = '#00ff00';
      x.fillRect(0, 0, canvas.width, canvas.height);
      x.setTransform(scale, 0, 0, scale, dx, dy + 3);
      x.drawImage(base, 0, 0);
      if (t % 3800 < 140) x.drawImage(blink, ...cfg.blinkAt);
      if (talking && Math.sin(t / 55) + Math.sin(t / 137) > 0) x.drawImage(open, ...cfg.openAt);
    },
  };
}
