import { BoneKeyframe } from '../types/studio';
import { MocapPoseFrame } from '../types/v5';
import { createBlankImageData } from './pixelOps';

/**
 * 100% Local 2D Optical Motion & Silhouette Tracker
 * Works on live Webcam frames OR imported MP4/WebM video frames (zero cloud APIs).
 */
export function analyzeOpticalMocapFrame(
  curr: ImageData,
  prev: ImageData | null,
  timeSec: number,
  prevPose: MocapPoseFrame | null,
  smoothing = 0.65
): MocapPoseFrame {
  const { width, height, data } = curr;
  let sumX = 0, sumY = 0, weight = 0;
  let leftMotionY = 0, leftMotionW = 0;
  let rightMotionY = 0, rightMotionW = 0;
  let topBrightX = 0, topBrightW = 0;

  // Estimate background luminance from 4 corners
  const cornerIdx = [0, (width - 1) * 4, ((height - 1) * width) * 4, (width * height - 1) * 4];
  let bgR = 0, bgG = 0, bgB = 0;
  for (const ci of cornerIdx) { bgR += data[ci]; bgG += data[ci + 1]; bgB += data[ci + 2]; }
  bgR /= 4; bgG /= 4; bgB /= 4;

  const step = Math.max(1, Math.floor(Math.min(width, height) / 48));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      const fgDiff = Math.abs(data[i] - bgR) + Math.abs(data[i + 1] - bgG) + Math.abs(data[i + 2] - bgB);
      let mDiff = 0;
      if (prev && prev.data.length === data.length) {
        mDiff = Math.abs(data[i] - prev.data[i]) + Math.abs(data[i + 1] - prev.data[i + 1]) + Math.abs(data[i + 2] - prev.data[i + 2]);
      }

      if (fgDiff > 65 || mDiff > 42) {
        const w = fgDiff * 0.4 + mDiff * 1.2;
        sumX += x * w;
        sumY += y * w;
        weight += w;

        if (y < height * 0.45) {
          topBrightX += (x - width / 2) * w;
          topBrightW += w;
        }
        if (x < width * 0.42 && mDiff > 28) {
          leftMotionY += (y / height - 0.5) * mDiff;
          leftMotionW += mDiff;
        } else if (x > width * 0.58 && mDiff > 28) {
          rightMotionY += (y / height - 0.5) * mDiff;
          rightMotionW += mDiff;
        }
      }
    }
  }

  // Face ROI (center-upper region) for mouth openness & eye blink estimation
  const fx0 = Math.floor(width * 0.35), fx1 = Math.floor(width * 0.65);
  const eyeY0 = Math.floor(height * 0.22), eyeY1 = Math.floor(height * 0.36);
  const mouthY0 = Math.floor(height * 0.42), mouthY1 = Math.floor(height * 0.58);

  let eyeDarkCount = 0, eyeTotal = 0;
  let mouthDarkCount = 0, mouthTotal = 0;
  for (let y = eyeY0; y < eyeY1; y += step) {
    for (let x = fx0; x < fx1; x += step) {
      const i = (y * width + x) * 4;
      const lum = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
      if (lum < 0.32) eyeDarkCount++;
      eyeTotal++;
    }
  }
  for (let y = mouthY0; y < mouthY1; y += step) {
    for (let x = fx0; x < fx1; x += step) {
      const i = (y * width + x) * 4;
      const lum = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
      if (lum < 0.28) mouthDarkCount++;
      mouthTotal++;
    }
  }

  const rawHeadX = weight > 1 ? (sumX / weight) / width - 0.5 : 0;
  const rawHeadY = weight > 1 ? (sumY / weight) / height - 0.5 : 0;
  const rawTilt = topBrightW > 1 ? Math.max(-45, Math.min(45, ((topBrightX / topBrightW) / (width * 0.25)) * 35)) : 0;
  const rawLArm = leftMotionW > 1 ? Math.max(-95, Math.min(95, (leftMotionY / leftMotionW) * 160)) : (prevPose?.leftArmDeg ?? 25) * 0.94;
  const rawRArm = rightMotionW > 1 ? Math.max(-95, Math.min(95, (rightMotionY / rightMotionW) * 160)) : (prevPose?.rightArmDeg ?? -25) * 0.94;
  const rawMouth = mouthTotal > 0 ? Math.min(1, (mouthDarkCount / mouthTotal) * 2.2) : 0;
  const rawBlink = eyeTotal > 0 ? Math.min(1, (eyeDarkCount / eyeTotal) * 1.8) : 0;

  const alpha = Math.max(0.05, Math.min(0.95, 1 - smoothing));
  const lerp = (a: number, b: number) => (prevPose ? a + (b - a) * alpha : b);

  return {
    time: Number(timeSec.toFixed(2)),
    headX: Number(lerp(prevPose?.headX ?? 0, rawHeadX).toFixed(3)),
    headY: Number(lerp(prevPose?.headY ?? 0, rawHeadY).toFixed(3)),
    headTiltDeg: Number(lerp(prevPose?.headTiltDeg ?? 0, rawTilt).toFixed(1)),
    leftArmDeg: Number(lerp(prevPose?.leftArmDeg ?? 25, rawLArm).toFixed(1)),
    rightArmDeg: Number(lerp(prevPose?.rightArmDeg ?? -25, rawRArm).toFixed(1)),
    mouthOpen: Number(lerp(prevPose?.mouthOpen ?? 0, rawMouth).toFixed(2)),
    eyeBlink: Number(lerp(prevPose?.eyeBlink ?? 0, rawBlink).toFixed(2)),
  };
}

