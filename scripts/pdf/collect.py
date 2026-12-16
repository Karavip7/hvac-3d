#!/usr/bin/env python3
"""Снимает с собранной модели всё для PDF: данные (LAYOUT, stats), планы систем (printPlan) и 3D-кадры.
usage: python3 collect.py <page.html> <equipment.js> <out_dir> [--url <ссылка на артефакт для QR>]
  env: THREE_DIR (/tmp/three157). Требует: playwright, node; для QR — pip install qrcode (необязательно).
Результат: out_dir/data.json, out_dir/img/plan_{arch,ufh,rad,fc,dhw}.png, out_dir/img/v_*.jpg, out_dir/qr.png
"""
import asyncio, base64, json, os, subprocess, sys
from playwright.async_api import async_playwright

TD = os.environ.get('THREE_DIR', '/tmp/three157')
PAGE, EQF, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
URL = sys.argv[sys.argv.index('--url') + 1] if '--url' in sys.argv else None
os.makedirs(os.path.join(OUT, 'img'), exist_ok=True)

def equipment_json(path):
    js = ("const fs=require('fs'),vm=require('vm');const c={};vm.createContext(c);"
          "vm.runInContext(fs.readFileSync(process.argv[1],'utf8')+';this.E=EQUIPMENT;',c);process.stdout.write(JSON.stringify(c.E));")
    return json.loads(subprocess.check_output(['node', '-e', js, path]).decode('utf8'))

CLEAN = """(()=>{ if(!document.getElementById('cleanCss')){ const st=document.createElement('style'); st.id='cleanCss';
st.textContent='#side{display:none!important} #legend,.legend,.viewcube,#nav,#navbar,#labels,#nodeLabels,#toast,#where,#joy,#walkRooms,#btnBack,#hint,[id*=egend],[class*=egend],[class*=toast],[id*=toast],[class*=navbar],[id*=nav]{visibility:hidden!important}';
document.head.appendChild(st);} document.body.classList.add('ribbon-min'); window.dispatchEvent(new Event('resize')); return 1; })()"""

DATA = """(()=>{ const d=window.__dbg, L=d.L, s=d.heating.stats||{};
 const pick=(a,k)=>(a||[]).map(x=>{const o={}; k.forEach(q=>{ if(x[q]!==undefined) o[q]=x[q]; }); return o;});
 return JSON.stringify({ project:L.project||null, bbox:L.bbox, ext:L.ext, floorY:L.floorY, ceilH:L.ceilH,
  rooms:L.rooms.map(r=>({id:r.id,name:r.name,area:r.area,rect:r.rect,rects:r.rects,load:r.load,cool:r.cool,ufh:r.ufh,rad:r.rad,towel:!!r.towel,fc:r.fc||null,wet:!!r.wet,tech:!!r.tech})),
  ufhLoops:pick(s.ufhLoops,['id','roomName','manifold','lengthM','stepM','anchor']),
  manifolds:pick(s.manifolds,['id','name','ports','anchor']),
  fancoils:pick(s.fancoils,['id','roomName','model','coolW','capCoolW','anchor']),
  radiators:pick(s.radiators,['id','roomName','type','h','l','watts','nominal','anchor']),
  towelRails:pick(s.towelRails,['id','roomName','watts','anchor']),
  thermostats:pick(s.thermostats,['roomName','pos']),
  fixtures:(L.tech&&L.tech.fixtures)||[], furniture:pick(s.furniture,['id','min','max']),
  equipmentAnchors:s.equipmentAnchors||{}, totals:s.totals||{}, rules:s.rules||{}, dangling:(s.dangling||[]).length,
  nodes:(d.heating.nodes||[]).map(n=>({id:n.id,title:n.title,key:n.key})) }); })()"""

LAYER_SETS = {
    'arch': {},
    'ufh': {'ufh': True, 'insul': True, 'pipes': True},
    'rad': {'radiators': True},
    'fc': {'fancoils': True, 'pipesFC': True, 'condensate': True},
    'dhw': {'dhw': True},
}
BASE = {k: False for k in ['ufh', 'insul', 'pipes', 'radiators', 'fancoils', 'pipesFC', 'condensate', 'dhw', 'controls']}
BASE.update({'boiler': True, 'outdoor': True})

def cam_js(p, t):
    return "(()=>{const d=window.__dbg; d.camera.position.set(%s); d.controls.target.set(%s); d.controls.update(); return 1;})()" % (
        ','.join('%.3f' % v for v in p), ','.join('%.3f' % v for v in t))

