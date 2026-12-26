// UI Controller
import { Camera } from './camera.js';
import { Compositor, createLightMatcher } from './compositor.js';
import { Character, STATES } from './character.js';
import { createFaceTracker } from './tracking.js';
import { createListener, voiceSupported } from './voice.js';
import { createDialogue } from './dialogue.js';

const $ = s => document.querySelector(s);
const LABELS = { idle: 'ยืนรอ', greeting: 'ทักทาย', speaking: 'พูด', listening: 'ฟัง', nodding: 'พยักหน้า', smiling: 'ยิ้ม', gesture: 'ท่าทาง', goodbye: 'ลา' };

const camera = new Camera($('#cam'));
const character = new Character();
const pos = { cx: 0.76, bottom: 1, height: 0.55 }; // fractions of the screen
// half body beside the player: never wider than about 60% of a phone screen
const defaultHeight = () => Math.min(0.66, 1.1 * innerWidth / innerHeight);
let compositor, tracker, matchLight, raf = 0, lightTimer = 0, running = false, auto = true, subtitles = true, session = 0;
let manifest = null, manifestLoaded = null, pickState = null, scenario = null, dialogue = null;
let micAllowed = false, typing = !voiceSupported, typedUsed = false;

function notice(text) {
  $('#notice').textContent = text || '';
  $('#notice').hidden = !text;
}

/* ---------- character clips ---------- */
async function loadManifest() {
  try {
    manifest = await (await fetch('data/asset-manifest.json')).json();
  } catch {
    notice('อ่านไฟล์ data/asset-manifest.json ไม่ได้');
    return;
  }
  const ch = manifest.characters[0];
  scenario = (await (await fetch('data/scenarios.json')).json()).scenarios[0];
  if (ch.puppet) {
    await character.loadPuppet(ch.folder, ch.puppet, ch.clips).catch(() => notice('โหลดภาพตัวละครไม่ได้'));
  }
  await Promise.all(STATES.map(async s => {
    const meta = ch.clips[s];
    if (!meta?.available) return;
    await character.load(s, ch.folder + meta.file, meta);
  }));
}

function renderClipUI() {
  $('#clipList').replaceChildren(...STATES.map(s => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.innerHTML = `<span>${LABELS[s]} (${s})</span><span>${character.has(s) ? '✅ เปลี่ยน' : '＋ เลือก'}</span>`;
    b.onclick = () => pick(s);
    return b;
  }));
  if (running && camera.active) notice(character.ready ? '' : 'โหลดตัวละครไม่ได้ ลองเปิดหน้าใหม่');
  renderSubtitle();
}

function renderSubtitle() {
  const m = character.meta();
  if (m?.line) { $('#npc').textContent = m.line; $('#npcTh').textContent = m.th || ''; }
  $('#npc').hidden = $('#npcTh').hidden = !subtitles;
  $('#subtitle').hidden = !$('#npc').textContent || (!subtitles && $('#heard').hidden && $('#typed').hidden);
}

function pick(state) {
  pickState = state;
  $('#filePick').value = '';
  $('#filePick').click();
}

$('#filePick').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  const state = pickState;
  const base = manifest?.characters[0].clips[state] || {};
  const url = URL.createObjectURL(file);
  // A picked clip keeps its own sound; subtitle comes from the manifest line.
  const ok = await character.load(state, url, { line: base.line, th: base.th });
  if (!ok) { URL.revokeObjectURL(url); notice('เปิดคลิปนี้ไม่ได้ ลองใช้ MP4 (H.264)'); return; }
  character.clips[state].video.muted = false;
  notice(`ใส่คลิป${LABELS[state]}แล้ว`);
};

/* ---------- drawing ---------- */
function characterRect(frame) {
  const sw = $('#stage').clientWidth, sh = $('#stage').clientHeight;
  const h = pos.height;
  const w = h * sh * (frame.width / frame.height) / sw;
  return { x: pos.cx - w / 2, y: pos.bottom - h, w, h };
}

