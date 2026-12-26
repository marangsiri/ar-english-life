// Voice Recognition: the browser's Web Speech API. This app never records audio.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export const voiceSupported = !!Recognition;

export function createListener({ onStart, onInterim, onResult, onError, onEnd }) {
  let rec = null;
  return {
    start() {
      this.stop();
      const r = rec = new Recognition();
      r.lang = 'en-US';
      r.interimResults = true;
      r.maxAlternatives = 3;
      r.onstart = () => { if (rec === r) onStart(); };
      r.onresult = e => {
        if (rec !== r) return;
        const last = e.results[e.results.length - 1];
        const texts = [...last].map(a => a.transcript.trim()).filter(Boolean);
        if (!texts.length) return;
        if (last.isFinal) onResult(texts); else onInterim(texts[0]);
      };
      r.onerror = e => { if (rec === r && e.error !== 'aborted') onError(e.error); };
      r.onend = () => { if (rec === r) { rec = null; onEnd(); } };
      try { r.start(); } catch { rec = null; onError('start-failed'); }
    },
    stop() {
      const r = rec;
      rec = null;
      r?.abort();
    },
  };
}
