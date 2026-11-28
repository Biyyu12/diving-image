import { useCallback, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Sparkles } from '@react-three/drei';
import * as THREE from 'three';
import { ARCHIVE_ITEMS, INITIAL_CAMERA_POS } from '../../data/archiveItems';
import type { InputMode } from '../../types/archive';
import { navigationRef } from '../../store/navigationRef';
import { ArchiveCard3D } from './ArchiveCard3D';
import { SpatialCameraRig } from './SpatialCameraRig';

interface SpatialSceneProps {
  inputMode: InputMode;
  onSelectArchive: (id: string) => void;
}

export function SpatialScene({
  inputMode,
  onSelectArchive,
}: SpatialSceneProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const interactiveGroupRef = useRef<THREE.Group>(null);

  const handleHoverChange = useCallback((id: string | null) => {
    navigationRef.hoveredId = id;
    setHoveredId(id);
  }, []);

  return (
    <div className="fixed inset-0 h-full w-full bg-[#F6F4EF]">
      <Canvas
        dpr={[1, 2]}
        camera={{
          fov: 52,
          near: 0.25,
          far: 70,
          position: [INITIAL_CAMERA_POS.x, INITIAL_CAMERA_POS.y, INITIAL_CAMERA_POS.z],
        }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
      >
        <color attach="background" args={['#F6F4EF']} />
        <fog attach="fog" args={['#F6F4EF', 15, 42]} />

        {/* Soft museum daylight gallery lighting */}
        <ambientLight intensity={1.15} color="#FFFDF9" />
        <directionalLight position={[6, 10, 12]} intensity={1.35} color="#FFFBF0" />
        <directionalLight position={[-8, -5, -10]} intensity={0.6} color="#E2E8F0" />

        {/* Delicate floating warm bronze dust motes for spatial depth cue */}
        <Sparkles
          count={85}
          scale={[32, 18, 36]}
          position={[0, 0, -14]}
          size={1.3}
          speed={0.16}
          opacity={0.34}
          color="#A68B4B"
        />

        {/* Interactive 3D archive gallery */}
        <group ref={interactiveGroupRef}>
          {ARCHIVE_ITEMS.map((item) => (
            <ArchiveCard3D
              key={item.id}
              item={item}
              isHovered={hoveredId === item.id}
              onHoverChange={handleHoverChange}
              onSelect={onSelectArchive}
            />
          ))}
        </group>

        <SpatialCameraRig
          inputMode={inputMode}
          interactiveGroupRef={interactiveGroupRef}
          onHoverChange={handleHoverChange}
          onSelectObject={onSelectArchive}
        />
      </Canvas>
    </div>
  );
}
