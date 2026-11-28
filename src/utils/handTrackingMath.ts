/**
 * Pure signal-processing, pose-detection, and spatial-diving math utilities
 * used by `useHandTracking`. Kept runtime-independent of browser/Vite APIs so
 * every algorithm is directly unit-testable in Node.
 */

export interface Point2D {
  x: number;
  y: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export const HAND_LANDMARK_COUNT = 21;

export const FINGER_JOINTS: ReadonlyArray<readonly [tip: number, pip: number, mcp: number]> = [
  [8, 6, 5],   // Index
  [12, 10, 9], // Middle
  [16, 14, 13],// Ring
  [20, 18, 17],// Pinky
];

// Active webcam interaction box (remaps inner comfortable region to full 0..1 screen)
export const WORKSPACE_MARGIN_X = 0.12;
export const WORKSPACE_MARGIN_Y = 0.12;

// Pinch hysteresis thresholds (comfortable, low-strain ratios)
export const PINCH_ENTER_RATIO = 0.39;
export const PINCH_EXIT_RATIO = 0.54;

// Open-palm diving throttle calibration
export const PALM_ZOOM_ENTER_DELTA = 0.045;
export const PALM_ZOOM_EXIT_DELTA = 0.032;
export const PALM_CRUISE_ENTER_DELTA = 0.055;
export const PALM_CRUISE_FULL_DELTA = 0.36;
export const PALM_CRUISE_MAX_SPEED = 14.5; // world units/sec
export const PALM_DIRECT_BOOST_GAIN = 14;
export const PALM_RETRACT_VELOCITY_THRESHOLD = 0.14; // log-units/sec
export const PALM_RETRACT_BRAKE_FACTOR = 0.18;

// Dive steering calibration (curves gently toward palm position while diving)
export const DIVE_STEER_DEADZONE = 0.13;
export const DIVE_STEER_SPEED_X = 6.2;
export const DIVE_STEER_SPEED_Y = 4.0;

// Fist grab & pan calibration
export const FIST_PAN_SPEED_X = 24;
export const FIST_PAN_SPEED_Y = 15.5;
export const FIST_PAN_DEADZONE = 0.0012;
export const FIST_PAN_MAX_GAIN = 1.65;

/**
 * Adaptive 1€ (One-Euro) low-pass filter (Casiez et al., CHI 2012).
 * Heavily suppresses jitter when the hand is steady while cutting latency
 * automatically during brisk movements.
 */
export class OneEuroFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;
  private xPrev: number | null = null;
  private dxPrev = 0;

