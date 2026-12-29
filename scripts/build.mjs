// Stage the site in _site and stamp sw.js with a hash of everything it serves, so browsers see
// each deploy as a new version. Fails when a file is missing from the service worker's list.
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function shell() {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  return Function('return ' + sw.match(/const SHELL = (\[[\s\S]*?\]);/)[1])().map(p => (p === './' ? 'index.html' : p));
}

export function build(out = join(root, '_site')) {
  const files = shell();
  const index = readFileSync(join(root, 'index.html'), 'utf8');
  const worker = readFileSync(join(root, 'js/worker.js'), 'utf8');
  const used = [...index.matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)].map(m => m[1]);
  used.push('js/worker.js', ...[...worker.matchAll(/'(vision\/[^']+)'/g)].map(m => 'js/' + m[1]));
  const missing = used.filter(f => !files.includes(f));
  if (missing.length) throw Error('Not listed in sw.js: ' + missing.join(', '));
  const hash = createHash('sha256');
  rmSync(out, { recursive: true, force: true });
  for (const f of files) {
    hash.update(f).update(readFileSync(join(root, f)));
    mkdirSync(dirname(join(out, f)), { recursive: true });
    cpSync(join(root, f), join(out, f));
  }
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const version = hash.update(sw).digest('hex').slice(0, 12);
  writeFileSync(join(out, 'sw.js'), sw.replace('piecefinder-BUILD', 'piecefinder-' + version));
  return version;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log('Built version', build());
