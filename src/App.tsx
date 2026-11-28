import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ARCHIVE_ITEMS } from './data/archiveItems';
import type { InputMode } from './types/archive';
import { navigationRef } from './store/navigationRef';
import { useHandTracking } from './hooks/useHandTracking';
import { SpatialScene } from './components/scene/SpatialScene';
import { OnboardingScreen } from './components/ui/OnboardingScreen';
import { HudOverlay } from './components/ui/HudOverlay';
import { ArchiveDetailModal } from './components/ui/ArchiveDetailModal';

export default function App() {
  const [inputMode, setInputMode] = useState<InputMode>('onboarding');
  const [selectedArchiveId, setSelectedArchiveId] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const isAnyModalOpen = selectedArchiveId !== null;

  // Sync React UI state to mutable 60fps navigation store
  useEffect(() => {
    navigationRef.inputMode = inputMode;
  }, [inputMode]);

  useEffect(() => {
    navigationRef.isModalOpen = isAnyModalOpen;
  }, [isAnyModalOpen]);

  const { status: handStatus, errorMessage: handError, activeGesture } = useHandTracking({
    enabled: inputMode === 'hand',
    videoRef,
    previewCanvasRef,
  });

  const selectedArchiveItem = useMemo(
    () => ARCHIVE_ITEMS.find((item) => item.id === selectedArchiveId) ?? null,
    [selectedArchiveId]
  );

  const handleSelectArchive = useCallback((id: string) => {
    setSelectedArchiveId(id);
  }, []);

  const handleNavigateArchive = useCallback((direction: 'prev' | 'next') => {
    setSelectedArchiveId((currentId) => {
      if (!currentId) return null;
      const idx = ARCHIVE_ITEMS.findIndex((item) => item.id === currentId);
      if (idx === -1) return currentId;
      const nextIdx =
        direction === 'next'
          ? (idx + 1) % ARCHIVE_ITEMS.length
          : (idx - 1 + ARCHIVE_ITEMS.length) % ARCHIVE_ITEMS.length;
      return ARCHIVE_ITEMS[nextIdx].id;
    });
  }, []);

  const handleSwitchMode = useCallback((mode: 'hand' | 'mouse') => {
    setInputMode(mode);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#F6F4EF] text-[#181715]">
      {/* 3D Spatial Archive Space */}
      <SpatialScene
        inputMode={inputMode}
        onSelectArchive={handleSelectArchive}
      />

      {/* Minimalist Editorial Onboarding */}
      {inputMode === 'onboarding' && (
        <OnboardingScreen
          onStartHandMode={() => setInputMode('hand')}
          onStartMouseMode={() => setInputMode('mouse')}
        />
      )}

      {/* Minimal HUD Overlay + Virtual Hand Cursor + Webcam PIP */}
      <HudOverlay
        inputMode={inputMode}
        handStatus={handStatus}
        handError={handError}
        activeGesture={activeGesture}
        videoRef={videoRef}
        previewCanvasRef={previewCanvasRef}
        onSwitchMode={handleSwitchMode}
      />

      {/* Archive Detail Modal */}
      <ArchiveDetailModal
        item={selectedArchiveItem}
        onClose={() => setSelectedArchiveId(null)}
        onNavigate={handleNavigateArchive}
      />
    </main>
  );
}
