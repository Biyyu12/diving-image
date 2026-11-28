import { useEffect, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { clampCameraTarget, navigationRef } from '../../store/navigationRef';
import type { InputMode } from '../../types/archive';

interface SpatialCameraRigProps {
  inputMode: InputMode;
  interactiveGroupRef: RefObject<THREE.Group | null>;
  onHoverChange: (id: string | null) => void;
  onSelectObject: (id: string) => void;
}

function findArchiveIdFromObject(obj: THREE.Object3D | null): string | null {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    if (typeof curr.userData?.archiveId === 'string') {
      return curr.userData.archiveId;
    }
    curr = curr.parent;
  }
  return null;
}

export function SpatialCameraRig({
  inputMode,
  interactiveGroupRef,
  onHoverChange,
  onSelectObject,
}: SpatialCameraRigProps) {
  const { camera, gl } = useThree();
  const raycasterRef = useRef(new THREE.Raycaster());
  const ndcVecRef = useRef(new THREE.Vector2());
  const lastHandHoveredRef = useRef<string | null>(null);

  // Mouse pan & scroll zoom listeners attached directly to WebGL canvas
  useEffect(() => {
    const dom = gl.domElement;
    let isPointerDown = false;
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let downX = 0;
    let downY = 0;

    const handlePointerDown = (e: PointerEvent) => {
      if (navigationRef.inputMode !== 'mouse' || navigationRef.isModalOpen) return;
      if (e.button !== 0) return;
      isPointerDown = true;
      isDragging = false;
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const handlePointerMove = (e: PointerEvent) => {
      // Track normalized mouse position for subtle parallax
      const rect = dom.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && navigationRef.inputMode === 'mouse') {
        navigationRef.cursorNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        navigationRef.cursorNDC.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      }

      if (!isPointerDown || navigationRef.inputMode !== 'mouse' || navigationRef.isModalOpen) {
        return;
      }

      const totalMove = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (!isDragging && totalMove > 5) {
        isDragging = true;
        dom.style.cursor = 'grabbing';
      }

      if (isDragging) {
        const dx = (e.clientX - lastX) / Math.max(1, window.innerWidth);
        const dy = (e.clientY - lastY) / Math.max(1, window.innerHeight);
        navigationRef.targetPos.x -= dx * 20;
        navigationRef.targetPos.y += dy * 13;
        clampCameraTarget();
      }

      lastX = e.clientX;
      lastY = e.clientY;
    };

    const handlePointerUp = () => {
      if (isPointerDown) {
        isPointerDown = false;
        isDragging = false;
        if (navigationRef.inputMode === 'mouse') {
          dom.style.cursor = navigationRef.hoveredId ? 'pointer' : 'grab';
        }
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (navigationRef.inputMode !== 'mouse' || navigationRef.isModalOpen) return;
      e.preventDefault();
      // Scroll down dives deeper into the archive (-Z); scroll up pulls back (+Z)
      navigationRef.targetPos.z -= e.deltaY * 0.0115;
      clampCameraTarget();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (navigationRef.isModalOpen || navigationRef.inputMode === 'onboarding') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const step = 1.4;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        navigationRef.targetPos.x -= step;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        navigationRef.targetPos.x += step;
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        navigationRef.targetPos.z -= step * 1.3;
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        navigationRef.targetPos.z += step * 1.3;
      } else {
        return;
      }
      clampCameraTarget();
    };

    dom.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    dom.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      dom.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      dom.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [gl]);

  // Update cursor style on mode change
  useEffect(() => {
    gl.domElement.style.cursor = inputMode === 'mouse' ? 'grab' : 'default';
  }, [gl, inputMode]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);

    // 1. Subtle idle floating motion during onboarding screen
    if (inputMode === 'onboarding') {
      const t = state.clock.elapsedTime;
      const driftX = Math.sin(t * 0.22) * 1.4;
      const driftY = Math.cos(t * 0.18) * 0.65;
      const driftZ = 7.2 + Math.sin(t * 0.14) * 1.2;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, driftX, 2.5, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, driftY, 2.5, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, driftZ, 2.5, dt);
      camera.rotation.x = THREE.MathUtils.damp(camera.rotation.x, 0, 3, dt);
      camera.rotation.y = THREE.MathUtils.damp(camera.rotation.y, -driftX * 0.02, 3, dt);
      return;
    }

    // 2. Smooth damped camera interpolation toward navigation target
    camera.position.x = THREE.MathUtils.damp(
      camera.position.x,
      navigationRef.targetPos.x,
      5.2,
      dt
    );
    camera.position.y = THREE.MathUtils.damp(
      camera.position.y,
      navigationRef.targetPos.y,
      5.2,
      dt
    );
    camera.position.z = THREE.MathUtils.damp(
      camera.position.z,
      navigationRef.targetPos.z,
      5.0,
      dt
    );

    navigationRef.currentPos.x = camera.position.x;
    navigationRef.currentPos.y = camera.position.y;
    navigationRef.currentPos.z = camera.position.z;

    // Gentle museum gallery parallax tilt toward cursor/hand
    const tiltX = navigationRef.isModalOpen ? 0 : navigationRef.cursorNDC.y * 0.045;
    const tiltY = navigationRef.isModalOpen ? 0 : -navigationRef.cursorNDC.x * 0.055;
    camera.rotation.x = THREE.MathUtils.damp(camera.rotation.x, tiltX, 4, dt);
    camera.rotation.y = THREE.MathUtils.damp(camera.rotation.y, tiltY, 4, dt);

    // 3. Hand-tracking virtual cursor 3D raycasting + Tap selection
    if (inputMode === 'hand' && !navigationRef.isModalOpen) {
      let nextHover: string | null = null;

      if (navigationRef.cursorNDC.active && interactiveGroupRef.current) {
        ndcVecRef.current.set(navigationRef.cursorNDC.x, navigationRef.cursorNDC.y);
        raycasterRef.current.setFromCamera(ndcVecRef.current, camera);
        const hits = raycasterRef.current.intersectObjects(
          interactiveGroupRef.current.children,
          true
        );

        for (const hit of hits) {
          const foundId = findArchiveIdFromObject(hit.object);
          if (foundId) {
            nextHover = foundId;
            break;
          }
        }
      }

      if (nextHover !== lastHandHoveredRef.current) {
        lastHandHoveredRef.current = nextHover;
        navigationRef.hoveredId = nextHover;
        onHoverChange(nextHover);
      }

      if (navigationRef.pendingTap) {
        navigationRef.pendingTap = false;
        if (nextHover) {
          onSelectObject(nextHover);
        }
      }
    } else if (lastHandHoveredRef.current !== null) {
      lastHandHoveredRef.current = null;
    }
  });

  return null;
}
