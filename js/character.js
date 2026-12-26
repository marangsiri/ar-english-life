// Character Controller: one <video> per animation state.
import { sampleKeyColor } from './compositor.js';
import { createPuppet } from './puppet.js';

export const STATES = ['idle', 'greeting', 'speaking', 'listening', 'nodding', 'smiling', 'gesture', 'goodbye'];
const LOOPING = new Set(['idle', 'listening']);

export class Character {
  constructor() {
    this.clips = {};      // state -> { video, meta, key }
    this.current = null;
    this.puppet = null;   // stands in for any state that has no video clip yet
    this.lines = {};
    this.onChange = () => {};
  }

  async loadPuppet(folder, cfg, clips) {
    this.lines = clips;
    this.puppet = await createPuppet(folder, cfg);
    this.onChange();
  }

  get ready() { return !!this.puppet || Object.keys(this.clips).length > 0; }

  has(state) { return !!this.clips[state]; }

  // Loads a clip; resolves false when the file is missing or unplayable.
  load(state, src, meta = {}) {
    return new Promise(resolve => {
      const v = document.createElement('video');
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.preload = 'auto';
      v.loop = LOOPING.has(state);
      v.muted = !meta.line;
      v.onerror = () => resolve(false);
      v.onloadeddata = () => {
        v.onloadeddata = null;
        const old = this.clips[state];
        const key = meta.key === 'none' ? null : sampleKeyColor(v);
        this.clips[state] = { video: v, meta, key };
        v.onended = () => { if (this.current === state && !v.loop) this.rest(); };
        if (old) {
          old.video.pause();
          if (old.video.src.startsWith('blob:')) URL.revokeObjectURL(old.video.src);
          if (this.current === state) this.current = null;
        }
        this.onChange();
        resolve(true);
      };
      v.src = src;
      v.load();
    });
  }

  // iOS only lets a video play with sound later if it was started by a tap once.
  unlock() {
    for (const { video } of Object.values(this.clips)) {
      if (video !== this.clips[this.current]?.video) video.play().then(() => video.pause()).catch(() => {});
    }
  }

  // Without a line this only changes the pose. A video clip is used only if it says that line.
  async play(state, line = null) {
    const own = this.clips[state];
    const clip = own && (!line || own.meta.line === line.line) ? own : null;
    if (!clip && !this.puppet) return false;
    this.puppet?.stop();
    for (const c of Object.values(this.clips)) if (c !== clip) c.video.pause();
    this.current = state;
    this.line = line;
    this.video = clip;
    if (!clip) {
      const spoken = this.puppet.play(state, line?.line);
      this.onChange();
      await spoken;
      return true;
    }
    clip.video.currentTime = 0;
    try { await clip.video.play(); } catch {
      clip.video.muted = true;
      await clip.video.play().catch(() => {});
    }
    this.onChange();
    if (line) await new Promise(r => { clip.video.addEventListener('ended', r, { once: true }); setTimeout(r, 15000); });
    return true;
  }

  say(state, line) { return this.play(state, line); }

  // After a one-shot clip: go back to idle, or hold the last frame.
  rest() { if (this.has('idle') || this.puppet) this.play('idle'); }

  meta() { return this.line || this.video?.meta || null; }

  // What to draw right now, or null when there is nothing to show.
  frame(mirror) {
    const clip = this.video;
    if (clip) {
      const v = clip.video;
      return { source: v, width: v.videoWidth, height: v.videoHeight, ready: v.readyState >= 2 && !!v.videoWidth, key: clip.key };
    }
    if (!this.puppet || !this.current) return null;
    this.puppet.render(mirror);
    const c = this.puppet.canvas;
    return { source: c, width: c.width, height: c.height, ready: true, key: [0, 1, 0] };
  }

  pause() { this.puppet?.stop(); for (const c of Object.values(this.clips)) c.video.pause(); }
  resume() { this.video?.video.play().catch(() => {}); }
}
