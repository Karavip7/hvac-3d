#!/usr/bin/env python3
"""Настоящий рендер собранной модели в headless Chromium (swiftshader) с локальным three r157.
usage: python3 run.py <page.html> '<json actions>' | @actions.json
  env: VW, VH (размер окна, по умолчанию 1400x950), THREE_DIR (/tmp/three157), WAIT_MS (ожидание загрузки, 15000)
actions: ["eval", js] — выполнить и напечатать результат (строка "EVAL: ...");
         ["wait", ms]; ["shot", path] — скриншот окна; ["eshot", path, css] — скриншот элемента (#c — холст);
         ["click", css]
Внутри страницы доступен window.__dbg: L (LAYOUT), heating, house, setMode(m), enterNode(id), setLayers({...}),
         printPlan({layers, px, cut, site}) → {dataURL, width, height, map{ax,az}}, project(x,y,z), camera, controls.
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
TD = os.environ.get('THREE_DIR', '/tmp/three157')
async def main(page_path, actions):
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': int(os.environ.get('VW', '1400')), 'height': int(os.environ.get('VH', '950'))})
        out = []
        pg.on('pageerror', lambda e: out.append('PAGEERROR ' + str(e)))
        pg.on('console', lambda m: out.append('CONSOLE ' + m.text) if m.type == 'error' else None)
        async def route(r):
            u = r.request.url; name = u.split('/')[-1].split('?')[0]
            if 'three.module.js' in u: await r.fulfill(path=os.path.join(TD, 'three.module.js'), content_type='application/javascript')
            elif '/examples/jsm/' in u: await r.fulfill(path=os.path.join(TD, name), content_type='application/javascript')
            elif u.startswith('file://') or u.startswith('data:'): await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('file://' + os.path.abspath(page_path))
        await pg.wait_for_timeout(int(os.environ.get('WAIT_MS', '15000')))
        for a in actions:
            try:
                k = a[0]
                if k == 'eval':
                    r = await pg.evaluate(a[1])
                    if r is not None: out.append('EVAL: ' + (r if isinstance(r, str) else json.dumps(r, ensure_ascii=False)))
                elif k == 'wait': await pg.wait_for_timeout(a[1])
                elif k == 'shot': await pg.screenshot(path=a[1])
                elif k == 'eshot': await pg.locator(a[2] if len(a) > 2 else '#c').screenshot(path=a[1], timeout=90000)
                elif k == 'click': await pg.click(a[1], timeout=5000)
            except Exception as e:
                out.append('ACTFAIL ' + str(a)[:100] + ' ' + str(e)[:200])
        print('\n'.join(out))
        await b.close()
if __name__ == '__main__':
    acts = sys.argv[2] if len(sys.argv) > 2 else '[]'
    acts = json.load(open(acts[1:])) if acts.startswith('@') else json.loads(acts)
    asyncio.run(main(sys.argv[1], acts))
