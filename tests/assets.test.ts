import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const assetsDir = join(root, 'public/assets');
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

describe('asset manifest & licensing', () => {
  const manifest = JSON.parse(readFileSync(join(assetsDir, 'manifest.json'), 'utf8'));
  const files = walk(assetsDir).map((p) => relative(assetsDir, p)).filter((f) => f !== 'manifest.json' && !f.endsWith('.DS_Store'));

  it('every shipped asset has a manifest entry with an allowed license', () => {
    const byFile = new Map(manifest.assets.map((a: { file: string }) => [a.file, a]));
    for (const f of files) {
      const entry = byFile.get(f) as { license: string; url: string; author: string } | undefined;
      expect(entry, f).toBeDefined();
      expect(manifest.allowedLicenses).toContain(entry!.license);
      expect(entry!.url).toMatch(/^https:\/\//);
      expect(entry!.author.length).toBeGreaterThan(0);
    }
  });

  it('manifest hashes/sizes match the files on disk', () => {
    for (const a of manifest.assets as { file: string; bytes: number }[]) {
      expect(statSync(join(assetsDir, a.file)).size, a.file).toBe(a.bytes);
    }
  });

  it('CC-BY assets are credited in ASSET_CREDITS.md', () => {
    const credits = readFileSync(join(root, 'ASSET_CREDITS.md'), 'utf8');
    for (const a of manifest.assets as { license: string; url: string }[]) {
      if (a.license.startsWith('CC-BY')) expect(credits).toContain(a.url);
    }
  });

  it('every asset path referenced in source exists', () => {
    const src = walk(join(root, 'src')).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(f, 'utf8')).join('\n');
    const refs = new Set<string>();
    for (const m of src.matchAll(/'((?:characters|food|furniture)\/[\w./-]+\.glb)'/g)) refs.add(m[1]);
    const env = readFileSync(join(root, 'src/render/environment.ts'), 'utf8');
    for (const m of env.matchAll(/m: '(\w+)'/g)) refs.add(`environment/${m[1]}.glb`);
    expect(refs.size).toBeGreaterThan(10);
    for (const r of refs) expect(existsSync(join(assetsDir, r)), r).toBe(true);
  });

  it('no runtime references to external asset URLs', () => {
    const src = walk(join(root, 'src')).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(src).not.toMatch(/https?:\/\/[^'"\s]*\.(glb|gltf|png|jpg|mp3|ogg|wav)/);
  });
});
