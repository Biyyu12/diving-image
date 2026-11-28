import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OneEuroFilter,
  PALM_CRUISE_ENTER_DELTA,
  PALM_CRUISE_MAX_SPEED,
  PINCH_ENTER_RATIO,
  WORKSPACE_MARGIN_X,
  computeAdaptivePanDelta,
  computeDiveCruiseVelocityZ,
  computeDiveDirectBoostZ,
  computeDiveSteeringVelocity,
  computePalmScale2D,
  computePinchRatio,
  isFistPose,
  isOpenPalmPose,
  mapToActiveWorkspace,
  selectPrimaryHandIndex,
  type Point2D,
  type Point3D,
} from '../src/utils/handTrackingMath.ts';

function makeHand3D(overrides: Partial<Record<number, Point3D>> = {}): Point3D[] {
  // Default: relaxed open right hand facing camera in metric world coordinates (~meters)
  const pts: Point3D[] = [
    { x: 0.0, y: 0.0, z: 0.0 },      // 0 wrist
    { x: -0.03, y: 0.02, z: 0.0 },   // 1 thumb cmc
    { x: -0.055, y: 0.045, z: 0.0 }, // 2 thumb mcp
    { x: -0.075, y: 0.07, z: 0.0 },  // 3 thumb ip
    { x: -0.09, y: 0.095, z: 0.0 },  // 4 thumb tip
    { x: -0.035, y: 0.09, z: 0.0 },  // 5 index mcp
    { x: -0.038, y: 0.135, z: 0.0 }, // 6 index pip
    { x: -0.04, y: 0.16, z: 0.0 },   // 7 index dip
    { x: -0.042, y: 0.185, z: 0.0 }, // 8 index tip
    { x: -0.008, y: 0.095, z: 0.0 }, // 9 middle mcp
    { x: -0.008, y: 0.145, z: 0.0 }, // 10 middle pip
    { x: -0.008, y: 0.172, z: 0.0 }, // 11 middle dip
    { x: -0.008, y: 0.198, z: 0.0 }, // 12 middle tip
    { x: 0.018, y: 0.09, z: 0.0 },   // 13 ring mcp
    { x: 0.02, y: 0.136, z: 0.0 },   // 14 ring pip
    { x: 0.022, y: 0.162, z: 0.0 },  // 15 ring dip
    { x: 0.024, y: 0.186, z: 0.0 },  // 16 ring tip
    { x: 0.042, y: 0.08, z: 0.0 },   // 17 pinky mcp
    { x: 0.046, y: 0.118, z: 0.0 },  // 18 pinky pip
    { x: 0.049, y: 0.138, z: 0.0 },  // 19 pinky dip
    { x: 0.052, y: 0.156, z: 0.0 },  // 20 pinky tip
  ];

  for (const [idxStr, pt] of Object.entries(overrides)) {
    const idx = Number(idxStr);
    if (pt) pts[idx] = pt;
  }
  return pts;
}

function makeDummy2D(centerX = 0.5, centerY = 0.5, scale = 0.18): Point2D[] {
  const pts: Point2D[] = Array.from({ length: 21 }, () => ({ x: centerX, y: centerY }));
  pts[0] = { x: centerX, y: centerY + scale * 0.5 };
  pts[5] = { x: centerX - scale * 0.35, y: centerY - scale * 0.45 };
  pts[9] = { x: centerX, y: centerY - scale * 0.5 };
  pts[13] = { x: centerX + scale * 0.25, y: centerY - scale * 0.45 };
  pts[17] = { x: centerX + scale * 0.45, y: centerY - scale * 0.35 };
  return pts;
}

test('OneEuroFilter dampens small jitter at rest while responding rapidly to fast sweeps', () => {
  const filter = new OneEuroFilter(1.6, 4.0);
  const dt = 1 / 30;

  filter.filter(0.5, dt);
  // Alternating small jitter around 0.5 (+/- 0.008)
  let maxDeviation = 0;
  for (let i = 0; i < 20; i++) {
    const noisy = 0.5 + (i % 2 === 0 ? 0.008 : -0.008);
    const out = filter.filter(noisy, dt);
    maxDeviation = Math.max(maxDeviation, Math.abs(out - 0.5));
  }
  assert.ok(maxDeviation < 0.004, `Expected jitter dampened < 0.004, got ${maxDeviation}`);

  // Fast sweep from 0.5 -> 0.85 over 4 frames should catch up briskly
  let out = 0.5;
  for (let i = 0; i < 4; i++) {
    out = filter.filter(0.85, dt);
  }
  assert.ok(out > 0.78, `Expected fast sweep to catch up > 0.78, got ${out}`);
});

