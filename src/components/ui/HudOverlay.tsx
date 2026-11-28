import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  Camera,
  CameraOff,
  Compass,
  Hand,
  Loader2,
  MousePointer,
  RotateCcw,
} from 'lucide-react';
import type { GestureType, HandStatus, InputMode } from '../../types/archive';
import { navigationRef, resetCameraTarget } from '../../store/navigationRef';
import { INITIAL_CAMERA_POS } from '../../data/archiveItems';

interface HudOverlayProps {
  inputMode: InputMode;
  handStatus: HandStatus;
  handError: string | null;
  activeGesture: GestureType;
  videoRef: RefObject<HTMLVideoElement | null>;
  previewCanvasRef: RefObject<HTMLCanvasElement | null>;
  onSwitchMode: (mode: 'hand' | 'mouse') => void;
}

const GESTURE_LABELS: Record<GestureType, string> = {
  none: 'Standby',
  hover: 'Aim · Open Palm',
  grab: 'Fist · Grab & Move',
  'palm-zoom': 'Palm · Zooming',
  'pinch-hold': 'Pinch · Hold to Read',
  read: 'Opening Archive',
};

const RETICLE_PROGRESS_RADIUS = 21;
const RETICLE_PROGRESS_CIRCUMFERENCE = 2 * Math.PI * RETICLE_PROGRESS_RADIUS;

