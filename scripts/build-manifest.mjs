// Generates public/assets/manifest.json and ASSET_CREDITS.md from scripts/asset-sources.json.
// Usage: node scripts/build-manifest.mjs
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const assetsDir = join(root, 'public/assets');
const src = JSON.parse(readFileSync(join(root, 'scripts/asset-sources.json'), 'utf8'));
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const all = walk(assetsDir).map((p) => relative(assetsDir, p)).filter((p) => p !== 'manifest.json' && !p.endsWith('.DS_Store')).sort();
const claimed = new Set();
const entries = [];
for (const s of src.sources) {
  const files = s.files ?? all.filter((f) => new RegExp('^' + s.filesGlob.replace('.', '\\.').replace('*', '[^/]+') + '$').test(f));
  for (const f of files) {
    const buf = readFileSync(join(assetsDir, f));
    claimed.add(f);
    entries.push({ file: f, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), source: s.id, title: s.title, author: s.author, url: s.url, license: s.license, licenseUrl: s.licenseUrl, attributionRequired: s.attributionRequired, modifications: s.modifications });
  }
}
const unclaimed = all.filter((f) => !claimed.has(f));
if (unclaimed.length) { console.error('Assets without a source entry:', unclaimed); process.exit(1); }
writeFileSync(join(assetsDir, 'manifest.json'), JSON.stringify({ generated: 'scripts/build-manifest.mjs', allowedLicenses: ['CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0'], assets: entries, procedural: src.procedural, fonts: src.fonts }, null, 2) + '\n');

const md = [];
md.push('# Asset Credits', '', 'Autumn Pantry uses only assets that allow commercial use. All third-party files are stored locally under `public/assets/`; nothing is loaded from external URLs at runtime.', '');
md.push('A machine-readable manifest with file sizes and SHA-256 hashes is generated at `public/assets/manifest.json` (`node scripts/build-manifest.mjs`).', '');
md.push('## Required attributions (CC-BY)', '');
for (const s of src.sources.filter((x) => x.attributionRequired)) md.push(`- ${s.attribution}`);
md.push('', '## Third-party assets', '');
md.push('| Asset | Author | License | Files | Source |', '|---|---|---|---|---|');
for (const s of src.sources) {
  const files = entries.filter((e) => e.source === s.id).map((e) => '`' + e.file + '`');
  md.push(`| ${s.title} | ${s.author} | [${s.license}](${s.licenseUrl}) | ${files.length > 4 ? `${files.length} files in \`${s.filesGlob}\`` : files.join(', ')} | [link](${s.url}) |`);
}
md.push('', '### Why these assets, and how they were modified', '');
for (const s of src.sources) md.push(`**${s.title}** — ${s.why}`, '', `*Modifications:* ${s.modifications}`, '');
md.push('## Original / procedural content', '', 'Created for this project (same license as the game source):', '');
for (const p of src.procedural) md.push(`- **${p.title}** — ${p.notes} (\`${p.file}\`)`);
md.push('', '## Fonts', '');
for (const f of src.fonts) md.push(`- **${f.title}** by ${f.author} — ${f.license} (${f.url}), bundled via \`${f.via}\``);
md.push('', '## Code', '');
for (const c of src.code) md.push(`- **${c.title}** — ${c.license} (${c.url})`);
md.push('- Development-only agent skills in `.claude/skills/` (MIT): majidmanzarpour/threejs-game-skills, setcodes/gamedev-skills. Not shipped in the build.');
md.push('', '## Candidates evaluated but not used', '');
md.push('- Animundo "Red squirrel" (CC BY 4.0, rigged with eat/idle/run/sleep/walk) — downloaded and inspected; rejected because its angular look was less endearing than the Grab3D model.');
md.push('- Polyducks squirrel (itch.io) — paid with custom restrictions; not used.');
md.push('- Other Poly Pizza acorns/hazelnuts and Kenney food items — evaluated in the dev asset inspector; not shipped.');
writeFileSync(join(root, 'ASSET_CREDITS.md'), md.join('\n') + '\n');
console.log(`manifest: ${entries.length} files; ASSET_CREDITS.md written`);
