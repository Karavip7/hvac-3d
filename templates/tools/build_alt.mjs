// Сборка тестового (альтернативного) плана: тот же код, другие LAYOUT/EQUIPMENT → dist/alt.html
// usage: node tools/build_alt.mjs [layout] [equipment] [out]
import { execFileSync } from 'child_process'; import path from 'path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const [lay = 'test/layout_alt.js', eq = 'test/equipment_alt.js', out = 'dist/alt.html'] = process.argv.slice(2);
execFileSync(process.execPath, [path.join(root, 'tools/build.mjs'), '--layout', lay, '--equipment', eq, '--out', out], { stdio: 'inherit', cwd: root });