function loop() {
  raf = requestAnimationFrame(loop);
  compositor.resize();
  const frame = character.frame(pos.cx < 0.5);
  const shadow = $('#shadow');
  const prop = $('#prop'); // drink that belongs to the lines about size, here/to go, goodbye
  prop.hidden = !(frame && character.current === 'goodbye'); // the drink is handed over
  if (!frame) { compositor.clear(); shadow.hidden = true; return; }
  if (!frame.ready) return; // keep last frame
  const r = characterRect(frame);
  compositor.draw(frame.source, r, frame.key);
  Object.assign(prop.style, { left: (r.x + r.w * (pos.cx < 0.5 ? 0.66 : 0.34)) * 100 + '%', top: (r.y + r.h * 0.66) * 100 + '%', height: r.h * 24 + '%' });
  // contact shadow only when the feet are visible on screen
  shadow.hidden = pos.bottom > 0.97;
  Object.assign(shadow.style, {
    left: (r.x + r.w * 0.15) * 100 + '%', width: r.w * 70 + '%',
    top: (pos.bottom - 0.025) * 100 + '%', height: '5%',
  });
}

/* ---------- placement ---------- */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function resizeChar(f) { pos.height = clamp(pos.height * f, 0.25, 1.3); }
function place(cx) { pos.cx = cx; }

function onFace(x) {
  if (!auto || !camera.active) return;
  const v = $('#cam'), stage = $('#stage');
  // convert from camera pixels to screen position (object-fit: cover + mirror)
  const scale = Math.max(stage.clientWidth / v.videoWidth, stage.clientHeight / v.videoHeight);
  let sx = ((x - 0.5) * v.videoWidth * scale) / stage.clientWidth + 0.5;
  if (camera.facing === 'user') sx = 1 - sx;
  if (sx < 0.45) place(0.76);
  else if (sx > 0.55) place(0.24);
}

const pointers = new Map();
let lastPinch = 0;
const touch = $('#touch');
touch.onpointerdown = e => {
  touch.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  lastPinch = 0;
};
touch.onpointermove = e => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  auto = false;
  if (pointers.size === 1) {
    pos.cx = clamp(pos.cx + dx / touch.clientWidth, 0, 1);
    pos.bottom = clamp(pos.bottom + dy / touch.clientHeight, 0.4, 1.3);
  } else {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (lastPinch) resizeChar(d / lastPinch);
    lastPinch = d;
  }
};
touch.onpointerup = touch.onpointercancel = e => { pointers.delete(e.pointerId); lastPinch = 0; };

$('#settings').onclick = e => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'bigger') resizeChar(1.12);
  if (act === 'smaller') resizeChar(1 / 1.12);
  if (act === 'left') { auto = false; place(0.24); }
  if (act === 'right') { auto = false; place(0.76); }
  if (act === 'auto') { auto = true; pos.bottom = 1; }
};
$('#threshold').oninput = e => { if (compositor) compositor.threshold = +e.target.value; };
$('#softness').oninput = e => { if (compositor) compositor.softness = +e.target.value; };

