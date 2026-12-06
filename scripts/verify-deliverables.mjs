import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const requiredDeliverables = [
  'README.md',
  '.gitignore',
  '.firebaserc',
  'firebase.json',
  'firebase/firebase.json',
  'firebase/firestore.rules',
  'firebase/firestore.indexes.json',
  'firebase/SCHEMA.md',
  'zenyth-bot/package.json',
  'zenyth-bot/package-lock.json',
  'zenyth-bot/.env.example',
  'zenyth-bot/.gitignore',
  'zenyth-bot/Procfile',
  'zenyth-bot/railway.json',
  'zenyth-bot/README.md',
  'zenyth-dashboard/package.json',
  'zenyth-dashboard/package-lock.json',
  'zenyth-dashboard/.env.example',
  'zenyth-dashboard/.gitignore',
  'zenyth-dashboard/next.config.mjs',
  'zenyth-dashboard/vercel.json',
  'zenyth-dashboard/README.md'
];

for (const rel of requiredDeliverables) {
  const full = path.join(repoRoot, rel);
  assert.equal(fs.existsSync(full), true, `Missing required deliverable: ${rel}`);
}

const rootGitignore = fs.readFileSync(path.join(repoRoot, '.gitignore'), 'utf8');
assert.match(rootGitignore, /^\.env$/m);
assert.match(rootGitignore, /^\.env\.local$/m);

console.log(`Deliverables verification PASSED (${requiredDeliverables.length}/${requiredDeliverables.length} files present).`);
