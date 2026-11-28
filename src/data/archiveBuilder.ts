import type { ArchiveCatalogEntry, ArchiveItem } from '../types/archive.ts';

function stripExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot === -1 ? fileName : fileName.slice(0, dot);
}

/**
 * Converts a filename like "poster-pameran_2026.png" into "Poster Pameran 2026".
 */
export function formatTitleFromFileName(fileName: string): string {
  const base = stripExtension(fileName)
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!base) return 'Untitled Archive';

  return base
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Generates a deterministic, collision-free 3D museum position for newly added items
 * that don't specify explicit `[x, y, z]` coordinates.
 */
export function computeAutoPosition(
  index: number,
  occupied: Array<[number, number, number]> = []
): [number, number, number] {
  for (let attempt = 0; attempt < 24; attempt++) {
    const slot = index + attempt * 0.5;
    const angle = slot * 2.399963229728653; // Golden angle for natural distribution
    const radius = 3.2 + (Math.floor(slot) % 4) * 1.65;
    const candidate: [number, number, number] = [
      Number((Math.cos(angle) * radius).toFixed(2)),
      Number((Math.sin(angle) * (radius * 0.52)).toFixed(2)),
      Number((-2.8 - index * 1.35 - attempt * 0.45).toFixed(2)),
    ];

    const tooClose = occupied.some(([ox, oy, oz]) => {
      const dx = candidate[0] - ox;
      const dy = candidate[1] - oy;
      const dz = candidate[2] - oz;
      return Math.abs(dz) < 1.1 && Math.hypot(dx, dy) < 3.4;
    });

    if (!tooClose) return candidate;
  }

  return [0, 0, Number((-3.2 - index * 1.5).toFixed(2))];
}

function findAssetEntry(
  requestedImage: string,
  assetFiles: Record<string, string>
): { matchedFileName: string; url: string } | null {
  if (assetFiles[requestedImage]) {
    return { matchedFileName: requestedImage, url: assetFiles[requestedImage] };
  }

  const targetLower = requestedImage.toLowerCase();
  const targetBase = stripExtension(targetLower);

  for (const [candidate, url] of Object.entries(assetFiles)) {
    const candLower = candidate.toLowerCase();
    if (candLower === targetLower || stripExtension(candLower) === targetBase) {
      return { matchedFileName: candidate, url };
    }
  }

  return null;
}

/**
 * Builds the active spatial archive list from a simple JSON catalog + folder of image files:
 * - Deleted image files are gracefully skipped (no broken cards or crashes).
 * - Replaced image files (even with a different format like .png -> .webp) still match automatically.
 * - Newly dropped image files in `src/assets/` appear automatically even without editing JSON.
 * - Re-centers Z depth when front items are deleted so the gallery never starts with an empty void.
 */
export function buildArchiveItems(
  catalog: ArchiveCatalogEntry[],
  assetFiles: Record<string, string>
): ArchiveItem[] {
  const usedFiles = new Set<string>();
  const resolved: Array<{
    entry: ArchiveCatalogEntry;
    imageUrl: string;
    fileName: string;
  }> = [];

  for (const entry of catalog) {
    const match = findAssetEntry(entry.image, assetFiles);
    if (!match) continue; // File was deleted from src/assets/ -> skip cleanly
    usedFiles.add(match.matchedFileName);
    resolved.push({
      entry,
      imageUrl: match.url,
      fileName: match.matchedFileName,
    });
  }

  // Auto-include any new images dropped into src/assets/ that aren't in archiveCatalog.json yet
  const extraFileNames = Object.keys(assetFiles)
    .filter((name) => !usedFiles.has(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const currentYear = String(new Date().getFullYear());
  for (const fileName of extraFileNames) {
    resolved.push({
      entry: {
        image: fileName,
        title: formatTitleFromFileName(fileName),
        year: currentYear,
        category: 'Collection',
        origin: 'Digital Archive',
        description: `Archival visual plate loaded directly from ${fileName}.`,
      },
      imageUrl: assetFiles[fileName],
      fileName,
    });
  }

  const occupied: Array<[number, number, number]> = [];
  const items: ArchiveItem[] = resolved.map(({ entry, imageUrl, fileName }, idx) => {
    const position: [number, number, number] = entry.position
      ? [...entry.position]
      : computeAutoPosition(idx, occupied);
    occupied.push(position);

    return {
      id: `archive-${String(idx + 1).padStart(2, '0')}`,
      catalogId: `ARC-${String(idx + 1).padStart(2, '0')}`,
      image: fileName,
      imageUrl,
      title: entry.title || formatTitleFromFileName(fileName),
      year: entry.year || currentYear,
      category: entry.category || 'Collection',
      origin: entry.origin || 'Digital Archive',
      description: entry.description || '',
      position,
      aspectRatio: entry.aspectRatio ?? 0.82,
      seed: (idx + 1) * 7919,
    };
  });

  // If the user deleted front items (leaving a huge empty gap before the first card),
  // shift all cards forward so the nearest artifact sits comfortably around z = -2.8.
  if (items.length > 0) {
    const nearestZ = Math.max(...items.map((it) => it.position[2]));
    if (nearestZ < -4.5) {
      const zShift = -2.8 - nearestZ;
      for (const it of items) {
        it.position = [
          it.position[0],
          it.position[1],
          Number((it.position[2] + zShift).toFixed(2)),
        ];
      }
    }
  }

  return items;
}
