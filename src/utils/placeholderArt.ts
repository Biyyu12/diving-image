import type { ArchiveItem } from '../types/archive';

/**
 * Returns the resolved static image URL for an archive plate.
 */
export function getArchiveArtworkUrl(item: Pick<ArchiveItem, 'imageUrl'>): string {
  return item.imageUrl;
}
