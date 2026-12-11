
// Assemble tous les fichiers de src/ dans un seul bundle : dist/<nom du package>.js
// Chaque carte est enfermée dans sa propre fonction : pas de conflit de variables entre cartes.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const files = readdirSync(join(root, 'src')).filter((f) => f.endsWith('.js')).sort();

let out = `/*! ${pkg.name} v${pkg.version} - bundle généré par scripts/build.mjs, ne pas modifier à la main */\n`;
for (const f of files) {
  const code = readFileSync(join(root, 'src', f), 'utf8').replace(/\s+$/, '');
  out += `\n/* ===== ${f} ===== */\n(() => {\n${code}\n})();\n`;
}

mkdirSync(join(root, 'dist'), { recursive: true });
const target = join(root, 'dist', `${pkg.name}.js`);
writeFileSync(target, out);
console.log(`dist/${pkg.name}.js : ${files.length} cartes, ${(out.length / 1024).toFixed(1)} Ko (v${pkg.version})`);
