import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildArchiveItems,
  formatTitleFromFileName,
} from '../src/data/archiveBuilder.ts';
import { type ArchiveCatalogEntry } from '../src/types/archive.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const ASSETS_DIR = path.join(ROOT, 'src', 'assets');
const SUPPORTED_EXT = new Set(['.webp', '.png', '.jpg', '.jpeg', '.avif']);

test('all image assets currently in src/assets are valid and non-empty', () => {
  const files = fs
    .readdirSync(ASSETS_DIR)
    .filter((f) => SUPPORTED_EXT.has(path.extname(f).toLowerCase()));

  assert.ok(files.length > 0, 'src/assets must contain at least one image');

  for (const fileName of files) {
    const filePath = path.join(ASSETS_DIR, fileName);
    const buf = fs.readFileSync(filePath);
    assert.ok(buf.length > 1024, `Asset ${fileName} is unexpectedly small (${buf.length} bytes)`);

    const ext = path.extname(fileName).toLowerCase();
    if (ext === '.webp') {
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `${fileName} missing RIFF header`);
      assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP', `${fileName} missing WEBP signature`);
    } else if (ext === '.jpg' || ext === '.jpeg') {
      assert.equal(buf[0], 0xff, `${fileName} missing JPEG SOI`);
      assert.equal(buf[1], 0xd8, `${fileName} missing JPEG SOI`);
    } else if (ext === '.png') {
      assert.equal(buf.subarray(1, 4).toString('ascii'), 'PNG', `${fileName} missing PNG signature`);
    }
  }
});

test('easy asset management: supports replacing format, deleting files, re-centering depth, and auto-discovering new posters', () => {
  const sampleCatalog: ArchiveCatalogEntry[] = [
    { image: 'archive-01.webp', title: 'Deleted Front Poster', year: '2023', position: [0, 0, -2.5] },
    { image: 'archive-02.webp', title: 'Remaining Poster', year: '2024', position: [3, 1, -12.0] },
    { image: 'archive-03.webp', title: 'Deleted Poster', year: '2025', position: [-3, -1, -15.0] },
  ];

  const simulatedFolder: Record<string, string> = {
    'archive-02.png': '/bundled/archive-02.png',
    'poster-pameran_2026.jpg': '/bundled/poster-pameran_2026.jpg',
  };

  const items = buildArchiveItems(sampleCatalog, simulatedFolder);

  assert.equal(items.length, 2);
  assert.equal(items[0].catalogId, 'ARC-01');
  assert.equal(items[0].title, 'Remaining Poster');
  assert.equal(items[0].imageUrl, '/bundled/archive-02.png');

  assert.equal(items[1].catalogId, 'ARC-02');
  assert.equal(items[1].title, 'Poster Pameran 2026');
  assert.equal(items[1].imageUrl, '/bundled/poster-pameran_2026.jpg');

  // Nearest card should sit close to the viewer (no empty void when front cards are deleted)
  const nearestZ = Math.max(...items.map((it) => it.position[2]));
  assert.ok(nearestZ >= -4.5, `Expected nearestZ >= -4.5, got ${nearestZ}`);

  assert.equal(formatTitleFromFileName('my-cool_poster.webp'), 'My Cool Poster');
});

test('3D asset components prevent Z-fighting and React StrictMode texture disposal glitches', () => {
  const cardSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'components', 'scene', 'ArchiveCard3D.tsx'),
    'utf8'
  );
  assert.ok(cardSrc.includes('getCachedTexture'), 'ArchiveCard3D should use StrictMode-safe texture cache');
  assert.ok(!cardSrc.includes('texture.dispose()'), 'ArchiveCard3D must not dispose shared textures on StrictMode cleanup');
  assert.ok(cardSrc.includes('position={[0, 0, 0.025]}'), 'Artwork plane must be offset cleanly in front of backing plate');
  assert.ok(cardSrc.includes('depthWrite={false}'), 'Transparent border must disable depthWrite');
});

test('website theme is configured for light mode across HTML, CSS, and 3D scene', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!indexHtml.includes('class="dark"'), 'index.html must not enable dark class');
  assert.ok(indexHtml.includes('#F6F4EF'), 'index.html body should use light gallery background');

  const indexCss = fs.readFileSync(path.join(ROOT, 'src', 'index.css'), 'utf8');
  assert.ok(indexCss.includes('--bg-gallery: #f6f4ef'), 'index.css should define light --bg-gallery token');
  assert.ok(!indexCss.includes('--bg-obsidian'), 'index.css should not retain dark obsidian token');

  const sceneSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'components', 'scene', 'SpatialScene.tsx'),
    'utf8'
  );
  assert.ok(sceneSrc.includes("args={['#F6F4EF']}"), 'SpatialScene should use light background');
  assert.ok(sceneSrc.includes("args={['#F6F4EF', 15, 42]}"), 'SpatialScene fog should match light gallery');
});