  constructor(minCutoff: number, beta: number, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private smoothingFactor(dtSec: number, cutoff: number): number {
    const r = 2 * Math.PI * cutoff * dtSec;
    return r / (r + 1);
  }

  filter(value: number, dtSec: number): number {
    if (this.xPrev === null) {
      this.xPrev = value;
      this.dxPrev = 0;
      return value;
    }

    const safeDt = Math.max(1e-4, Math.min(0.25, dtSec));
    const dx = (value - this.xPrev) / safeDt;
    const alphaD = this.smoothingFactor(safeDt, this.dCutoff);
    const dxHat = this.dxPrev + alphaD * (dx - this.dxPrev);

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const alpha = this.smoothingFactor(safeDt, cutoff);
    const xHat = this.xPrev + alpha * (value - this.xPrev);

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    return xHat;
  }

  /** Smoothly shifts filter state without injecting an artificial velocity spike. */
  reanchor(value: number): void {
    this.xPrev = value;
    this.dxPrev = 0;
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
  }
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Maps a raw normalized webcam coordinate (0..1) from an inner comfortable
 * active box `[margin, 1 - margin]` onto full screen `0..1`, so users can reach
 * viewport corners easily without pushing their hand out of the camera frame.
 */
export function mapToActiveWorkspace(raw: number, margin: number): number {
  const span = Math.max(0.1, 1 - margin * 2);
  return clamp01((raw - margin) / span);
}

export function dist2DAspect(a: Point2D, b: Point2D, aspectRatio: number): number {
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y);
}

export function dist3D(a: Point3D, b: Point3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function hasFullLandmarks(
  lm: ReadonlyArray<Point2D | Point3D> | undefined
): boolean {
  return lm !== undefined && lm.length >= HAND_LANDMARK_COUNT;
}

/**
 * Computes scale-invariant thumb (#4) to index (#8) pinch ratio.
 * Prefers 3D metric worldLandmarks to eliminate aspect-ratio distortion
 * and perspective foreshortening; falls back to aspect-corrected 2D.
 */
export function computePinchRatio(
  lm: ReadonlyArray<Point2D>,
  worldLm: ReadonlyArray<Point3D> | undefined,
  aspectRatio: number
): number {
  if (hasFullLandmarks(worldLm)) {
    const w = worldLm!;
    const handScale = Math.max(0.02, dist3D(w[0], w[9]));
    return dist3D(w[4], w[8]) / handScale;
  }
  const handScale = Math.max(0.06, dist2DAspect(lm[0], lm[9], aspectRatio));
  return dist2DAspect(lm[4], lm[8], aspectRatio) / handScale;
}

/**
 * Detects a closed fist pose with hysteresis and natural-grip tolerance.
 * Specifically requires middle/ring/pinky curl on entry so pinching never
 * falsely triggers a fist grab, while relaxed fists register reliably.
 */
export function isFistPose(
  lm: ReadonlyArray<Point2D>,
  worldLm: ReadonlyArray<Point3D> | undefined,
  aspectRatio: number,
  isActive: boolean
): boolean {
  const pipRatio = isActive ? 1.16 : 1.06;
  const mcpRatio = isActive ? 1.44 : 1.32;
  const nonExtendedPipRatio = isActive ? 1.24 : 1.15;

  let curledCount = 0;
  let nonExtendedCount = 0;
  let indexNotExtended = false;
  let backThreeCurled = 0;

  if (hasFullLandmarks(worldLm)) {
    const w = worldLm!;
    const wrist = w[0];
    for (let i = 0; i < FINGER_JOINTS.length; i++) {
      const [tipIdx, pipIdx, mcpIdx] = FINGER_JOINTS[i];
      const tipDist = dist3D(w[tipIdx], wrist);
      const pipDist = dist3D(w[pipIdx], wrist);
      const mcpDist = dist3D(w[mcpIdx], wrist);

      const isCurled = tipDist < pipDist * pipRatio && tipDist < mcpDist * mcpRatio;
      if (isCurled) {
        curledCount++;
        if (i >= 1) backThreeCurled++;
      }
      if (tipDist < pipDist * nonExtendedPipRatio) {
        nonExtendedCount++;
      }
      if (i === 0) {
        indexNotExtended = tipDist < pipDist * nonExtendedPipRatio;
      }
    }
  } else {
    const wrist = lm[0];
    for (let i = 0; i < FINGER_JOINTS.length; i++) {
      const [tipIdx, pipIdx, mcpIdx] = FINGER_JOINTS[i];
      const tipDist = dist2DAspect(lm[tipIdx], wrist, aspectRatio);
      const pipDist = dist2DAspect(lm[pipIdx], wrist, aspectRatio);
      const mcpDist = dist2DAspect(lm[mcpIdx], wrist, aspectRatio);

      const isCurled = tipDist < pipDist * pipRatio && tipDist < mcpDist * mcpRatio;
      if (isCurled) {
        curledCount++;
        if (i >= 1) backThreeCurled++;
      }
      if (tipDist < pipDist * nonExtendedPipRatio) {
        nonExtendedCount++;
      }
      if (i === 0) {
        indexNotExtended = tipDist < pipDist * nonExtendedPipRatio;
      }
    }
  }

  if (isActive) {
    return curledCount >= 3 && indexNotExtended;
  }

  // Entry: either all 4 clearly curled, or 3+ curled (with at least 2 of middle/ring/pinky)
  // while all 4 fingers are non-extended (prevents pinch with raised middle/ring fingers).
  return (
    indexNotExtended &&
    backThreeCurled >= 2 &&
    (curledCount >= 4 || (curledCount >= 3 && nonExtendedCount === 4))
  );
}

/**
 * Detects a relaxed open palm pose with hysteresis for effortless palm-diving.
 * Tolerates a slightly relaxed pinky or minor wrist tilt while staying strictly
 * disjoint from pinching so preparing to pinch never causes zoom twitch.
 */
export function isOpenPalmPose(
  lm: ReadonlyArray<Point2D>,
  worldLm: ReadonlyArray<Point3D> | undefined,
  aspectRatio: number,
  isActive: boolean,
  pinchRatio: number
): boolean {
  // Keep a clean guard buffer above pinch so closing fingers to pinch never triggers zoom
  const minPinchRatio = isActive ? PINCH_EXIT_RATIO : PINCH_EXIT_RATIO + 0.06;
  if (pinchRatio <= minPinchRatio) return false;

  const pipRatio = isActive ? 1.02 : 1.07;
  const mcpRatio = isActive ? 1.24 : 1.35;
  const requiredExtended = isActive ? 3 : 3;

  let extendedCount = 0;
  let indexExtended = false;
  let middleExtended = false;

  if (hasFullLandmarks(worldLm)) {
    const w = worldLm!;
    const wrist = w[0];
    for (let i = 0; i < FINGER_JOINTS.length; i++) {
      const [tipIdx, pipIdx, mcpIdx] = FINGER_JOINTS[i];
      const tipDist = dist3D(w[tipIdx], wrist);
      const pipDist = dist3D(w[pipIdx], wrist);
      const mcpDist = dist3D(w[mcpIdx], wrist);
      if (tipDist > pipDist * pipRatio && tipDist > mcpDist * mcpRatio) {
        extendedCount++;
        if (i === 0) indexExtended = true;
        if (i === 1) middleExtended = true;
      }
    }
    if (!isActive) {
      const thumbSpan = dist3D(w[4], w[17]);
      const palmWidth = Math.max(0.02, dist3D(w[5], w[17]));
      if (thumbSpan < palmWidth * 0.88) return false;
    }
  } else {
    const wrist = lm[0];
    for (let i = 0; i < FINGER_JOINTS.length; i++) {
      const [tipIdx, pipIdx, mcpIdx] = FINGER_JOINTS[i];
      const tipDist = dist2DAspect(lm[tipIdx], wrist, aspectRatio);
      const pipDist = dist2DAspect(lm[pipIdx], wrist, aspectRatio);
      const mcpDist = dist2DAspect(lm[mcpIdx], wrist, aspectRatio);
      if (tipDist > pipDist * pipRatio && tipDist > mcpDist * mcpRatio) {
        extendedCount++;
        if (i === 0) indexExtended = true;
        if (i === 1) middleExtended = true;
      }
    }
    if (!isActive) {
      const thumbSpan = dist2DAspect(lm[4], lm[17], aspectRatio);
      const palmWidth = Math.max(0.04, dist2DAspect(lm[5], lm[17], aspectRatio));
      if (thumbSpan < palmWidth * 0.88) return false;
    }
  }

  if (isActive) {
    return extendedCount >= requiredExtended && (indexExtended || middleExtended);
  }
  return extendedCount >= requiredExtended && indexExtended && middleExtended;
}

/**
 * Tilt-resistant apparent 2D palm scale using rigid palm bones (#0, #5, #9, #17).
 * Blending the max of longitudinal length (wrist->middle MCP) and scaled palm width
 * (index MCP->pinky MCP) suppresses foreshortening when the user naturally pitches
 * or yaws their wrist while diving.
 */
export function computePalmScale2D(
  lm: ReadonlyArray<Point2D>,
  aspectRatio: number
): number {
  const dWristMiddle = dist2DAspect(lm[0], lm[9], aspectRatio);
  const dWristIndex = dist2DAspect(lm[0], lm[5], aspectRatio);
  const dWristPinky = dist2DAspect(lm[0], lm[17], aspectRatio);
  const dPalmWidth = dist2DAspect(lm[5], lm[17], aspectRatio);

  const avg4 = (dWristMiddle + dWristIndex + dWristPinky + dPalmWidth) * 0.25;
  const tiltResistant = Math.max(dWristMiddle, dPalmWidth * 1.18);
  return tiltResistant * 0.65 + avg4 * 0.35;
}

export function getPalmAnchor(lm: ReadonlyArray<Point2D>): Point2D {
  return {
    x: (lm[0].x + lm[9].x) * 0.5,
    y: (lm[0].y + lm[9].y) * 0.5,
  };
}

export function getMirroredPalmCenter(lm: ReadonlyArray<Point2D>): Point2D {
  const avgX = (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) * 0.2;
  const avgY = (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) * 0.2;
  return { x: 1 - avgX, y: avgY };
}

/**
 * Computes continuous diving speed (world units/sec along camera Z: negative = dive deeper,
 * positive = surface/zoom out) from palm logarithmic scale offset relative to neutral anchor.
 *
 * Includes active retraction braking: when the user eases their palm back toward neutral
 * to stop on an artifact, velocity brakes immediately instead of overshooting or yanking back.
 */
export function computeDiveCruiseVelocityZ(
  logOffset: number,
  logScaleVelocity: number
): number {
  const absOffset = Math.abs(logOffset);
  if (absOffset <= PALM_CRUISE_ENTER_DELTA) {
    return 0;
  }

  const normalized = clamp01(
    (absOffset - PALM_CRUISE_ENTER_DELTA) /
      Math.max(0.05, PALM_CRUISE_FULL_DELTA - PALM_CRUISE_ENTER_DELTA)
  );
  // Smooth ease-in curve: ultra-controllable near neutral, brisk when pushed clearly closer
  const speedMagnitude = Math.pow(normalized, 1.35) * PALM_CRUISE_MAX_SPEED;

  // Positive logOffset (palm closer) -> negative Z velocity (dive deeper into gallery)
  let velocityZ = -Math.sign(logOffset) * speedMagnitude;

  // Active retraction braking: if hand is moving back toward neutral, brake smoothly
  const isRetracting =
    (logOffset > 0 && logScaleVelocity < -PALM_RETRACT_VELOCITY_THRESHOLD) ||
    (logOffset < 0 && logScaleVelocity > PALM_RETRACT_VELOCITY_THRESHOLD);

  if (isRetracting) {
    velocityZ *= PALM_RETRACT_BRAKE_FACTOR;
  }

  return velocityZ;
}

/**
 * Computes direct positional Z boost only when pushing further in the active dive direction,
 * providing crisp tactile responsiveness without backward rubber-banding on return to neutral.
 */
export function computeDiveDirectBoostZ(logOffset: number, deltaLog: number): number {
  if (logOffset === 0 || deltaLog === 0) return 0;
  if (Math.sign(logOffset) !== Math.sign(deltaLog)) return 0;
  return -deltaLog * PALM_DIRECT_BOOST_GAIN;
}

/**
 * Computes gentle X/Y camera steering velocity while actively diving so the user can
 * smoothly curve toward off-center artifacts without stopping to switch to fist-pan.
 * Keeps a generous center deadzone so straight diving remains rock-solid.
 */
export function computeDiveSteeringVelocity(
  palmScreenX: number,
  palmScreenY: number,
  diveVelocityZ: number
): { vx: number; vy: number } {
  const diveMag = Math.abs(diveVelocityZ);
  if (diveMag < 0.35) {
    return { vx: 0, vy: 0 };
  }

  const offX = palmScreenX - 0.5;
  const offY = palmScreenY - 0.5;
  const radius = Math.hypot(offX, offY);
  if (radius <= DIVE_STEER_DEADZONE) {
    return { vx: 0, vy: 0 };
  }

  const maxActiveRadius = Math.max(0.05, 0.5 - DIVE_STEER_DEADZONE);
  const strength = clamp01((radius - DIVE_STEER_DEADZONE) / maxActiveRadius);
  const eased = strength * strength;
  const dirX = offX / radius;
  const dirY = offY / radius;

  // Full steering authority while diving in (-Z); softer centering while surfacing (+Z)
  const diveScale =
    Math.min(1, diveMag / 6.0) * (diveVelocityZ < 0 ? 1.0 : 0.4);

  return {
    vx: dirX * eased * DIVE_STEER_SPEED_X * diveScale,
    // Screen Y grows downward, Three.js world Y grows upward
    vy: -dirY * eased * DIVE_STEER_SPEED_Y * diveScale,
  };
}

/**
 * Computes non-swallowing, velocity-adaptive camera pan delta during Fist Grab & Move.
 * Small slow movements give surgical precision; deliberate sweeps smoothly accelerate
 * up to FIST_PAN_MAX_GAIN so wide galleries can be crossed in one comfortable sweep.
 */
export function computeAdaptivePanDelta(
  dx: number,
  dy: number,
  dtSec: number
): { deltaX: number; deltaY: number; moved: boolean } {
  const step = Math.hypot(dx, dy);
  if (step <= FIST_PAN_DEADZONE) {
    return { deltaX: 0, deltaY: 0, moved: false };
  }

  // Subtract deadzone cleanly along motion direction so movement starts smoothly from 0
  const effectiveRatio = (step - FIST_PAN_DEADZONE) / step;
  const effDx = dx * effectiveRatio;
  const effDy = dy * effectiveRatio;

  const speed = step / Math.max(0.008, dtSec);
  const gain = 1 + (FIST_PAN_MAX_GAIN - 1) * clamp01((speed - 0.35) / 1.4);

  return {
    deltaX: -effDx * FIST_PAN_SPEED_X * gain,
    deltaY: effDy * FIST_PAN_SPEED_Y * gain,
    moved: true,
  };
}

export interface HandednessLike {
  categoryName?: string;
}

/**
 * Keeps the primary hand index stable across frames when 2 hands are visible,
 * preventing cursor/grab jumps caused by MediaPipe swapping result.landmarks order.
 * On fresh acquisition, prefers the hand closest to frame center and closest to camera.
 */
export function selectPrimaryHandIndex(
  hands: ReadonlyArray<ReadonlyArray<Point2D>>,
  handedness: ReadonlyArray<ReadonlyArray<HandednessLike>> | undefined,
  lastAnchor: Point2D | null,
  lastHandedness: string | null,
  aspectRatio: number
): number {
  if (hands.length <= 1) return 0;

  if (!lastAnchor) {
    if (lastHandedness && handedness) {
      const matchedIdx = handedness.findIndex(
        (cats) => cats[0]?.categoryName === lastHandedness
      );
      if (matchedIdx !== -1 && matchedIdx < hands.length) {
        return matchedIdx;
      }
    }

    // Fresh acquisition with 2 hands: prefer the hand closer to center & larger (closer to cam)
    let bestIdx = 0;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < hands.length; i++) {
      if (!hasFullLandmarks(hands[i])) continue;
      const anchor = getPalmAnchor(hands[i]);
      const centerDist = Math.hypot(anchor.x - 0.5, anchor.y - 0.5);
      const scale = computePalmScale2D(hands[i], aspectRatio);
      const score = scale * 1.6 - centerDist;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  let bestIdx = 0;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < hands.length; i++) {
    if (!hasFullLandmarks(hands[i])) continue;
    const anchor = getPalmAnchor(hands[i]);
    const dist = dist2DAspect(anchor, lastAnchor, aspectRatio);
    const label = handedness?.[i]?.[0]?.categoryName ?? null;
    const handednessBonus = lastHandedness && label === lastHandedness ? -0.045 : 0;
    const score = dist + handednessBonus;

    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}
