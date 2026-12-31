// node tools/fonts.mjs <font.ttf>... : writes public/fonts/*.woff2
import { compress } from 'wawoff2'; import fs from 'fs'; import path from 'path';
for (const f of process.argv.slice(2)) fs.writeFileSync('public/fonts/' + path.basename(f, '.ttf') + '.woff2', await compress(fs.readFileSync(f)));
