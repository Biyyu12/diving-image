import type { ArchiveCatalogEntry, ArchiveItem } from '../types/archive';
import { GALLERY_ASSET_FILES } from '../assets';
import rawCatalog from './archiveCatalog.json';
import { buildArchiveItems } from './archiveBuilder';

export const INITIAL_CAMERA_POS = { x: 0, y: 0, z: 7.5 };

export const CAMERA_BOUNDS = {
  minX: -14.5,
  maxX: 14.5,
  minY: -8.5,
  maxY: 8.5,
  minZ: -32,
  maxZ: 10.5,
} as const;

export const ARCHIVE_ITEMS: ArchiveItem[] = buildArchiveItems(
  rawCatalog as ArchiveCatalogEntry[],
  GALLERY_ASSET_FILES
);