async def shot_canvas(pg, path):
    r = await pg.evaluate("JSON.stringify(document.querySelector('#c').getBoundingClientRect())")
    r = json.loads(r)
    await pg.screenshot(path=path + '.png', clip={'x': r['x'], 'y': r['y'], 'width': r['width'], 'height': r['height']})
    try:
        from PIL import Image
        im = Image.open(path + '.png').convert('RGB'); im.thumbnail((1700, 1100)); im.save(path + '.jpg', quality=86); os.remove(path + '.png')
    except Exception:
        os.rename(path + '.png', path + '.jpg')

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 1900, 'height': 1250})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url; name = u.split('/')[-1].split('?')[0]
            if 'three.module.js' in u: await r.fulfill(path=os.path.join(TD, 'three.module.js'), content_type='application/javascript')
            elif '/examples/jsm/' in u: await r.fulfill(path=os.path.join(TD, name), content_type='application/javascript')
            elif u.startswith('file://') or u.startswith('data:'): await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('file://' + os.path.abspath(PAGE))
        await pg.wait_for_timeout(15000)
        data = json.loads(await pg.evaluate(DATA))
        data['equipment'] = equipment_json(EQF)
        # ---- планы систем ----
        data['plans'] = {}
        for k, extra in LAYER_SETS.items():
            L = dict(BASE); L.update(extra)
            res = await pg.evaluate("(()=>{const r=window.__dbg.printPlan({layers:%s, px:2400}); return JSON.stringify({u:r.dataURL,w:r.width,h:r.height,map:r.map});})()" % json.dumps(L))
            res = json.loads(res)
            open(os.path.join(OUT, 'img', 'plan_%s.png' % k), 'wb').write(base64.b64decode(res['u'].split(',', 1)[1]))
            data['plans'][k] = {'w': res['w'], 'h': res['h'], 'map': res['map']}
        # ---- 3D-кадры ----
        await pg.evaluate(CLEAN); await pg.wait_for_timeout(800)
        B = data['bbox']; cx, cz = (B['x0'] + B['x1']) / 2, (B['z0'] + B['z1']) / 2
        W, D = B['x1'] - B['x0'], B['z1'] - B['z0']; M = max(W, D)
        views = [('v_ext', '3d', (cx + 0.95 * M, 0.85 * M, cz + 1.05 * M), (cx, 0.6, cz)),
                 ('v_xray_se', 'xray', (cx + 0.9 * M, 0.95 * M, cz + 1.0 * M), (cx, 0.3, cz)),
                 ('v_xray_nw', 'xray', (cx - 0.9 * M, 0.85 * M, cz - 0.9 * M), (cx, 0.3, cz))]
        rooms = [r for r in data['rooms'] if not r['tech']]
        big = max([r for r in rooms if r.get('fc') or r.get('rad')] or rooms, key=lambda r: r['area'])
        wet = next((r for r in rooms if r['wet']), None)
        def room_view(r):
            x0, z0, x1, z1 = r['rect']
            return ((x0 + 0.5, 1.9, z1 - 0.5), ((x0 + x1) / 2 + (x1 - x0) * 0.25, 1.0, z0 + 0.3))
        views.append(('v_room', 'xray') + room_view(big))
        if wet: views.append(('v_wet', 'xray') + room_view(wet))
        for name, mode, pos, tgt in views:
            await pg.evaluate("window.__dbg.setMode('%s')" % mode); await pg.wait_for_timeout(1500)
            await pg.evaluate(CLEAN); await pg.evaluate(cam_js(pos, tgt)); await pg.wait_for_timeout(2500)
            await shot_canvas(pg, os.path.join(OUT, 'img', name))
        node_ids = [n['id'] for n in data['nodes']]
        want = []
        for nid in node_ids:
            if nid in ('Котельная', 'ТН') or nid.startswith('К'): want.append(nid)
        fc_nodes = [n for n in node_ids if n.startswith('ФК')]
        if fc_nodes: want.append(fc_nodes[0])
        data['nodeShots'] = []
        for nid in want[:7]:
            await pg.evaluate("window.__dbg.setMode('3d')"); await pg.wait_for_timeout(800)
            await pg.evaluate("window.__dbg.enterNode(%s)" % json.dumps(nid)); await pg.wait_for_timeout(3000)
            await pg.evaluate(CLEAN); await pg.wait_for_timeout(1200)
            fn = 'n_' + str(len(data['nodeShots']))
            await shot_canvas(pg, os.path.join(OUT, 'img', fn))
            data['nodeShots'].append({'id': nid, 'file': fn + '.jpg', 'title': next((n['title'] for n in data['nodes'] if n['id'] == nid), nid)})
        data['pageErrors'] = errs
        json.dump(data, open(os.path.join(OUT, 'data.json'), 'w'), ensure_ascii=False)
        await b.close()
    if URL:
        try:
            import qrcode
            qrcode.make(URL, box_size=10, border=1).save(os.path.join(OUT, 'qr.png'))
        except Exception as e:
            print('QR не создан (pip install qrcode):', e)
    print('ok', OUT, 'errors:', len(errs))

asyncio.run(main())
