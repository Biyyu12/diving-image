import { Hand, MousePointer, ShieldCheck } from 'lucide-react';
import { ARCHIVE_ITEMS } from '../../data/archiveItems';

interface OnboardingScreenProps {
  onStartHandMode: () => void;
  onStartMouseMode: () => void;
}

export function OnboardingScreen({
  onStartHandMode,
  onStartMouseMode,
}: OnboardingScreenProps) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#F6F4EF]/78 px-6 backdrop-blur-md">
      <div className="animate-modal-in relative w-full max-w-xl border border-[#181715]/12 bg-[#FDFCF9]/96 p-8 shadow-[0_24px_70px_rgba(24,23,21,0.10)] sm:p-12">
        {/* Corner editorial ticks */}
        <span className="pointer-events-none absolute top-0 left-0 h-3 w-3 border-t border-l border-[#9E781C]/70" />
        <span className="pointer-events-none absolute top-0 right-0 h-3 w-3 border-t border-r border-[#9E781C]/70" />
        <span className="pointer-events-none absolute bottom-0 left-0 h-3 w-3 border-b border-l border-[#9E781C]/70" />
        <span className="pointer-events-none absolute right-0 bottom-0 h-3 w-3 border-r border-b border-[#9E781C]/70" />

        <div className="mb-6 flex items-center justify-between border-b border-[#181715]/10 pb-4">
          <span className="font-mono-archive text-[11px] tracking-[0.22em] text-[#78736B] uppercase">
            Digital Museum · Vol. 01
          </span>
          <span className="font-mono-archive text-[11px] tracking-[0.18em] text-[#9E781C] uppercase">
            {ARCHIVE_ITEMS.length} Artifacts
          </span>
        </div>

        <h1 className="font-editorial text-4xl leading-[1.06] font-normal tracking-tight text-[#181715] sm:text-5xl">
          Interactive Spatial
          <br />
          <span className="italic text-[#4A4740]">Archive Explorer</span>
        </h1>

        <p className="mt-5 max-w-md text-sm leading-relaxed text-[#5C5851]">
          Dive through curated visual plates suspended in three-dimensional space.
          Navigate naturally with hand gestures or explore with your mouse.
        </p>

        {/* Action controls */}
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={onStartHandMode}
            className="group inline-flex flex-1 cursor-pointer items-center justify-center gap-2.5 bg-[#181715] px-6 py-3.5 text-sm font-medium tracking-wide text-[#FDFCF9] transition hover:bg-[#2C2A26]"
          >
            <Hand className="h-4 w-4 transition-transform group-hover:-rotate-6" />
            <span>Start diving</span>
          </button>

          <button
            type="button"
            onClick={onStartMouseMode}
            className="inline-flex cursor-pointer items-center justify-center gap-2 border border-[#181715]/18 bg-transparent px-5 py-3.5 text-sm font-normal tracking-wide text-[#181715]/85 transition hover:border-[#181715]/40 hover:bg-[#181715]/[0.04] hover:text-[#181715]"
          >
            <MousePointer className="h-4 w-4 text-[#78736B]" />
            <span>Use mouse instead</span>
          </button>
        </div>

        {/* Local-only privacy statement */}
        <div className="mt-5 flex items-start gap-2.5 border border-[#181715]/10 bg-[#F4F1EA]/80 px-3.5 py-2.5 text-xs leading-relaxed text-[#5C5851]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#9E781C]" />
          <p>
            <strong className="font-medium text-[#181715]">Privacy first:</strong>{' '}
            Hand tracking runs 100% locally in your browser via MediaPipe. Your webcam
            feed is never uploaded, stored, or shared.
          </p>
        </div>

        {/* Minimal gesture legend */}
        <div className="mt-7 grid grid-cols-3 gap-3 border-t border-[#181715]/10 pt-5">
          <div>
            <p className="font-mono-archive text-[10px] tracking-[0.18em] text-[#78736B] uppercase">
              Grab &amp; Move
            </p>
            <p className="mt-1 text-xs text-[#2E2C28]">Fist &amp; move to pan</p>
          </div>
          <div>
            <p className="font-mono-archive text-[10px] tracking-[0.18em] text-[#78736B] uppercase">
              Zoom
            </p>
            <p className="mt-1 text-xs text-[#2E2C28]">Open palm closer to zoom</p>
          </div>
          <div>
            <p className="font-mono-archive text-[10px] tracking-[0.18em] text-[#78736B] uppercase">
              Read
            </p>
            <p className="mt-1 text-xs text-[#2E2C28]">Pinch &amp; hold to inspect</p>
          </div>
        </div>
      </div>
    </div>
  );
}
