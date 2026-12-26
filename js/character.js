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

  async play(state) {
    const clip = this.clips[state];
    if (!clip && !this.puppet) return false;
    this.puppet?.stop();
    for (const c of Object.values(this.clips)) if (c !== clip) c.video.pause();
    this.current = state;
    if (!clip) {
      this.puppet.play(state, this.lines[state]?.line);
      this.onChange();
      return true;
    }
    clip.video.currentTime = 0;
    try { await clip.video.play(); } catch {
      clip.video.muted = true;
      await clip.video.play().catch(() => {});
    }
    this.onChange();
    return true;
  }

  // After a one-shot clip: go back to idle, or hold the last frame.
  rest() { if (this.has('idle') || this.puppet) this.play('idle'); }

  replay() { return this.current ? this.play(this.current) : this.play('greeting'); }

  meta() { return this.clips[this.current]?.meta || this.lines[this.current] || null; }

  // What to draw right now, or null when there is nothing to show.
  frame() {
    const clip = this.clips[this.current];
    if (clip) {
      const v = clip.video;
      return { source: v, width: v.videoWidth, height: v.videoHeight, ready: v.readyState >= 2 && !!v.videoWidth, key: clip.key };
    }
    if (!this.puppet || !this.current) return null;
    this.puppet.render();
    const c = this.puppet.canvas;
    return { source: c, width: c.width, height: c.height, ready: true, key: [0, 1, 0] };
  }

  pause() { this.puppet?.stop(); for (const c of Object.values(this.clips)) c.video.pause(); }
  resume() { this.clips[this.current]?.video.play().catch(() => {}); }
}
