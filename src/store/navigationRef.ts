import { CAMERA_BOUNDS, INITIAL_CAMERA_POS } from '../data/archiveItems';
import type { GestureType, InputMode } from '../types/archive';

export interface NavigationMutableState {
  targetPos: { x: number; y: number; z: number };
  currentPos: { x: number; y: number; z: number };
  /** Normalized Device Coordinates (-1..1) for 3D raycasting */
  cursorNDC: { x: number; y: number; active: boolean };
  /** Screen coordinates (0..1) for smooth virtual reticle positioning */
  screenCursor: { x: number; y: number };
  hoveredId: string | null;
  activeGesture: GestureType;
  pinchStrength: number; // 0 (open) .. 1 (pinched)
  /** 0..1 hold progress while pinching over an archive card to open/read */
  pinchHoldProgress: number;
  isPinching: boolean;
  /** Flag consumed inside R3F useFrame to open the currently hovered card/coin */
  pendingTap: boolean;
  isModalOpen: boolean;
  inputMode: InputMode;
}

/**
 * Shared mutable store read at 60fps inside Three.js useFrame and updated by
 * MediaPipe HandLandmarker or mouse events without triggering React re-renders.
 */
export const navigationRef: NavigationMutableState = {
  targetPos: { ...INITIAL_CAMERA_POS },
  currentPos: { ...INITIAL_CAMERA_POS },
  cursorNDC: { x: 0, y: 0, active: false },
  screenCursor: { x: 0.5, y: 0.5 },
  hoveredId: null,
  activeGesture: 'none',
  pinchStrength: 0,
  pinchHoldProgress: 0,
  isPinching: false,
  pendingTap: false,
  isModalOpen: false,
  inputMode: 'onboarding',
};

export function clampCameraTarget(): void {
  navigationRef.targetPos.x = Math.max(
    CAMERA_BOUNDS.minX,
    Math.min(CAMERA_BOUNDS.maxX, navigationRef.targetPos.x)
  );
  navigationRef.targetPos.y = Math.max(
    CAMERA_BOUNDS.minY,
    Math.min(CAMERA_BOUNDS.maxY, navigationRef.targetPos.y)
  );
  navigationRef.targetPos.z = Math.max(
    CAMERA_BOUNDS.minZ,
    Math.min(CAMERA_BOUNDS.maxZ, navigationRef.targetPos.z)
  );
}

export function resetCameraTarget(): void {
  navigationRef.targetPos.x = INITIAL_CAMERA_POS.x;
  navigationRef.targetPos.y = INITIAL_CAMERA_POS.y;
  navigationRef.targetPos.z = INITIAL_CAMERA_POS.z;
}