test('mapToActiveWorkspace remaps comfortable inner box cleanly to full 0..1 edges', () => {
  assert.equal(mapToActiveWorkspace(WORKSPACE_MARGIN_X, WORKSPACE_MARGIN_X), 0);
  assert.equal(mapToActiveWorkspace(1 - WORKSPACE_MARGIN_X, WORKSPACE_MARGIN_X), 1);
  assert.ok(Math.abs(mapToActiveWorkspace(0.5, WORKSPACE_MARGIN_X) - 0.5) < 1e-9);
  assert.equal(mapToActiveWorkspace(0.02, WORKSPACE_MARGIN_X), 0);
  assert.equal(mapToActiveWorkspace(0.98, WORKSPACE_MARGIN_X), 1);
});

test('computePalmScale2D resists pitch foreshortening better than pure wrist-to-knuckle distance', () => {
  const flatPalm = makeDummy2D(0.5, 0.5, 0.2);
  const pitchedPalm = makeDummy2D(0.5, 0.5, 0.2);
  // Pitch hand forward so wrist-to-knuckles foreshortens by 40%, while palm width stays intact
  pitchedPalm[0] = { x: 0.5, y: 0.5 + 0.2 * 0.5 * 0.4 };
  pitchedPalm[9] = { x: 0.5, y: 0.5 - 0.2 * 0.5 * 0.4 };

  const flatScale = computePalmScale2D(flatPalm, 4 / 3);
  const pitchedScale = computePalmScale2D(pitchedPalm, 4 / 3);
  const ratio = pitchedScale / flatScale;
  assert.ok(ratio > 0.82, `Expected tilt-resistant scale to retain >82% under pitch, got ${(ratio * 100).toFixed(1)}%`);
});

test('diving throttle dives deeper when closer, brakes on retraction, and surfaces when pulled back', () => {
  // Neutral deadband -> zero velocity
  assert.equal(computeDiveCruiseVelocityZ(PALM_CRUISE_ENTER_DELTA * 0.5, 0), 0);

  // Push closer -> negative Z velocity (diving deeper into gallery)
  const diveMed = computeDiveCruiseVelocityZ(0.22, 0.05);
  assert.ok(diveMed < -2 && diveMed > -PALM_CRUISE_MAX_SPEED);

  // Pull palm back toward neutral while still in positive offset -> active braking!
  const braked = computeDiveCruiseVelocityZ(0.22, -0.35);
  assert.ok(Math.abs(braked) < Math.abs(diveMed) * 0.3, 'Retracting palm should brake dive smoothly');

  // Pull further back past neutral -> positive Z velocity (surfacing / zooming out)
  const surface = computeDiveCruiseVelocityZ(-0.22, -0.05);
  assert.ok(surface > 2, `Expected positive surfacing velocity, got ${surface}`);

  // Direct boost fires ONLY when pushing further in active direction (zero rubber-band on return)
  assert.ok(computeDiveDirectBoostZ(0.2, 0.03) < 0);
  assert.equal(computeDiveDirectBoostZ(0.2, -0.03), 0);
  assert.ok(computeDiveDirectBoostZ(-0.2, -0.03) > 0);
  assert.equal(computeDiveDirectBoostZ(-0.2, 0.03), 0);
});

test('dive steering stays straight inside center deadzone and curves smoothly off-center', () => {
  // Centered hand while diving -> pure straight Z dive
  const straight = computeDiveSteeringVelocity(0.54, 0.47, -8);
  assert.deepEqual(straight, { vx: 0, vy: 0 });

  // Hand shifted right & downward while diving deeper -> steers +X, -Y (world Y up)
  const rightDown = computeDiveSteeringVelocity(0.85, 0.78, -8);
  assert.ok(rightDown.vx > 0.5, `Expected positive vx, got ${rightDown.vx}`);
  assert.ok(rightDown.vy < -0.3, `Expected negative vy, got ${rightDown.vy}`);

  // Idle / non-diving -> zero steering
  assert.deepEqual(computeDiveSteeringVelocity(0.9, 0.1, 0), { vx: 0, vy: 0 });
});