/* ---------- conversation ---------- */
const listener = createListener({
  onStart() { $('#mic').classList.add('on'); tip('กำลังฟัง… พูดได้เลย'); },
  onInterim(text) { dialogue?.heardStart(); heard('🎤 ' + text); },
  onResult(texts) { dialogue?.answer(texts); },
  onError(code) {
    if (['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'start-failed', 'language-not-supported'].includes(code)) {
      typing = true;
      showTyping();
      tip('ใช้ไมค์ถอดเสียงไม่ได้บนเครื่องนี้ พิมพ์ตอบแทนได้ (คะแนนแยกเป็นโหมดพิมพ์)');
    } else tip('ไม่ได้ยินเสียง แตะ 🎤 แล้วพูดอีกครั้ง');
  },
  onEnd() { $('#mic').classList.remove('on'); },
});

function tip(text) { $('#turnTip').textContent = text || ''; $('#turnTip').hidden = !text; }
function heard(text) { $('#heard').textContent = text || ''; $('#heard').hidden = !text; renderSubtitle(); }
function showTyping() { $('#typed').hidden = !(typing && dialogue?.open); renderSubtitle(); }

function setupDialogue() {
  dialogue = createDialogue(scenario, {
    character,
    onLine() { renderSubtitle(); },
    onTurnClosed() {
      listener.stop();
      $('#mic').disabled = true;
      $('#mic').classList.remove('on');
      $('#typed').hidden = true;
      tip('');
    },
    onTurnOpen(turn) {
      heard('');
      $('#mic').disabled = false;
      showTyping();
      tip('ตาคุณแล้ว: ' + turn.task + (typing ? '' : ' · แตะ 🎤 แล้วพูด'));
      if (micAllowed && !typing) listener.start();
    },
    onHeard(result) {
      heard((result.pass ? '👍 Very good! ' : '🤔 ') + `“${result.text}”`);
      if (!result.pass) tip('ลองอีกครั้ง หรือกด 💡 ดูตัวอย่าง / ⏭️ ข้าม');
    },
    onFinish: showResult,
  });
}

function showResult(r) {
  const key = typedUsed ? 'arlife-best-coffee-typed' : 'arlife-best-coffee';
  let best = r.total;
  try { best = Math.max(r.total, +localStorage.getItem(key) || 0); localStorage.setItem(key, best); } catch {}
  const el = (tag, text) => { const n = document.createElement(tag); n.textContent = text; return n; };
  const list = el('ul', '');
  for (const rec of r.records) {
    const li = el('li', `${rec.pass ? '✅' : '⏭️'} ${rec.turn.task}`);
    li.append(el('small', (rec.heard ? `ได้ยินว่า “${rec.heard}” · ` : '') + 'ตัวอย่าง: ' + rec.turn.answers[0]));
    list.append(li);
  }
  const review = r.records.filter(x => !x.pass || x.sim < 0.6).flatMap(x => x.turn.vocab);
  const again = el('button', '🔁 เล่นอีกครั้ง'), home = el('button', '🏠 กลับหน้าแรก');
  again.className = 'btn primary';
  home.className = 'btn';
  again.onclick = () => { $('#result').hidden = true; typedUsed = false; heard(''); dialogue.start(); };
  home.onclick = () => $('#exit').click();
  const p = r.parts;
  $('#result').replaceChildren(
    el('h2', '⭐'.repeat(r.stars)), el('b', `${r.total} / 100 คะแนน${typedUsed ? ' (โหมดพิมพ์)' : ''}`),
    el('small', `เนื้อหา ${p.content}/40 · ความตรงของข้อความ ${p.accuracy}/30 · ตอบครบ ${p.completion}/20 · ความเร็ว ${p.timing}/10`),
    el('small', `ตอบสำเร็จ ${r.passed}/${r.records.length} ข้อ · สูงสุด ${best}`),
    el('p', r.feedback), list,
    ...(review.length ? [el('p', 'คำที่ควรทบทวน: ' + review.join(' · '))] : []),
    el('small', 'คะแนนมาจากการเทียบข้อความ ไม่ได้ตรวจการออกเสียง'), again, home);
  $('#result').hidden = false;
  tip('');
}

$('#mic').onclick = () => {
  if (!dialogue?.open) return;
  if (typing) { showTyping(); $('#typedText').focus(); return; }
  if (!micAllowed) { $('#consent').hidden = false; return; }
  listener.start();
};
$('#micOk').onclick = () => { micAllowed = true; $('#consent').hidden = true; if (dialogue?.open) listener.start(); };
$('#micNo').onclick = () => { typing = true; $('#consent').hidden = true; showTyping(); };
$('#typed').onsubmit = e => {
  e.preventDefault();
  const text = $('#typedText').value.trim();
  if (!text) return;
  $('#typedText').value = '';
  typedUsed = true;
  dialogue.answer([text]);
};
$('#hint').onclick = () => { if (dialogue?.open) tip('💡 ' + dialogue.turn.answers.slice(0, 2).join('  /  ')); };
$('#skip').onclick = () => dialogue?.skip();

/* ---------- session ---------- */
async function startCamera() {
  try {
    await camera.start();
    renderClipUI();
  } catch (e) {
    const msg = e.name === 'NotAllowedError' ? 'ยังไม่ได้อนุญาตกล้อง กรุณาอนุญาตในการตั้งค่าเบราว์เซอร์แล้วแตะ 📷'
      : e.name === 'NotFoundError' ? 'ไม่พบกล้องบนอุปกรณ์นี้' : e.message;
    notice(msg);
  }
}

$('#start').onclick = async () => {
  const id = ++session;
  $('#home').hidden = true;
  $('#ar').hidden = false;
  character.unlock();
  window.speechSynthesis?.speak(new SpeechSynthesisUtterance('')); // iOS: unlock voice inside the tap
  try { compositor ||= new Compositor($('#stage')); } catch (e) { notice(e.message); return; }
  running = true;
  matchLight ||= createLightMatcher($('#cam'));
  pos.height = defaultHeight();
  heard('');
  $('#npc').textContent = '';
  typedUsed = false;
  loop();
  lightTimer = setInterval(() => { if (camera.active) compositor.light = matchLight(); }, 1000);
  await startCamera();
  await manifestLoaded;
  if (id !== session) return;
  renderClipUI();
  if (scenario && character.ready) { setupDialogue(); dialogue.start(); }
  const t = await createFaceTracker($('#cam'), onFace, s => { $('#status').textContent = s; });
  if (id !== session) t?.stop(); else tracker = t;
};

$('#exit').onclick = () => {
  session++;
  running = false;
  cancelAnimationFrame(raf);
  clearInterval(lightTimer);
  tracker?.stop();
  tracker = null;
  camera.stop();
  dialogue?.stop();
  listener.stop();
  character.pause();
  $('#consent').hidden = $('#result').hidden = true;
  tip('');
  notice('');
  $('#settings').hidden = true;
  $('#ar').hidden = true;
  $('#home').hidden = false;
};

$('#camToggle').onclick = () => {
  if (camera.active) { camera.stop(); notice('ปิดกล้องแล้ว · แตะ 📷 เพื่อเปิดอีกครั้ง'); }
  else { notice(''); startCamera(); }
};
$('#flip').onclick = () => camera.flip().then(renderClipUI).catch(() => notice('สลับกล้องไม่ได้'));
$('#replay').onclick = () => dialogue?.replay();
$('#cc').onclick = () => { subtitles = !subtitles; renderSubtitle(); };
$('#toggleSettings').onclick = () => { $('#settings').hidden = !$('#settings').hidden; };

// Release the camera whenever the page is in the background.
let resumeCamera = false;
document.addEventListener('visibilitychange', () => {
  if (!running) return;
  if (document.hidden) { resumeCamera = camera.active; camera.stop(); listener.stop(); character.pause(); }
  else { if (resumeCamera) startCamera(); character.resume(); if (dialogue?.open) dialogue.replay(); }
});

/* ---------- device check ---------- */
const testVideo = document.createElement('video');
const checks = [
  ['หน้าเว็บเป็น HTTPS (หรือ localhost)', window.isSecureContext],
  ['กล้อง (getUserMedia)', !!navigator.mediaDevices?.getUserMedia],
  ['WebGL (ซ้อนตัวละคร)', !!document.createElement('canvas').getContext('webgl')],
  ['เล่น MP4 H.264', !!testVideo.canPlayType('video/mp4; codecs="avc1.42E01E"')],
  ['ถอดเสียงพูด', !!(window.SpeechRecognition || window.webkitSpeechRecognition)],
  ['เสียงสังเคราะห์', 'speechSynthesis' in window],
];
$('#support ul').replaceChildren(...checks.map(([name, ok]) => {
  const li = document.createElement('li');
  li.textContent = (ok ? '✅ ' : '❌ ') + name;
  return li;
}));

character.onChange = () => { if (running) renderClipUI(); };
manifestLoaded = loadManifest();

const hideLoading = () => $('#loading').classList.add('done');
if (document.readyState === 'complete') hideLoading(); else window.addEventListener('load', hideLoading);
setTimeout(hideLoading, 4000);
