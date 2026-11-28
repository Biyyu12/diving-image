/**
 * Auto-discovers all image files placed inside `src/assets/`.
 * Adding, replacing (even with a different format like .png or .jpg), or deleting
 * an image file in `src/assets/` works automatically without editing imports.
 */
const discoveredModules = import.meta.glob<string>(
  './*.{webp,png,jpg,jpeg,avif,WEBP,PNG,JPG,JPEG,AVIF}',
  {
    eager: true,
    import: 'default',
  }
);

function extractFileName(modulePath: string): string {
  const parts = modulePath.split('/');
  return parts[parts.length - 1] ?? modulePath;
}

function stripExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot === -1 ? fileName : fileName.slice(0, dot);
}

/** Map of exact filename (e.g. "archive-01.webp") -> bundled URL */
export const ASSET_FILE_URLS: Record<string, string> = {};

/** All gallery image files */
export const GALLERY_ASSET_FILES: Record<string, string> = {};

for (const [rawPath, url] of Object.entries(discoveredModules)) {
  const fileName = extractFileName(rawPath);
  ASSET_FILE_URLS[fileName] = url;
  GALLERY_ASSET_FILES[fileName] = url;
}

/**
 * Resolves an image filename against discovered assets.
 * Supports exact filename match AND same-basename fallback (e.g. if a user replaces
 * `archive-01.webp` with `archive-01.png` without editing the catalog JSON).
 */
export function resolveAssetFileUrl(
  fileName: string,
  assetFiles: Record<string, string> = GALLERY_ASSET_FILES
): { matchedFileName: string; url: string } | null {
  if (assetFiles[fileName]) {
    return { matchedFileName: fileName, url: assetFiles[fileName] };
  }

  const targetLower = fileName.toLowerCase();
  const targetBase = stripExtension(targetLower);

  for (const [candidate, url] of Object.entries(assetFiles)) {
    const candLower = candidate.toLowerCase();
    if (candLower === targetLower || stripExtension(candLower) === targetBase) {
      return { matchedFileName: candidate, url };
    }
  }

  return null;
}
