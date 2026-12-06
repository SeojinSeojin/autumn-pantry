// Builds an itch.io-ready HTML5 zip (index.html at the zip root).
//   npm run build && node scripts/package-itch.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';

if (!existsSync('dist/index.html')) { console.error('Run `npm run build` first.'); process.exit(1); }
rmSync('autumn-pantry-itch.zip', { force: true });
execFileSync('zip', ['-qr', '../autumn-pantry-itch.zip', '.'], { cwd: 'dist', stdio: 'inherit' });
console.log('Wrote autumn-pantry-itch.zip — upload as an HTML game on itch.io ("This file will be played in the browser").');
