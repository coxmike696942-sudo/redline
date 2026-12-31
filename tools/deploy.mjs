// Puts public/ online: npm run deploy. Refuses when the game's update files are missing, because
// the launcher would then find nothing: run `sh tools/make_copy.sh` and `sh tools/put_online.sh` instead.
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
if (!existsSync('public/update/manifest.txt')) { console.error('public/update/ is missing: the launcher would lose its updates. Not deployed.'); process.exit(1); }
execSync('npx wrangler pages deploy public --project-name redline-strategy --branch main --commit-dirty=true', { stdio: 'inherit' });