test('pose detection tolerates relaxed open palm and cleanly separates fist vs pinch', () => {
  const lm2d = makeDummy2D();

  // Natural open palm with slightly relaxed/curled pinky should still register as open palm
  const relaxedOpenHand = makeHand3D({
    20: { x: 0.048, y: 0.105, z: 0.01 }, // relaxed pinky
  });
  const openPinchRatio = computePinchRatio(lm2d, relaxedOpenHand, 4 / 3);
  assert.equal(isOpenPalmPose(lm2d, relaxedOpenHand, 4 / 3, false, openPinchRatio), true);
  assert.equal(isFistPose(lm2d, relaxedOpenHand, 4 / 3, false), false);

  // Pinching (thumb & index touching, middle/ring/pinky extended) must NOT trigger fist or open palm
  const pinchHand = makeHand3D({
    4: { x: -0.038, y: 0.145, z: 0.0 },
    8: { x: -0.036, y: 0.15, z: 0.0 },
  });
  const pinchRatio = computePinchRatio(lm2d, pinchHand, 4 / 3);
  assert.ok(pinchRatio < PINCH_ENTER_RATIO, `Expected pinch ratio < ${PINCH_ENTER_RATIO}, got ${pinchRatio}`);
  assert.equal(isFistPose(lm2d, pinchHand, 4 / 3, false), false);
  assert.equal(isOpenPalmPose(lm2d, pinchHand, 4 / 3, false, pinchRatio), false);

  // Closed fist (all 4 fingertips curled toward palm) must trigger fist and not open palm
  const fistHand = makeHand3D({
    8: { x: -0.03, y: 0.078, z: 0.01 },
    12: { x: -0.008, y: 0.08, z: 0.01 },
    16: { x: 0.016, y: 0.076, z: 0.01 },
    20: { x: 0.038, y: 0.07, z: 0.01 },
  });
  const fistPinchRatio = computePinchRatio(lm2d, fistHand, 4 / 3);
  assert.equal(isFistPose(lm2d, fistHand, 4 / 3, false), true);
  assert.equal(isOpenPalmPose(lm2d, fistHand, 4 / 3, false, fistPinchRatio), false);
});

test('adaptive pan delta preserves slow precision motion and boosts fast sweeps', () => {
  // Below tiny deadzone -> reports moved=false so caller preserves anchor (never swallows slow drags!)
  const tiny = computeAdaptivePanDelta(0.0005, 0, 1 / 30);
  assert.equal(tiny.moved, false);

  // Slow drag vs fast sweep: fast sweep yields higher gain per unit distance
  const slow = computeAdaptivePanDelta(0.01, 0, 1 / 30);
  const fast = computeAdaptivePanDelta(0.08, 0, 1 / 30);
  assert.equal(slow.moved, true);
  assert.equal(fast.moved, true);

  const slowGainPerUnit = Math.abs(slow.deltaX) / 0.01;
  const fastGainPerUnit = Math.abs(fast.deltaX) / 0.08;
  assert.ok(fastGainPerUnit > slowGainPerUnit * 1.25, 'Fast sweep should smoothly accelerate pan gain');
});

test('selectPrimaryHandIndex prefers centered closer hand on fresh acquisition and stays sticky', () => {
  const edgeSmallHand = makeDummy2D(0.08, 0.88, 0.12);
  const centerCloseHand = makeDummy2D(0.52, 0.48, 0.22);

  // Fresh acquisition (no lastAnchor) picks centered/closer hand even if it is at index 1
  const chosen = selectPrimaryHandIndex(
    [edgeSmallHand, centerCloseHand],
    undefined,
    null,
    null,
    4 / 3
  );
  assert.equal(chosen, 1);

  // Subsequent frame with swapped MediaPipe ordering keeps tracking the same hand
  const sticky = selectPrimaryHandIndex(
    [centerCloseHand, edgeSmallHand],
    [[{ categoryName: 'Right' }], [{ categoryName: 'Left' }]],
    { x: 0.51, y: 0.49 },
    'Right',
    4 / 3
  );
  assert.equal(sticky, 0);
});
