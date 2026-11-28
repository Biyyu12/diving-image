import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import type { ArchiveItem } from '../../types/archive';
import { getArchiveArtworkUrl } from '../../utils/placeholderArt';
import { getCachedTexture, subscribeTextureLoad } from '../../utils/textureCache';
import { navigationRef } from '../../store/navigationRef';

interface ArchiveCard3DProps {
  item: ArchiveItem;
  isHovered: boolean;
  onHoverChange: (id: string | null) => void;
  onSelect: (id: string) => void;
}

const CARD_BASE_HEIGHT = 2.4;
const MIN_ASPECT_RATIO = 0.5;
const MAX_ASPECT_RATIO = 2.0;

// Shared unit geometries (never destroyed/recreated when poster aspect ratio resolves)
const unitPlaneGeo = new THREE.PlaneGeometry(1, 1);
const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);

function clampAspect(ratio: number): number {
  return Math.min(MAX_ASPECT_RATIO, Math.max(MIN_ASPECT_RATIO, ratio));
}

export const ArchiveCard3D = memo(function ArchiveCard3D({
  item,
  isHovered,
  onHoverChange,
  onSelect,
}: ArchiveCard3DProps) {
  const groupRef = useRef<THREE.Group>(null);
  const borderMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const url = getArchiveArtworkUrl(item);
  const texEntry = useMemo(() => getCachedTexture(url), [url]);

  const [isLoaded, setIsLoaded] = useState(texEntry.loaded);
  const [resolvedRatio, setResolvedRatio] = useState(() =>
    texEntry.naturalAspect ? clampAspect(texEntry.naturalAspect) : item.aspectRatio
  );

  useEffect(() => {
    if (texEntry.loaded) {
      setIsLoaded(true);
      if (texEntry.naturalAspect) {
        setResolvedRatio(clampAspect(texEntry.naturalAspect));
      }
      return;
    }

    setIsLoaded(false);
    setResolvedRatio(item.aspectRatio);

    return subscribeTextureLoad(texEntry, () => {
      setIsLoaded(true);
      if (texEntry.naturalAspect) {
        setResolvedRatio(clampAspect(texEntry.naturalAspect));
      }
    });
  }, [texEntry, item.aspectRatio]);

  const width = CARD_BASE_HEIGHT * resolvedRatio;
  const height = CARD_BASE_HEIGHT;

  // Smooth hover elevation, scale & subtle floating breath
  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;

    const floatY =
      Math.sin(state.clock.elapsedTime * 0.55 + item.seed * 0.01) * 0.045;
    const targetZ = item.position[2] + (isHovered ? 0.52 : 0);
    const targetScale = isHovered ? 1.045 : 1;

    group.position.z = THREE.MathUtils.damp(group.position.z, targetZ, 7, delta);
    group.position.y = THREE.MathUtils.damp(
      group.position.y,
      item.position[1] + floatY,
      5,
      delta
    );
    const nextScale = THREE.MathUtils.damp(group.scale.x, targetScale, 8, delta);
    group.scale.setScalar(nextScale);

    if (borderMatRef.current) {
      borderMatRef.current.opacity = THREE.MathUtils.damp(
        borderMatRef.current.opacity,
        isHovered ? 0.65 : 0.16,
        8,
        delta
      );
    }
  });

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    if (navigationRef.inputMode !== 'mouse' || navigationRef.isModalOpen) return;
    e.stopPropagation();
    onHoverChange(item.id);
    document.body.style.cursor = 'pointer';
  };

  const handlePointerOut = () => {
    if (navigationRef.inputMode !== 'mouse') return;
    onHoverChange(null);
    document.body.style.cursor = 'grab';
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (navigationRef.inputMode !== 'mouse' || navigationRef.isModalOpen) return;
    // Ignore drags — SpatialCameraRig sets delta check via pointer travel
    if (e.delta > 6) return;
    e.stopPropagation();
    onSelect(item.id);
  };

  return (
    <group
      ref={groupRef}
      position={[item.position[0], item.position[1], item.position[2]]}
      userData={{ archiveId: item.id }}
    >
      {/* Hairline gallery mount border (clean Z separation + depthWrite=false prevents Z-fighting) */}
      <mesh
        geometry={unitPlaneGeo}
        position={[0, 0, -0.055]}
        scale={[width + 0.09, height + 0.09, 1]}
      >
        <meshBasicMaterial
          ref={borderMatRef}
          color={isHovered ? '#9E781C' : '#181715'}
          transparent
          opacity={0.16}
          depthWrite={false}
        />
      </mesh>

      {/* Solid light archival backing plate (front face at z = 0.000, back face at z = -0.030) */}
      <mesh
        geometry={unitBoxGeo}
        position={[0, 0, -0.015]}
        scale={[width + 0.04, height + 0.04, 0.03]}
      >
        <meshStandardMaterial color="#E6E2D8" roughness={0.85} metalness={0.05} />
      </mesh>

      {/* Archival artwork surface cleanly offset at z = +0.025 (zero Z-fighting with backing plate) */}
      <mesh
        geometry={unitPlaneGeo}
        position={[0, 0, 0.025]}
        scale={[width, height, 1]}
        userData={{ archiveId: item.id }}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
        onClick={handleClick}
      >
        <meshBasicMaterial
          map={isLoaded ? texEntry.texture : null}
          color={isLoaded ? '#ffffff' : '#F4F1EA'}
          toneMapped={false}
        />
      </mesh>

      {/* Minimal editorial micro-caption beneath frame */}
      <Text
        position={[-width / 2, -height / 2 - 0.16, 0.032]}
        anchorX="left"
        anchorY="top"
        fontSize={0.095}
        letterSpacing={0.08}
        color={isHovered ? '#181715' : '#6A655D'}
        fillOpacity={isHovered ? 0.96 : 0.62}
      >
        {`${item.catalogId}  ·  ${item.year}`}
      </Text>
    </group>
  );
});
