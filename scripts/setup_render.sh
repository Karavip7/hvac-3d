#!/bin/sh
# Готовит three.js r157 для настоящего рендера в headless Chromium (CDN из песочницы недоступен).
# Источник: пакет nicegui==1.4.37 с PyPI (в нём лежит three r157 + OrbitControls + BufferGeometryUtils).
# usage: sh setup_render.sh [/tmp/three157]
set -e
DIR="${1:-/tmp/three157}"
mkdir -p "$DIR" /tmp/_pipdl
[ -f "$DIR/three.module.js" ] && { echo "three already in $DIR"; exit 0; }
pip download "nicegui==1.4.37" --no-deps -d /tmp/_pipdl -q
python3 - "$DIR" <<'PY'
import zipfile, glob, sys, os
d = sys.argv[1]
w = sorted(glob.glob('/tmp/_pipdl/nicegui-1.4.37-*.whl'))[0]
z = zipfile.ZipFile(w)
for n in z.namelist():
    if 'elements/lib/three/' in n and n.endswith('.js'):
        open(os.path.join(d, n.split('/')[-1]), 'wb').write(z.read(n))
PY
cat > "$DIR/RoundedBoxGeometry.js" <<'JS'
import { BoxGeometry } from './three.module.js';
export class RoundedBoxGeometry extends BoxGeometry { constructor(w = 1, h = 1, d = 1) { super(w, h, d, 1, 1, 1); } }
JS
sed -i "s#from 'three'#from './three.module.js'#g" "$DIR/OrbitControls.js" "$DIR/BufferGeometryUtils.js"
grep -o "REVISION = '[0-9]*'" "$DIR/three.module.js"
echo "three ready in $DIR"
