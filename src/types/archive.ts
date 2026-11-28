export type InputMode = 'onboarding' | 'hand' | 'mouse';

export type HandStatus = 'idle' | 'loading' | 'no-hand' | 'tracking' | 'error';

export type GestureType =
  | 'none'
  | 'hover'
  | 'grab'
  | 'palm-zoom'
  | 'pinch-hold'
  | 'read';

/**
 * Simple, human-friendly catalog entry stored in `src/data/archiveCatalog.json`.
 * Only `image` and `title` are required; position and aspectRatio are auto-calculated if omitted.
 */
export interface ArchiveCatalogEntry {
  image: string;
  title: string;
  year?: string;
  category?: string;
  origin?: string;
  description?: string;
  position?: [number, number, number];
  aspectRatio?: number;
}

export interface ArchiveItem {
  id: string;
  catalogId: string;
  image: string;
  title: string;
  year: string;
  category: string;
  origin: string;
  description: string;
  position: [number, number, number];
  aspectRatio: number; // width / height
  seed: number;
  imageUrl: string;
}
