import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  FilesetResolver,
  HandLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import { CAMERA_BOUNDS } from '../data/archiveItems';
import { clampCameraTarget, navigationRef } from '../store/navigationRef';
import type { GestureType, HandStatus } from '../types/archive';
import {
  OneEuroFilter,
  PALM_ZOOM_ENTER_DELTA,
  PALM_ZOOM_EXIT_DELTA,
  PINCH_ENTER_RATIO,
  PINCH_EXIT_RATIO,
  WORKSPACE_MARGIN_X,
  WORKSPACE_MARGIN_Y,
  clamp01,
  computeAdaptivePanDelta,
  computeDiveCruiseVelocityZ,
  computeDiveDirectBoostZ,
  computeDiveSteeringVelocity,
  computePalmScale2D,
  computePinchRatio,
  getMirroredPalmCenter,
  getPalmAnchor,
  hasFullLandmarks,
  isFistPose,
  isOpenPalmPose,
  mapToActiveWorkspace,
  selectPrimaryHandIndex,
} from '../utils/handTrackingMath';

interface UseHandTrackingOptions {
  enabled: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  previewCanvasRef: RefObject<HTMLCanvasElement | null>;
}

interface UseHandTrackingResult {
  status: HandStatus;
  errorMessage: string | null;
  activeGesture: GestureType;
  handCount: number;
}

const WASM_CDN_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// Adaptive One-Euro Filter tuning (steady at rest, crisp during brisk motion)
const CURSOR_MIN_CUTOFF = 1.6;
const CURSOR_BETA = 4.0;
const PALM_MIN_CUTOFF = 1.8;
const PALM_BETA = 3.5;
const SCALE_MIN_CUTOFF = 1.25;
const SCALE_BETA = 2.4;

// Tracking dropout & pose flicker resilience
const HAND_LOST_GRACE_MS = 260;
const FIST_RELEASE_GRACE_MS = 85;
const PINCH_RELEASE_GRACE_MS = 70;
const OPEN_PALM_RELEASE_GRACE_MS = 95;

// 1. Fist grab & move
const FIST_ENTER_HOLD_MS = 55;
const MAX_RELEASE_INERTIA_XY = 9.0;

// 2. Open palm dive & zoom
const PALM_ZOOM_IDLE_EXIT_MS = 165;
const PALM_XY_REANCHOR_SPEED = 0.013;
const MAX_RELEASE_INERTIA_Z = 4.5;

// 3. Pinch & hold to read
const PINCH_HOLD_TO_READ_MS = 420;
const PINCH_HOLD_MAX_DRIFT = 0.085;
const HOVER_MEMORY_MS = 180;
const READ_BADGE_DURATION_MS = 480;

// Gentle underwater-style coasting inertia after releasing grab or dive
const INERTIA_DRAG = 8.5;
const INERTIA_HOVER_DRAG = 18.0;
const INERTIA_EPSILON = 0.015;

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

function clearPreviewCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function drawPreviewSkeleton(
  canvas: HTMLCanvasElement,
  hands: NormalizedLandmark[][],
  primaryIdx: number,
  activeGesture: GestureType,
  pinchHoldProgress: number,
  diveVelocityZ: number
): void {
  // Skip 2D drawing work when the PIP preview is collapsed/hidden
  if (canvas.clientWidth === 0 || canvas.clientHeight === 0) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  for (let handIdx = 0; handIdx < hands.length; handIdx++) {
    const lm = hands[handIdx];
    if (!hasFullLandmarks(lm)) continue;

    const isPrimary = handIdx === primaryIdx;

    // Batched subtle bone connections (mirrored X to match video)
    ctx.strokeStyle = isPrimary
      ? 'rgba(243, 241, 236, 0.44)'
      : 'rgba(243, 241, 236, 0.16)';
    ctx.lineWidth = isPrimary ? 1.25 : 1;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo((1 - lm[a].x) * w, lm[a].y * h);
      ctx.lineTo((1 - lm[b].x) * w, lm[b].y * h);
    }
    ctx.stroke();

    if (!isPrimary) continue;

    if (activeGesture === 'grab') {
      // Highlight palm center for fist grab & move
      const palm = getMirroredPalmCenter(lm);
      const px = palm.x * w;
      const py = palm.y * h;
      ctx.fillStyle = 'rgba(212, 175, 55, 0.3)';
      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(px, py, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (activeGesture === 'palm-zoom') {
      // Highlight rigid palm triangle, open fingertips & dive depth-throttle ring
      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo((1 - lm[0].x) * w, lm[0].y * h);
      ctx.lineTo((1 - lm[5].x) * w, lm[5].y * h);
      ctx.lineTo((1 - lm[17].x) * w, lm[17].y * h);
      ctx.closePath();
      ctx.stroke();

      const palm = getMirroredPalmCenter(lm);
      const px = palm.x * w;
      const py = palm.y * h;
      const speedNorm = clamp01(Math.abs(diveVelocityZ) / 14.5);
      const divingDeeper = diveVelocityZ < -0.15;
      const surfacing = diveVelocityZ > 0.15;

      if (divingDeeper || surfacing) {
        const ringRadius = divingDeeper
          ? 7 + speedNorm * 10
          : 13 - speedNorm * 6;
        ctx.strokeStyle = divingDeeper
          ? 'rgba(212, 175, 55, 0.92)'
          : 'rgba(243, 241, 236, 0.85)';
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.arc(px, py, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = '#F3F1EC';
      ctx.beginPath();
      for (const tipIdx of [4, 8, 12, 16, 20]) {
        const x = (1 - lm[tipIdx].x) * w;
        const y = lm[tipIdx].y * h;
        ctx.moveTo(x + 2.5, y);
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      }
      ctx.fill();
    } else {
      // Hover / Pinch-hold: gauge line between thumb (#4) and index (#8)
      const tx = (1 - lm[4].x) * w;
      const ty = lm[4].y * h;
      const ix = (1 - lm[8].x) * w;
      const iy = lm[8].y * h;

      ctx.strokeStyle =
        activeGesture === 'pinch-hold' || activeGesture === 'read'
          ? '#E6C96E'
          : 'rgba(212, 175, 55, 0.7)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(ix, iy);
      ctx.stroke();

      ctx.fillStyle = '#F3F1EC';
      ctx.beginPath();
      ctx.arc(tx, ty, 3, 0, Math.PI * 2);
      ctx.moveTo(ix + 3, iy);
      ctx.arc(ix, iy, 3, 0, Math.PI * 2);
      ctx.fill();

      // Pinch-hold progress ring inside PIP preview
      if (pinchHoldProgress > 0.01) {
        const mx = (tx + ix) * 0.5;
        const my = (ty + iy) * 0.5;
        ctx.strokeStyle = '#D4AF37';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(
          mx,
          my,
          9,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * pinchHoldProgress
        );
        ctx.stroke();
      }
    }
  }
}

export function useHandTracking({
  enabled,
  videoRef,
  previewCanvasRef,
}: UseHandTrackingOptions): UseHandTrackingResult {
  const [status, setStatus] = useState<HandStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeGesture, setActiveGesture] = useState<GestureType>('none');
  const [handCount, setHandCount] = useState(0);

  const statusRef = useRef<HandStatus>('idle');
  const gestureUiRef = useRef<GestureType>('none');
  const handCountRef = useRef<number>(0);

  useEffect(() => {
    if (!enabled) {
      statusRef.current = 'idle';
      gestureUiRef.current = 'none';
      handCountRef.current = 0;
      setStatus('idle');
      setErrorMessage(null);
      setActiveGesture('none');
      setHandCount(0);
      clearPreviewCanvas(previewCanvasRef.current);
      navigationRef.cursorNDC.active = false;
      navigationRef.activeGesture = 'none';
      navigationRef.isPinching = false;
      navigationRef.pinchStrength = 0;
      navigationRef.pinchHoldProgress = 0;
      navigationRef.pendingTap = false;
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let stream: MediaStream | null = null;
    let landmarker: HandLandmarker | null = null;
    let lastVideoTime = -1;
    let lastVideoFrameNow = 0;
    let lastRafNow = 0;
    let lastDetectTimestampMs = 0;

    // Adaptive One-Euro filters for jitter-free aiming & responsive motion
    const cursorXFilter = new OneEuroFilter(CURSOR_MIN_CUTOFF, CURSOR_BETA);
    const cursorYFilter = new OneEuroFilter(CURSOR_MIN_CUTOFF, CURSOR_BETA);
    const palmXFilter = new OneEuroFilter(PALM_MIN_CUTOFF, PALM_BETA);
    const palmYFilter = new OneEuroFilter(PALM_MIN_CUTOFF, PALM_BETA);
    const palmScaleFilter = new OneEuroFilter(SCALE_MIN_CUTOFF, SCALE_BETA);

    // Filtered positions & primary-hand continuity state
    let smoothX = 0.5;
    let smoothY = 0.5;
    let smoothPalmX = 0.5;
    let smoothPalmY = 0.5;
    let hasCursorInit = false;
    let lastPrimaryAnchor: { x: number; y: number } | null = null;
    let lastPrimaryHandedness: string | null = null;
    let handLostSince: number | null = null;

    // Hover memory to catch fingertip dip right as thumb & index meet for pinch
    let lastHoveredId: string | null = null;
    let lastHoveredTime = 0;
    let lastHoveredCursor: { x: number; y: number } | null = null;

    // 1. Fist grab & move state
    let isGrabbing = false;
    let fistCandidateStartTime: number | null = null;
    let fistLostSince: number | null = null;
    let lastGrabX = 0.5;
    let lastGrabY = 0.5;
    let grabVelX = 0;
    let grabVelY = 0;

    // 2. Open palm diving & steering state
    let isOpenPalmActive = false;
    let isPalmZooming = false;
    let openPalmLostSince: number | null = null;
    let zoomAnchorLogScale: number | null = null;
    let lastZoomLogScale: number | null = null;
    let prevLogScale: number | null = null;
    let smoothLogScaleVel = 0;
    let lastZoomActivityTime = 0;
    let prevOpenPalmX: number | null = null;
    let prevOpenPalmY: number | null = null;
    let activeDiveVelocityZ = 0;
    let activeDiveSteerVx = 0;
    let activeDiveSteerVy = 0;

    // 3. Pinch & hold to read state
    let isPinching = false;
    let pinchLostSince: number | null = null;
    let pinchHoldStartTime: number | null = null;
    let pinchTargetId: string | null = null;
    let pinchLockedCursor: { x: number; y: number } | null = null;
    let hasTriggeredRead = false;
    let readBadgeUntil = 0;

    // Smooth post-release coasting inertia (updated at display refresh rate)
    let inertiaVx = 0;
    let inertiaVy = 0;
    let inertiaVz = 0;

    const clearInertia = () => {
      inertiaVx = 0;
      inertiaVy = 0;
      inertiaVz = 0;
    };

    const resetGrabState = () => {
      isGrabbing = false;
      fistCandidateStartTime = null;
      fistLostSince = null;
      grabVelX = 0;
      grabVelY = 0;
    };

    const resetPalmZoomState = () => {
      isOpenPalmActive = false;
      isPalmZooming = false;
      openPalmLostSince = null;
      palmScaleFilter.reset();
      zoomAnchorLogScale = null;
      lastZoomLogScale = null;
      prevLogScale = null;
      smoothLogScaleVel = 0;
      lastZoomActivityTime = 0;
      prevOpenPalmX = null;
      prevOpenPalmY = null;
      activeDiveVelocityZ = 0;
      activeDiveSteerVx = 0;
      activeDiveSteerVy = 0;
    };

    const resetPinchReadState = () => {
      isPinching = false;
      pinchLostSince = null;
      pinchHoldStartTime = null;
      pinchTargetId = null;
      pinchLockedCursor = null;
      hasTriggeredRead = false;
      navigationRef.pinchHoldProgress = 0;
      navigationRef.isPinching = false;
    };

    const resetAllTrackingState = () => {
      hasCursorInit = false;
      cursorXFilter.reset();
      cursorYFilter.reset();
      palmXFilter.reset();
      palmYFilter.reset();
      lastPrimaryAnchor = null;
      lastPrimaryHandedness = null;
      lastHoveredId = null;
      lastHoveredCursor = null;
      handLostSince = null;
      resetGrabState();
      resetPalmZoomState();
      resetPinchReadState();
      clearInertia();
      navigationRef.cursorNDC.active = false;
      navigationRef.pinchStrength = 0;
      navigationRef.pendingTap = false;
    };

    const updateStatus = (next: HandStatus) => {
      if (statusRef.current !== next) {
        statusRef.current = next;
        setStatus(next);
      }
    };

    const updateGestureUi = (next: GestureType) => {
      navigationRef.activeGesture = next;
      if (gestureUiRef.current !== next) {
        gestureUiRef.current = next;
        setActiveGesture(next);
      }
    };

    const syncCursorToNav = (x: number, y: number) => {
      const clampedX = clamp01(x);
      const clampedY = clamp01(y);
      navigationRef.screenCursor.x = clampedX;
      navigationRef.screenCursor.y = clampedY;
      navigationRef.cursorNDC.x = clampedX * 2 - 1;
      navigationRef.cursorNDC.y = -(clampedY * 2 - 1);
      navigationRef.cursorNDC.active = true;
    };

    const init = async () => {
      updateStatus('loading');
      setErrorMessage(null);

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Webcam access is not supported in this browser.');
        }

        // Request 30fps webcam stream (brighter exposure & lower noise than 60fps in dim rooms)
        // and initialize MediaPipe WASM in parallel
        const [mediaStream, vision] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: 'user',
              width: { ideal: 640 },
              height: { ideal: 480 },
              frameRate: { ideal: 30, max: 60 },
            },
            audio: false,
          }),
          FilesetResolver.forVisionTasks(WASM_CDN_URL),
        ]);

        if (cancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = mediaStream;

        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = mediaStream;
          await videoEl.play();
        }

        // Prefer GPU delegate, gracefully fall back to CPU
        try {
          landmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: MODEL_ASSET_URL,
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.5,
            minHandPresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          });
        } catch {
          landmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: MODEL_ASSET_URL,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.5,
            minHandPresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          });
        }

        if (cancelled) {
          landmarker.close();
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }

        updateStatus('no-hand');

        const detectLoop = () => {
          if (cancelled) return;
          rafId = requestAnimationFrame(detectLoop);

          const now = performance.now();
          const rafDtSec =
            lastRafNow > 0
              ? Math.min(0.08, Math.max(0.001, (now - lastRafNow) / 1000))
              : 1 / 60;
          lastRafNow = now;

          // ── 60–120fps Continuous Motion & Pinch Progress Step ────────────────
          // Runs every display frame (even between 30fps webcam frames) so diving,
          // steering, coasting inertia, and pinch rings stay buttery smooth.
          if (!navigationRef.isModalOpen) {
            if (isPalmZooming && handLostSince === null) {
              if (
                Math.abs(activeDiveVelocityZ) > 0.01 ||
                Math.abs(activeDiveSteerVx) > 0.01 ||
                Math.abs(activeDiveSteerVy) > 0.01
              ) {
                navigationRef.targetPos.z += activeDiveVelocityZ * rafDtSec;
                navigationRef.targetPos.x += activeDiveSteerVx * rafDtSec;
                navigationRef.targetPos.y += activeDiveSteerVy * rafDtSec;
                clampCameraTarget();
              }
            } else if (!isGrabbing && !isPinching) {
              const inertiaMag =
                Math.abs(inertiaVx) + Math.abs(inertiaVy) + Math.abs(inertiaVz);
              if (inertiaMag > INERTIA_EPSILON) {
                navigationRef.targetPos.x += inertiaVx * rafDtSec;
                navigationRef.targetPos.y += inertiaVy * rafDtSec;
                navigationRef.targetPos.z += inertiaVz * rafDtSec;
                clampCameraTarget();

                const drag =
                  navigationRef.hoveredId !== null ? INERTIA_HOVER_DRAG : INERTIA_DRAG;
                const decay = Math.exp(-rafDtSec * drag);
                inertiaVx *= decay;
                inertiaVy *= decay;
                inertiaVz *= decay;
              } else if (inertiaMag > 0) {
                clearInertia();
              }
            }

            // Smooth 60–120fps pinch-hold ring progression
            if (
              isPinching &&
              !hasTriggeredRead &&
              pinchHoldStartTime !== null &&
              pinchTargetId !== null &&
              handLostSince === null
            ) {
              const progress = Math.min(
                1,
                (now - pinchHoldStartTime) / PINCH_HOLD_TO_READ_MS
              );
              navigationRef.pinchHoldProgress = progress;
              if (progress >= 1) {
                hasTriggeredRead = true;
                navigationRef.pendingTap = true;
                navigationRef.pinchHoldProgress = 0;
                readBadgeUntil = now + READ_BADGE_DURATION_MS;
                clearInertia();
                updateGestureUi('read');
              }
            }
          } else {
            clearInertia();
          }

          // Check lost-hand grace expiration cleanly even if video frames stall
          if (handLostSince !== null && now - handLostSince >= HAND_LOST_GRACE_MS) {
            if (previewCanvasRef.current) {
              clearPreviewCanvas(previewCanvasRef.current);
            }
            updateStatus('no-hand');
            resetAllTrackingState();
            updateGestureUi('none');
          }

          // ── MediaPipe Inference Step (runs strictly on new webcam frames) ────
          const video = videoRef.current;
          if (!video || !landmarker || video.readyState < 2) return;
          if (video.currentTime === lastVideoTime) return;
          lastVideoTime = video.currentTime;

          const dtMs =
            lastVideoFrameNow > 0
              ? Math.min(100, Math.max(1, now - lastVideoFrameNow))
              : 1000 / 30;
          lastVideoFrameNow = now;
          const dtSec = dtMs / 1000;

          const aspectRatio =
            video.videoWidth > 0 && video.videoHeight > 0
              ? video.videoWidth / video.videoHeight
              : 4 / 3;

          // MediaPipe requires strictly monotonically increasing timestamps
          const detectTimestampMs = Math.max(
            lastDetectTimestampMs + 1,
            Math.round(now)
          );
          lastDetectTimestampMs = detectTimestampMs;

          let result;
          try {
            result = landmarker.detectForVideo(video, detectTimestampMs);
          } catch {
            return;
          }

          const hands = result.landmarks ?? [];
          const worldHands = result.worldLandmarks ?? [];
          const handedness = result.handedness;

          if (handCountRef.current !== hands.length) {
            handCountRef.current = hands.length;
            setHandCount(hands.length);
          }

          if (hands.length === 0) {
            if (handLostSince === null) {
              handLostSince = now;
              // Gently bleed off active dive cruise during brief dropout
              activeDiveVelocityZ = 0;
              activeDiveSteerVx = 0;
              activeDiveSteerVy = 0;
            }
            if (now - handLostSince < HAND_LOST_GRACE_MS) {
              return;
            }
            if (previewCanvasRef.current) {
              clearPreviewCanvas(previewCanvasRef.current);
            }
            updateStatus('no-hand');
            resetAllTrackingState();
            updateGestureUi('none');
            return;
          }

          // Hand recovered cleanly
          handLostSince = null;

          // Track a consistent primary hand even if MediaPipe reorders detected hands
          const primaryIdx = selectPrimaryHandIndex(
            hands,
            handedness,
            lastPrimaryAnchor,
            lastPrimaryHandedness,
            aspectRatio
          );
          const primary = hands[primaryIdx];
          if (!hasFullLandmarks(primary)) return;

          const primaryWorld = worldHands[primaryIdx];
          lastPrimaryAnchor = getPalmAnchor(primary);
          lastPrimaryHandedness =
            handedness?.[primaryIdx]?.[0]?.categoryName ?? lastPrimaryHandedness;

          updateStatus('tracking');

          // Smooth palm center mapped through active interaction box (same space as cursor)
          const rawPalm = getMirroredPalmCenter(primary);
          const mappedPalmX = mapToActiveWorkspace(rawPalm.x, WORKSPACE_MARGIN_X);
          const mappedPalmY = mapToActiveWorkspace(rawPalm.y, WORKSPACE_MARGIN_Y);
          smoothPalmX = palmXFilter.filter(mappedPalmX, dtSec);
          smoothPalmY = palmYFilter.filter(mappedPalmY, dtSec);

          // Mirrored fingertip cursor mapped through active interaction box
          const rawTipX = 1 - (primary[8].x * 0.72 + primary[4].x * 0.28);
          const rawTipY = primary[8].y * 0.72 + primary[4].y * 0.28;
          const rawCursorX = mapToActiveWorkspace(rawTipX, WORKSPACE_MARGIN_X);
          const rawCursorY = mapToActiveWorkspace(rawTipY, WORKSPACE_MARGIN_Y);

          const pinchRatio = computePinchRatio(primary, primaryWorld, aspectRatio);
          const pinchStrength = clamp01(1 - (pinchRatio - 0.22) / 0.65);
          navigationRef.pinchStrength = pinchStrength;

          const renderPreview = () => {
            if (previewCanvasRef.current) {
              drawPreviewSkeleton(
                previewCanvasRef.current,
                hands,
                primaryIdx,
                gestureUiRef.current,
                navigationRef.pinchHoldProgress,
                activeDiveVelocityZ
              );
            }
          };

          // Freeze spatial navigation while modal is open
          if (navigationRef.isModalOpen) {
            resetGrabState();
            resetPalmZoomState();
            resetPinchReadState();
            clearInertia();
            navigationRef.pendingTap = false;
            smoothX = cursorXFilter.filter(rawCursorX, dtSec);
            smoothY = cursorYFilter.filter(rawCursorY, dtSec);
            hasCursorInit = true;
            syncCursorToNav(smoothX, smoothY);
            updateGestureUi('hover');
            renderPreview();
            return;
          }

          // Remember recent hovered target so fingertip dip on pinch closure still hits
          if (!isPinching && !isGrabbing && navigationRef.hoveredId !== null) {
            lastHoveredId = navigationRef.hoveredId;
            lastHoveredTime = now;
            lastHoveredCursor = { x: smoothX, y: smoothY };
          }

          // Helper to update fingertip cursor with optional pinch-hold stabilization lock
          const updateFingertipCursor = () => {
            if (!hasCursorInit) {
              cursorXFilter.reanchor(rawCursorX);
              cursorYFilter.reanchor(rawCursorY);
              smoothX = rawCursorX;
              smoothY = rawCursorY;
              hasCursorInit = true;
            } else if (pinchLockedCursor) {
              const drift = Math.hypot(
                rawCursorX - pinchLockedCursor.x,
                rawCursorY - pinchLockedCursor.y
              );
              if (drift <= PINCH_HOLD_MAX_DRIFT) {
                smoothX = pinchLockedCursor.x;
                smoothY = pinchLockedCursor.y;
                cursorXFilter.reanchor(smoothX);
                cursorYFilter.reanchor(smoothY);
              } else {
                // User deliberately moved hand away during pinch -> unlock cursor
                pinchLockedCursor = null;
                pinchHoldStartTime = null;
                pinchTargetId = null;
                navigationRef.pinchHoldProgress = 0;
                smoothX = cursorXFilter.filter(rawCursorX, dtSec);
                smoothY = cursorYFilter.filter(rawCursorY, dtSec);
              }
            } else {
              smoothX = cursorXFilter.filter(rawCursorX, dtSec);
              smoothY = cursorYFilter.filter(rawCursorY, dtSec);
            }
            syncCursorToNav(smoothX, smoothY);
          };

          // Evaluate mutually-exclusive gesture state machine:
          // Priority: Active Grab -> Active Pinch-Hold -> Fist Entry -> Pinch Entry -> Open Palm Dive -> Hover

          // A. Continue active Fist Grab & Move
          if (isGrabbing) {
            const stillFist = isFistPose(primary, primaryWorld, aspectRatio, true);
            if (stillFist) {
              fistLostSince = null;
              const dx = smoothPalmX - lastGrabX;
              const dy = smoothPalmY - lastGrabY;
              const pan = computeAdaptivePanDelta(dx, dy, dtSec);

              if (pan.moved) {
                // Only advance anchor when motion passes deadzone so slow pans never get swallowed
                lastGrabX = smoothPalmX;
                lastGrabY = smoothPalmY;
                navigationRef.targetPos.x += pan.deltaX;
                navigationRef.targetPos.y += pan.deltaY;
                clampCameraTarget();

                const instVx = pan.deltaX / Math.max(0.012, dtSec);
                const instVy = pan.deltaY / Math.max(0.012, dtSec);
                grabVelX = grabVelX * 0.55 + instVx * 0.45;
                grabVelY = grabVelY * 0.55 + instVy * 0.45;
              } else {
                grabVelX *= 0.6;
                grabVelY *= 0.6;
              }

              // Track palm center on reticle while fist is closed
              smoothX = smoothPalmX;
              smoothY = smoothPalmY;
              cursorXFilter.reanchor(smoothX);
              cursorYFilter.reanchor(smoothY);
              hasCursorInit = true;
              syncCursorToNav(smoothX, smoothY);
              navigationRef.isPinching = false;
              navigationRef.pinchHoldProgress = 0;
              updateGestureUi('grab');
              renderPreview();
              return;
            }

            // Brief flicker grace so 1-frame landmark noise during fast pan doesn't drop grab
            if (fistLostSince === null) {
              fistLostSince = now;
            }
            if (now - fistLostSince < FIST_RELEASE_GRACE_MS) {
              updateGestureUi('grab');
              renderPreview();
              return;
            }

            // Fist released -> carry subtle smooth coasting inertia
            inertiaVx = Math.max(
              -MAX_RELEASE_INERTIA_XY,
              Math.min(MAX_RELEASE_INERTIA_XY, grabVelX * 0.42)
            );
            inertiaVy = Math.max(
              -MAX_RELEASE_INERTIA_XY,
              Math.min(MAX_RELEASE_INERTIA_XY, grabVelY * 0.42)
            );
            resetGrabState();
          }

          // B. Continue active Pinch & Hold to Read
          if (isPinching) {
            const stillPinching = pinchRatio < PINCH_EXIT_RATIO;
            if (stillPinching) {
              pinchLostSince = null;
            } else {
              if (pinchLostSince === null) {
                pinchLostSince = now;
              }
              if (now - pinchLostSince >= PINCH_RELEASE_GRACE_MS) {
                resetPinchReadState();
              }
            }

            if (isPinching) {
              updateFingertipCursor();
              navigationRef.isPinching = true;

              const currentHovered = navigationRef.hoveredId;
              if (!hasTriggeredRead) {
                if (currentHovered !== null) {
                  if (pinchTargetId !== currentHovered || pinchHoldStartTime === null) {
                    pinchTargetId = currentHovered;
                    pinchHoldStartTime = now;
                    pinchLockedCursor = { x: smoothX, y: smoothY };
                  }
                  const progress = Math.min(
                    1,
                    (now - pinchHoldStartTime) / PINCH_HOLD_TO_READ_MS
                  );
                  navigationRef.pinchHoldProgress = progress;

                  if (progress >= 1) {
                    hasTriggeredRead = true;
                    navigationRef.pendingTap = true;
                    navigationRef.pinchHoldProgress = 0;
                    readBadgeUntil = now + READ_BADGE_DURATION_MS;
                    clearInertia();
                    updateGestureUi('read');
                  } else {
                    updateGestureUi('pinch-hold');
                  }
                } else if (pinchLockedCursor === null) {
                  pinchTargetId = null;
                  pinchHoldStartTime = null;
                  navigationRef.pinchHoldProgress = 0;
                  updateGestureUi('pinch-hold');
                }
              } else if (now > readBadgeUntil) {
                updateGestureUi('pinch-hold');
              }

              renderPreview();
              return;
            }
          }

          // Update fingertip cursor for idle / entry evaluation
          updateFingertipCursor();

          // C. Check Fist Entry (with brief hold debounce)
          const fistNow = isFistPose(primary, primaryWorld, aspectRatio, false);
          if (fistNow) {
            resetPalmZoomState();
            clearInertia();
            if (fistCandidateStartTime === null) {
              fistCandidateStartTime = now;
            }
            if (now - fistCandidateStartTime >= FIST_ENTER_HOLD_MS) {
              isGrabbing = true;
              fistLostSince = null;
              lastGrabX = smoothPalmX;
              lastGrabY = smoothPalmY;
              grabVelX = 0;
              grabVelY = 0;
              smoothX = smoothPalmX;
              smoothY = smoothPalmY;
              cursorXFilter.reanchor(smoothX);
              cursorYFilter.reanchor(smoothY);
              syncCursorToNav(smoothX, smoothY);
              resetPinchReadState();
              updateGestureUi('grab');
              renderPreview();
              return;
            }
            if (now > readBadgeUntil) {
              updateGestureUi('hover');
            }
            renderPreview();
            return;
          }
          fistCandidateStartTime = null;

          // D. Check Pinch & Hold Entry (disjoint from fist)
          if (pinchRatio < PINCH_ENTER_RATIO) {
            resetPalmZoomState();
            clearInertia();
            isPinching = true;
            pinchLostSince = null;
            hasTriggeredRead = false;
            navigationRef.isPinching = true;

            const currentHovered = navigationRef.hoveredId;
            if (currentHovered !== null) {
              pinchTargetId = currentHovered;
              pinchHoldStartTime = now;
              pinchLockedCursor = { x: smoothX, y: smoothY };
              navigationRef.pinchHoldProgress = 0.02;
            } else if (
              lastHoveredId !== null &&
              lastHoveredCursor !== null &&
              now - lastHoveredTime <= HOVER_MEMORY_MS &&
              Math.hypot(
                smoothX - lastHoveredCursor.x,
                smoothY - lastHoveredCursor.y
              ) <= PINCH_HOLD_MAX_DRIFT
            ) {
              // Snap back onto the recently hovered card if fingertip dipped during pinch closure
              pinchTargetId = lastHoveredId;
              pinchHoldStartTime = now;
              pinchLockedCursor = {
                x: lastHoveredCursor.x,
                y: lastHoveredCursor.y,
              };
              smoothX = lastHoveredCursor.x;
              smoothY = lastHoveredCursor.y;
              cursorXFilter.reanchor(smoothX);
              cursorYFilter.reanchor(smoothY);
              syncCursorToNav(smoothX, smoothY);
              navigationRef.pinchHoldProgress = 0.02;
            } else {
              pinchTargetId = null;
              pinchHoldStartTime = null;
              pinchLockedCursor = null;
              navigationRef.pinchHoldProgress = 0;
            }

            updateGestureUi('pinch-hold');
            renderPreview();
            return;
          }

          // E. Check Open Palm Closer to Dive / Zoom (hybrid throttle + direct boost + steering)
          const openPalmNow = isOpenPalmPose(
            primary,
            primaryWorld,
            aspectRatio,
            isOpenPalmActive,
            pinchRatio
          );

          if (openPalmNow) {
            openPalmLostSince = null;
            isOpenPalmActive = true;

            const rawScale = computePalmScale2D(primary, aspectRatio);
            const filteredScale = palmScaleFilter.filter(rawScale, dtSec);
            const logScale = Math.log(Math.max(0.03, filteredScale));

            if (prevLogScale !== null) {
              const instLogVel = (logScale - prevLogScale) / Math.max(0.01, dtSec);
              smoothLogScaleVel = smoothLogScaleVel * 0.5 + instLogVel * 0.5;
            } else {
              smoothLogScaleVel = 0;
            }
            prevLogScale = logScale;

            const palmStepXY =
              prevOpenPalmX !== null && prevOpenPalmY !== null
                ? Math.hypot(smoothPalmX - prevOpenPalmX, smoothPalmY - prevOpenPalmY)
                : 0;
            prevOpenPalmX = smoothPalmX;
            prevOpenPalmY = smoothPalmY;

            if (zoomAnchorLogScale === null) {
              zoomAnchorLogScale = logScale;
              lastZoomLogScale = logScale;
              isPalmZooming = false;
            } else if (!isPalmZooming) {
              const deltaFromAnchor = logScale - zoomAnchorLogScale;
              if (Math.abs(deltaFromAnchor) >= PALM_ZOOM_ENTER_DELTA) {
                isPalmZooming = true;
                clearInertia();
                lastZoomLogScale =
                  zoomAnchorLogScale +
                  Math.sign(deltaFromAnchor) * (PALM_ZOOM_ENTER_DELTA * 0.65);
                lastZoomActivityTime = now;
              } else if (palmStepXY > PALM_XY_REANCHOR_SPEED) {
                // Gently re-anchor during lateral aiming sweeps to suppress lens-edge drift
                zoomAnchorLogScale += deltaFromAnchor * 0.24;
              } else if (Math.abs(deltaFromAnchor) < PALM_ZOOM_ENTER_DELTA * 0.75) {
                // Slowly track subtle posture shifts while hovering calmly in neutral zone
                zoomAnchorLogScale += deltaFromAnchor * 0.025;
              }
            }

            if (isPalmZooming && zoomAnchorLogScale !== null) {
              let logOffset = logScale - zoomAnchorLogScale;

              // Boundary catch-up: when pegged at deepest/shallowest Z wall, let anchor
              // catch up so pulling hand back immediately surfaces/dives cleanly
              if (
                navigationRef.targetPos.z <= CAMERA_BOUNDS.minZ + 0.02 &&
                logOffset > PALM_ZOOM_ENTER_DELTA
              ) {
                zoomAnchorLogScale += (logScale - PALM_ZOOM_ENTER_DELTA - zoomAnchorLogScale) * 0.25;
                logOffset = logScale - zoomAnchorLogScale;
              } else if (
                navigationRef.targetPos.z >= CAMERA_BOUNDS.maxZ - 0.02 &&
                logOffset < -PALM_ZOOM_ENTER_DELTA
              ) {
                zoomAnchorLogScale += (logScale + PALM_ZOOM_ENTER_DELTA - zoomAnchorLogScale) * 0.25;
                logOffset = logScale - zoomAnchorLogScale;
              }

              // 1. Snappy direct positional boost (only when pushing further in active dive direction)
              const deltaLog = logScale - (lastZoomLogScale ?? logScale);
              const directBoostZ = computeDiveDirectBoostZ(logOffset, deltaLog);
              if (Math.abs(directBoostZ) > 0.004) {
                navigationRef.targetPos.z += directBoostZ;
                clampCameraTarget();
                lastZoomLogScale = logScale;
              } else if (Math.sign(deltaLog) !== Math.sign(logOffset)) {
                // Track return-to-neutral cleanly so subsequent forward pushes stay crisp
                lastZoomLogScale = logScale;
              }

              // 2. Smooth continuous depth-cruise velocity + subtle X/Y dive steering
              activeDiveVelocityZ = computeDiveCruiseVelocityZ(
                logOffset,
                smoothLogScaleVel
              );
              const steer = computeDiveSteeringVelocity(
                smoothPalmX,
                smoothPalmY,
                activeDiveVelocityZ
              );
              activeDiveSteerVx = steer.vx;
              activeDiveSteerVy = steer.vy;

              if (
                Math.abs(logOffset) >= PALM_ZOOM_EXIT_DELTA ||
                Math.abs(activeDiveVelocityZ) > 0.25
              ) {
                lastZoomActivityTime = now;
              } else if (now - lastZoomActivityTime >= PALM_ZOOM_IDLE_EXIT_MS) {
                isPalmZooming = false;
                activeDiveVelocityZ = 0;
                activeDiveSteerVx = 0;
                activeDiveSteerVy = 0;
                zoomAnchorLogScale = logScale;
                lastZoomLogScale = logScale;
              }
            }

            if (isPalmZooming) {
              updateGestureUi('palm-zoom');
            } else if (now > readBadgeUntil) {
              updateGestureUi('hover');
            }

            renderPreview();
            return;
          }

          // Brief flicker grace when exiting an active dive so a 1-frame finger droop doesn't stutter
          if (isPalmZooming) {
            if (openPalmLostSince === null) {
              openPalmLostSince = now;
            }
            if (now - openPalmLostSince < OPEN_PALM_RELEASE_GRACE_MS) {
              updateGestureUi('palm-zoom');
              renderPreview();
              return;
            }

            // Carry soft residual dive coasting when relaxing hand out of a dive
            inertiaVz = Math.max(
              -MAX_RELEASE_INERTIA_Z,
              Math.min(MAX_RELEASE_INERTIA_Z, activeDiveVelocityZ * 0.35)
            );
          }

          // F. Neutral / intermediate hand pose -> Hover
          resetPalmZoomState();
          if (now > readBadgeUntil) {
            updateGestureUi('hover');
          }
          renderPreview();
        };

        rafId = requestAnimationFrame(detectLoop);
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Camera permission was denied. You can continue seamlessly with your mouse.'
            : err instanceof Error
              ? err.message
              : 'Unable to initialize hand tracking.';
        setErrorMessage(message);
        updateStatus('error');
      }
    };

    void init();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (landmarker) {
        landmarker.close();
        landmarker = null;
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      clearPreviewCanvas(previewCanvasRef.current);
      navigationRef.cursorNDC.active = false;
      navigationRef.isPinching = false;
      navigationRef.pinchStrength = 0;
      navigationRef.pinchHoldProgress = 0;
      navigationRef.pendingTap = false;
    };
  }, [enabled, videoRef, previewCanvasRef]);

  return { status, errorMessage, activeGesture, handCount };
}