/** Ramer-Douglas-Peucker simplification for clean, smooth Bézier mocap keyframes */
export function simplifyMocapToKeyframes(
  frames: MocapPoseFrame[],
  boneId: string,
  channel: 'headTiltDeg' | 'leftArmDeg' | 'rightArmDeg',
  epsilonDeg = 4.0
): BoneKeyframe[] {
  if (frames.length === 0) return [];
  const pts = frames.map((f) => ({ t: f.time, v: f[channel] }));

  const rdp = (list: { t: number; v: number }[]): { t: number; v: number }[] => {
    if (list.length <= 2) return list;
    const first = list[0];
    const last = list[list.length - 1];
    let maxDist = 0;
    let maxIdx = 0;
    const dt = Math.max(1e-5, last.t - first.t);
    for (let i = 1; i < list.length - 1; i++) {
      const expected = first.v + ((list[i].t - first.t) / dt) * (last.v - first.v);
      const d = Math.abs(list[i].v - expected);
      if (d > maxDist) { maxDist = d; maxIdx = i; }
    }
    if (maxDist > epsilonDeg) {
      const left = rdp(list.slice(0, maxIdx + 1));
      const right = rdp(list.slice(maxIdx));
      return [...left.slice(0, -1), ...right];
    }
    return [first, last];
  };

  return rdp(pts).map((pt, idx) => ({
    id: `mckf-${boneId}-${idx}-${Date.now().toString(36)}`,
    boneId,
    time: Number(pt.t.toFixed(2)),
    angle: Number(pt.v.toFixed(1)),
    easing: 'bezier',
    cp1x: 0.42,
    cp1y: 0,
    cp2x: 0.58,
    cp2y: 1,
  }));
}

/** Assisted Rotoscoping: Sobel edge silhouette extractor for tracing over video frames */
export function extractRotoscopeSilhouette(src: ImageData, threshold = 48): ImageData {
  const { width, height, data } = src;
  const out = createBlankImageData(width, height);
  const lum = new Float32Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    lum[p] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const gx =
        -lum[(y - 1) * width + (x - 1)] + lum[(y - 1) * width + (x + 1)] -
        2 * lum[y * width + (x - 1)] + 2 * lum[y * width + (x + 1)] -
        lum[(y + 1) * width + (x - 1)] + lum[(y + 1) * width + (x + 1)];
      const gy =
        -lum[(y - 1) * width + (x - 1)] - 2 * lum[(y - 1) * width + x] - lum[(y - 1) * width + (x + 1)] +
        lum[(y + 1) * width + (x - 1)] + 2 * lum[(y + 1) * width + x] + lum[(y + 1) * width + (x + 1)];
      const mag = Math.hypot(gx, gy);
      if (mag > threshold) {
        const idx = (y * width + x) * 4;
        out.data[idx] = 228;
        out.data[idx + 1] = 228;
        out.data[idx + 2] = 231;
        out.data[idx + 3] = Math.min(255, Math.round(mag * 1.4));
      }
    }
  }
  return out;
}
