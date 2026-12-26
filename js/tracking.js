// Face tracking (MediaPipe, on-device). Only used to pick the side of the screen
// that does not cover the player. If it cannot load or is too slow, the player
// places the character by hand.
const BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

export async function createFaceTracker(video, onFace, onStatus) {
  let detector;
  try {
    const { FaceDetector, FilesetResolver } = await import(BASE + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(BASE + '/wasm');
    detector = await FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL },
      runningMode: 'VIDEO',
    });
  } catch (e) {
    console.warn('face tracking unavailable', e);
    onStatus('Face Tracking ใช้ไม่ได้บนเครื่องนี้ ให้ลากตัวละครเอง');
    return null;
  }
  onStatus('Face Tracking พร้อมใช้งาน');
  let slow = 0;
  const timer = setInterval(() => {
    if (video.readyState < 2 || document.hidden) return;
    const t0 = performance.now();
    const face = detector.detectForVideo(video, t0).detections[0];
    slow = performance.now() - t0 > 120 ? slow + 1 : 0;
    if (slow >= 5) {
      clearInterval(timer);
      onStatus('เครื่องประมวลผลไม่ทัน ปิด Face Tracking แล้ว ให้ลากตัวละครเอง');
      return;
    }
    if (!face) return;
    const b = face.boundingBox;
    onFace((b.originX + b.width / 2) / video.videoWidth);
  }, 500);
  return { stop() { clearInterval(timer); detector.close(); } };
}
