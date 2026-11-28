import { useEffect, useMemo } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { ArchiveItem } from '../../types/archive';
import { getArchiveArtworkUrl } from '../../utils/placeholderArt';

interface ArchiveDetailModalProps {
  item: ArchiveItem | null;
  onClose: () => void;
  onNavigate: (direction: 'prev' | 'next') => void;
}

export function ArchiveDetailModal({
  item,
  onClose,
  onNavigate,
}: ArchiveDetailModalProps) {
  const artworkUrl = useMemo(() => (item ? getArchiveArtworkUrl(item) : ''), [item]);

  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') onNavigate('prev');
      else if (e.key === 'ArrowRight') onNavigate('next');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, onClose, onNavigate]);

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#181715]/42 p-4 backdrop-blur-md sm:p-8"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
    >
      <div
        className="animate-modal-in relative grid max-h-[90vh] w-full max-w-4xl grid-cols-1 overflow-hidden border border-[#181715]/12 bg-[#FDFCF9] shadow-[0_28px_80px_rgba(24,23,21,0.18)] md:grid-cols-12"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close archive detail"
          className="absolute top-4 right-4 z-10 inline-flex cursor-pointer items-center justify-center border border-[#181715]/12 bg-[#FDFCF9]/90 p-2 text-[#4A4740] transition hover:border-[#181715]/35 hover:text-[#181715]"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Left: Archival plate visual */}
        <div className="flex items-center justify-center bg-[#EFECE4] p-6 md:col-span-7 md:p-8">
          <img
            src={artworkUrl}
            alt={item.title}
            decoding="async"
            className="max-h-[54vh] w-auto max-w-full border border-[#181715]/10 object-contain shadow-[0_14px_38px_rgba(24,23,21,0.12)] md:max-h-[70vh]"
          />
        </div>

        {/* Right: Curatorial metadata */}
        <div className="flex flex-col justify-between border-t border-[#181715]/10 p-6 md:col-span-5 md:border-t-0 md:border-l md:p-8">
          <div>
            <div className="flex items-center gap-3">
              <span className="font-mono-archive text-xs tracking-[0.18em] text-[#9E781C] uppercase">
                {item.catalogId}
              </span>
              <span className="h-3 w-px bg-[#181715]/15" />
              <span className="font-mono-archive text-xs tracking-[0.14em] text-[#78736B]">
                {item.year}
              </span>
            </div>

            <h2 className="font-editorial mt-4 text-3xl leading-tight font-normal text-[#181715] sm:text-4xl">
              {item.title}
            </h2>

            <div className="mt-5 grid grid-cols-2 gap-4 border-y border-[#181715]/10 py-4">
              <div>
                <p className="font-mono-archive text-[10px] tracking-[0.18em] text-[#78736B] uppercase">
                  Category
                </p>
                <p className="mt-1 text-xs text-[#2E2C28]">{item.category}</p>
              </div>
              <div>
                <p className="font-mono-archive text-[10px] tracking-[0.18em] text-[#78736B] uppercase">
                  Provenance
                </p>
                <p className="mt-1 text-xs text-[#2E2C28]">{item.origin}</p>
              </div>
            </div>

            <p className="selectable mt-5 text-sm leading-relaxed text-[#4E4A43]">
              {item.description}
            </p>
          </div>

          <div className="mt-8 flex items-center justify-between border-t border-[#181715]/10 pt-5">
            <span className="font-mono-archive text-[10px] tracking-[0.14em] text-[#78736B]">
              XYZ {item.position[0].toFixed(1)}, {item.position[1].toFixed(1)},{' '}
              {item.position[2].toFixed(1)}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onNavigate('prev')}
                aria-label="Previous archive item"
                className="inline-flex cursor-pointer items-center justify-center border border-[#181715]/15 p-2 text-[#4A4740] transition hover:border-[#181715]/35 hover:bg-[#181715]/[0.04] hover:text-[#181715]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('next')}
                aria-label="Next archive item"
                className="inline-flex cursor-pointer items-center justify-center border border-[#181715]/15 p-2 text-[#4A4740] transition hover:border-[#181715]/35 hover:bg-[#181715]/[0.04] hover:text-[#181715]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
