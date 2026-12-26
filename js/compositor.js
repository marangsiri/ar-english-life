// AR Compositing Engine: draws the chroma-keyed character on a transparent
// WebGL canvas that sits directly on top of the live camera picture.
const VS = `attribute vec2 p; uniform vec4 r; varying vec2 uv;
void main(){ uv = p; vec2 q = r.xy + p * r.zw; gl_Position = vec4(q.x*2.0-1.0, 1.0-q.y*2.0, 0.0, 1.0); }`;

const FS = `precision mediump float; varying vec2 uv; uniform sampler2D t;
uniform vec3 keyColor; uniform float threshold, softness, useKey; uniform vec3 light;
vec2 cbcr(vec3 c){ return vec2(-0.169*c.r - 0.331*c.g + 0.5*c.b, 0.5*c.r - 0.419*c.g - 0.081*c.b); }
void main(){
  vec4 c = texture2D(t, uv);
  float a = c.a; vec3 rgb = c.rgb;
  if (useKey > 0.5) {
    float d = distance(cbcr(rgb), cbcr(keyColor));
    a *= smoothstep(threshold, threshold + softness, d);
    // spill suppression: stop the screen colour bleeding onto hair and skin edges
    if (keyColor.g > keyColor.r && keyColor.g > keyColor.b) rgb.g = min(rgb.g, max(rgb.r, rgb.b) * 1.05);
    else if (keyColor.b > keyColor.r && keyColor.b > keyColor.g) rgb.b = min(rgb.b, max(rgb.r, rgb.g) * 1.05);
  }
  gl_FragColor = vec4(min(rgb * light, 1.0) * a, a);
}`;

export class Compositor {
  constructor(canvas) {
    this.canvas = canvas;
    this.light = [1, 1, 1];
    this.threshold = 0.16;
    this.softness = 0.08;
    this.gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true });
    if (!this.gl) throw new Error('อุปกรณ์นี้ไม่รองรับ WebGL จึงซ้อนตัวละครไม่ได้');
    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => this.init());
    this.init();
  }

  init() {
    const gl = this.gl;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const n of ['r', 'keyColor', 'threshold', 'softness', 'useKey', 'light']) this.u[n] = gl.getUniformLocation(prog, n);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (w && h && (this.canvas.width !== w || this.canvas.height !== h)) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  clear() {
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  // rect is in 0..1 of the canvas: left, top, width, height
  draw(video, rect, key) {
    const gl = this.gl;
    this.clear();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    gl.uniform4f(this.u.r, rect.x, rect.y, rect.w, rect.h);
    gl.uniform1f(this.u.useKey, key ? 1 : 0);
    gl.uniform3fv(this.u.keyColor, key || [0, 1, 0]);
    gl.uniform1f(this.u.threshold, this.threshold);
    gl.uniform1f(this.u.softness, this.softness);
    gl.uniform3fv(this.u.light, this.light);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

// Reads the screen colour from the top corners of a CHARACTER clip (never the camera).
export function sampleKeyColor(video) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(video, 0, 0, 32, 32);
  for (const [px, py] of [[1, 1], [30, 1]]) {
    const [r, g, b, a] = x.getImageData(px, py, 1, 1).data;
    if (a < 20) return null; // the clip already has real transparency
    if ((g > r * 1.25 && g > b * 1.25) || (b > r * 1.25 && b > g * 1.1)) return [r / 255, g / 255, b / 255];
  }
  return [0, 0.8, 0.25];
}

// Matches character brightness and warmth to the room. Looks at a 16x16 thumbnail
// in memory and keeps only three numbers.
export function createLightMatcher(cameraVideo) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const x = c.getContext('2d', { willReadFrequently: true });
  return () => {
    if (cameraVideo.readyState < 2) return [1, 1, 1];
    x.drawImage(cameraVideo, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
    const avg = sum.map(v => v / 256 / 255);
    const lum = (avg[0] + avg[1] + avg[2]) / 3 || 0.5;
    const gain = Math.min(1.12, Math.max(0.72, 0.55 + lum * 0.95));
    return avg.map(v => gain * (1 + (v / lum - 1) * 0.25));
  };
}
