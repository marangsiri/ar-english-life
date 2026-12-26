// Camera Engine: live preview only. Frames are never recorded, stored or uploaded.
export class Camera {
  constructor(video) {
    this.video = video;
    this.facing = 'user';
    this.stream = null;
    this.request = 0;
  }

  get active() { return !!this.stream; }

  async start() {
    this.stop();
    const id = ++this.request;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('เบราว์เซอร์นี้เปิดกล้องไม่ได้ (ต้องเป็น HTTPS และเปิดใน Safari หรือ Chrome)');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: this.facing, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    // The user may have left or switched cameras while the prompt was open.
    if (id !== this.request) { stream.getTracks().forEach(t => t.stop()); return; }
    this.stream = stream;
    this.video.srcObject = stream;
    this.video.classList.toggle('mirror', this.facing === 'user');
    await this.video.play().catch(() => {});
  }

  async flip() {
    this.facing = this.facing === 'user' ? 'environment' : 'user';
    await this.start();
  }

  stop() {
    this.request++;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