export function HudOverlay({
  inputMode,
  handStatus,
  handError,
  activeGesture,
  videoRef,
  previewCanvasRef,
  onSwitchMode,
}: HudOverlayProps) {
  const [showCameraPip, setShowCameraPip] = useState(true);
  const reticleRef = useRef<HTMLDivElement>(null);
  const reticleRingRef = useRef<HTMLDivElement>(null);
  const reticleProgressSvgRef = useRef<SVGSVGElement>(null);
  const reticleProgressCircleRef = useRef<SVGCircleElement>(null);
  const depthTextRef = useRef<HTMLSpanElement>(null);

  // 60fps lightweight DOM updates for virtual hand cursor & depth gauge (zero React re-renders)
  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      rafId = requestAnimationFrame(tick);

      // Update spatial depth gauge
      if (depthTextRef.current) {
        const depth = Math.max(0, INITIAL_CAMERA_POS.z - navigationRef.currentPos.z);
        depthTextRef.current.textContent = `${depth.toFixed(1).padStart(4, '0')}M`;
      }

      // Update virtual hand reticle position, gesture state & pinch-hold progress
      const reticle = reticleRef.current;
      const ring = reticleRingRef.current;
      if (reticle && ring) {
        const visible =
          navigationRef.inputMode === 'hand' &&
          navigationRef.cursorNDC.active &&
          !navigationRef.isModalOpen;

        reticle.style.opacity = visible ? '1' : '0';
        if (visible) {
          const px = navigationRef.screenCursor.x * window.innerWidth;
          const py = navigationRef.screenCursor.y * window.innerHeight;
          reticle.style.transform = `translate3d(${px}px, ${py}px, 0)`;

          const gesture = navigationRef.activeGesture;
          const isGrab = gesture === 'grab';
          const isPalmZoom = gesture === 'palm-zoom';
          const isHovering = navigationRef.hoveredId !== null;
          const holdProgress = navigationRef.pinchHoldProgress;

          const scale = isGrab
            ? 0.72
            : isPalmZoom
              ? 1.22
              : 1 - navigationRef.pinchStrength * 0.34 + (isHovering ? 0.16 : 0);

          ring.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
          ring.style.backgroundColor = isGrab
            ? 'rgba(158, 120, 28, 0.16)'
            : 'transparent';
          ring.style.borderColor = isGrab
            ? '#9E781C'
            : isPalmZoom
              ? 'rgba(24,23,21,0.9)'
              : navigationRef.isPinching
                ? '#181715'
                : isHovering
                  ? 'rgba(24,23,21,0.88)'
                  : 'rgba(24,23,21,0.48)';

          const progressSvg = reticleProgressSvgRef.current;
          const progressCircle = reticleProgressCircleRef.current;
          if (progressSvg && progressCircle) {
            const showProgress = holdProgress > 0.01;
            progressSvg.style.opacity = showProgress ? '1' : '0';
            if (showProgress) {
              const offset = RETICLE_PROGRESS_CIRCUMFERENCE * (1 - holdProgress);
              progressCircle.style.strokeDashoffset = offset.toFixed(2);
            }
          }
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  if (inputMode === 'onboarding') {
    return null;
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-20">
      {/* Virtual Hand Cursor Reticle */}
      <div
        ref={reticleRef}
        className="pointer-events-none fixed top-0 left-0 z-30 opacity-0 transition-opacity duration-150 will-change-transform"
      >
        <div
          ref={reticleRingRef}
          className="h-10 w-10 rounded-full border border-[#181715]/55 transition-colors duration-150"
          style={{ transform: 'translate(-50%, -50%)' }}
        />
        <svg
          ref={reticleProgressSvgRef}
          width={48}
          height={48}
          viewBox="0 0 48 48"
          className="pointer-events-none absolute top-0 left-0 opacity-0 transition-opacity duration-100"
          style={{ transform: 'translate(-50%, -50%) rotate(-90deg)' }}
        >
          <circle
            ref={reticleProgressCircleRef}
            cx={24}
            cy={24}
            r={RETICLE_PROGRESS_RADIUS}
            fill="none"
            stroke="#9E781C"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeDasharray={RETICLE_PROGRESS_CIRCUMFERENCE}
            strokeDashoffset={RETICLE_PROGRESS_CIRCUMFERENCE}
          />
        </svg>
        <div
          className="absolute top-0 left-0 h-1.5 w-1.5 rounded-full bg-[#181715]"
          style={{ transform: 'translate(-50%, -50%)' }}
        />
      </div>

      {/* Top Bar — Minimal Editorial HUD */}
      <header className="flex items-start justify-between p-5 sm:p-7">
        {/* Top-Left: Subtle title */}
        <div className="pointer-events-auto flex items-center">
          <span className="font-mono-archive border border-[#181715]/12 bg-[#FDFCF9]/82 px-3.5 py-2 text-[10px] tracking-[0.22em] text-[#78736B] uppercase shadow-xs backdrop-blur-md">
            Spatial Archive Explorer
          </span>
        </div>

        {/* Top-Right: Depth readout + Reset + Mode Switcher */}
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="hidden items-center gap-2 border border-[#181715]/12 bg-[#FDFCF9]/82 px-3 py-2 shadow-xs backdrop-blur-md sm:flex">
            <Compass className="h-3.5 w-3.5 text-[#78736B]" />
            <span className="font-mono-archive text-[11px] tracking-[0.12em] text-[#78736B]">
              DEPTH
            </span>
            <span
              ref={depthTextRef}
              className="font-mono-archive text-[11px] tracking-[0.1em] text-[#181715]"
            >
              00.0M
            </span>
          </div>

          <button
            type="button"
            onClick={() => resetCameraTarget()}
            title="Reset camera position"
            className="inline-flex cursor-pointer items-center justify-center border border-[#181715]/12 bg-[#FDFCF9]/82 p-2 text-[#5C5851] shadow-xs backdrop-blur-md transition hover:border-[#181715]/30 hover:text-[#181715]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <div className="flex border border-[#181715]/12 bg-[#FDFCF9]/86 p-0.5 shadow-xs backdrop-blur-md">
            <button
              type="button"
              onClick={() => onSwitchMode('hand')}
              className={`inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 font-mono-archive text-[11px] tracking-[0.1em] uppercase transition ${
                inputMode === 'hand'
                  ? 'bg-[#181715] text-[#FDFCF9]'
                  : 'text-[#6A655D] hover:text-[#181715]'
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Hand</span>
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('mouse')}
              className={`inline-flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 font-mono-archive text-[11px] tracking-[0.1em] uppercase transition ${
                inputMode === 'mouse'
                  ? 'bg-[#181715] text-[#FDFCF9]'
                  : 'text-[#6A655D] hover:text-[#181715]'
              }`}
            >
              <MousePointer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Mouse</span>
            </button>
          </div>
        </div>
      </header>

      {/* Center Status Pill for Hand Loading / Show your hand / Errors */}
      {inputMode === 'hand' && handStatus === 'loading' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-10 flex justify-center px-4">
          <div className="inline-flex items-center gap-3 border border-[#181715]/12 bg-[#FDFCF9]/92 px-5 py-3 shadow-sm backdrop-blur-md">
            <Loader2 className="h-4 w-4 animate-spin text-[#9E781C]" />
            <span className="font-mono-archive text-xs tracking-[0.14em] text-[#181715] uppercase">
              Loading hand tracking...
            </span>
          </div>
        </div>
      )}

      {inputMode === 'hand' && handStatus === 'no-hand' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-10 flex justify-center px-4">
          <div className="inline-flex items-center gap-3 border border-[#181715]/12 bg-[#FDFCF9]/90 px-5 py-3 shadow-sm backdrop-blur-md">
            <span className="animate-pulse-soft h-2 w-2 rounded-full bg-[#9E781C]" />
            <span className="font-mono-archive text-xs tracking-[0.16em] text-[#181715] uppercase">
              Show your hand
            </span>
          </div>
        </div>
      )}

      {inputMode === 'hand' && handStatus === 'error' && (
        <div className="pointer-events-auto fixed inset-x-0 bottom-10 flex justify-center px-4">
          <div className="flex max-w-md flex-col items-center gap-3 border border-red-700/20 bg-[#FFF8F7]/95 px-5 py-4 text-center shadow-md backdrop-blur-md">
            <p className="text-xs leading-relaxed text-[#5C2420]">
              {handError ?? 'Hand tracking could not be started.'}
            </p>
            <button
              type="button"
              onClick={() => onSwitchMode('mouse')}
              className="cursor-pointer bg-[#181715] px-4 py-1.5 font-mono-archive text-[11px] tracking-[0.14em] text-[#FDFCF9] uppercase transition hover:bg-[#2E2C28]"
            >
              Use mouse instead
            </button>
          </div>
        </div>
      )}

      {/* Subtle Bottom Guidance Strip during active tracking or Mouse mode */}
      {inputMode === 'hand' && handStatus === 'tracking' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 flex justify-center px-4">
          <div className="inline-flex items-center gap-3 border border-[#181715]/12 bg-[#FDFCF9]/86 px-4 py-2 shadow-xs backdrop-blur-md">
            <span className="h-1.5 w-1.5 rounded-full bg-[#9E781C]" />
            <span className="font-mono-archive text-[11px] tracking-[0.14em] text-[#181715] uppercase">
              {GESTURE_LABELS[activeGesture]}
            </span>
            <span className="hidden text-[11px] text-[#6A655D] md:inline">
              · Fist to grab &amp; move · Open palm closer to zoom · Pinch &amp; hold to read
            </span>
          </div>
        </div>
      )}

      {inputMode === 'mouse' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 flex justify-center px-4">
          <div className="inline-flex items-center gap-3 border border-[#181715]/10 bg-[#FDFCF9]/82 px-4 py-1.5 shadow-xs backdrop-blur-md">
            <span className="font-mono-archive text-[10px] tracking-[0.16em] text-[#6A655D] uppercase">
              Drag to pan &nbsp;·&nbsp; Scroll to dive &nbsp;·&nbsp; Click to inspect
            </span>
          </div>
        </div>
      )}

      {/* Minimal Toggleable Mirrored Webcam PIP (Hand Mode Only) */}
      {inputMode === 'hand' && (
        <div className="pointer-events-auto fixed right-5 bottom-5 flex flex-col items-end gap-1.5 sm:right-7 sm:bottom-6">
          <div
            className={`relative overflow-hidden border border-[#181715]/15 bg-[#1C1B19] shadow-sm transition-all duration-200 ${
              showCameraPip
                ? 'h-[108px] w-[144px] opacity-95'
                : 'pointer-events-none h-0 w-0 border-0 opacity-0'
            }`}
          >
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full -scale-x-100 object-cover opacity-65 grayscale"
            />
            <canvas
              ref={previewCanvasRef}
              width={144}
              height={108}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
            <span className="font-mono-archive absolute bottom-1 left-1.5 text-[8px] tracking-[0.16em] text-[#F3F1EC]/75 uppercase">
              LOCAL ONLY
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowCameraPip((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1.5 border border-[#181715]/12 bg-[#FDFCF9]/86 px-2.5 py-1 font-mono-archive text-[10px] tracking-[0.12em] text-[#5C5851] uppercase shadow-xs backdrop-blur-md transition hover:border-[#181715]/30 hover:text-[#181715]"
          >
            {showCameraPip ? (
              <>
                <CameraOff className="h-3 w-3" />
                <span>Hide cam</span>
              </>
            ) : (
              <>
                <Camera className="h-3 w-3" />
                <span>Show cam</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
