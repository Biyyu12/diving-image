import * as THREE from 'three';

export interface CachedTextureEntry {
  texture: THREE.Texture;
  loaded: boolean;
  naturalAspect: number | null;
  listeners: Set<() => void>;
}

const loader = new THREE.TextureLoader();
const textureCache = new Map<string, CachedTextureEntry>();

/**
 * Loads and caches Three.js textures by URL.
 * Immune to React 19 StrictMode mount/unmount/remount disposal glitches,
 * eliminates black-flash re-uploads, and exposes natural aspect ratio once decoded.
 */
export function getCachedTexture(url: string): CachedTextureEntry {
  const existing = textureCache.get(url);
  if (existing) return existing;

  const entry: CachedTextureEntry = {
    texture: new THREE.Texture(),
    loaded: false,
    naturalAspect: null,
    listeners: new Set(),
  };

  const tex = loader.load(url, (loadedTex) => {
    const img = loadedTex.image as { width?: number; height?: number } | undefined;
    if (img?.width && img?.height) {
      entry.naturalAspect = img.width / img.height;
    }
    entry.loaded = true;
    loadedTex.needsUpdate = true;
    entry.listeners.forEach((cb) => cb());
    entry.listeners.clear();
  });

  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;

  entry.texture = tex;
  textureCache.set(url, entry);
  return entry;
}

export function subscribeTextureLoad(
  entry: CachedTextureEntry,
  onLoad: () => void
): () => void {
  if (entry.loaded) {
    return () => {};
  }
  entry.listeners.add(onLoad);
  return () => {
    entry.listeners.delete(onLoad);
  };
}
