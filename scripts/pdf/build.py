#!/usr/bin/env python3
"""Собирает HTML инженерного предложения из данных collect.py.
usage: python3 build.py <collect_dir> [meta.json] -> <collect_dir>/kp.html
meta.json (необязательно, всё поля необязательны):
 { "city": "Душанбе", "tWinter": -9, "tSummer": 40, "stage": "ЭП", "date": "декабрь 2026",
   "company": { "name": "...", "phone": "...", "site": "...", "logo": "/abs/logo.png" },
   "people": 4, "power": "380 В", "notes": ["строка", ...] }
Цены берутся из EQUIPMENT.*.price (число за единицу); валюта — EQUIPMENT.currency. Нет цен — нет страницы сметы.
"""
import html, json, os, re, sys, shutil

D = sys.argv[1]
META = json.load(open(sys.argv[2])) if len(sys.argv) > 2 and os.path.exists(sys.argv[2]) else {}
data = json.load(open(os.path.join(D, 'data.json')))
EQ = data.get('equipment') or {}
e = html.escape
HERE = os.path.dirname(os.path.abspath(__file__))

def fmt(n, d=0):
    if n is None: return '—'
    s = f"{n:,.{d}f}".replace(',', ' ')
    return s.replace('.', ',')
def kw(w): return fmt(w / 1000, 1) + ' кВт'

proj = data.get('project') or {}
NAME = proj.get('name') or 'Жилой дом'
rooms = [r for r in data['rooms']]
living = [r for r in rooms if not r.get('tech')]
area = sum(r['area'] for r in rooms)
T = data.get('totals') or {}
heatW = T.get('heatW') or sum(r.get('load') or 0 for r in rooms)
coolW = T.get('coolW') or sum(r.get('cool') or 0 for r in rooms)
loops, fcs, rads, trs = data['ufhLoops'], data['fancoils'], data['radiators'], data['towelRails']
mans = data['manifolds']
HP = EQ.get('heatPump') or {}
VENDOR = (EQ.get('vendor') or {}).get('name') or HP.get('brand') or ''
HPNAME = ' '.join(x for x in [HP.get('brand') if HP.get('brand') not in (None, 'на выбор') else '', HP.get('model') or 'воздух–вода'] if x).strip()
city = META.get('city'); tw, ts = META.get('tWinter'), META.get('tSummer')
CLIM_W = f"{tw:+d} °C".replace('+', '+') if isinstance(tw, (int, float)) else 'расчётной зимней температуре'
CLIM_S = f"+{ts} °C" if isinstance(ts, (int, float)) else 'расчётной летней температуре'
STAGE = META.get('stage', 'ЭП'); DATE = META.get('date', '')
COMP = META.get('company') or {}
has_rad, has_fc, has_ufh = bool(rads), bool(fcs), bool(loops)
man_kind = lambda m: 'rad' if m['id'] in ('КР',) else ('fc' if m['id'] in ('КФ',) else 'ufh')

# ---------- планы: картинка printPlan + SVG-метки в мировых координатах ----------
def to_px(plan, x, z):
    m = data['plans'][plan]['map']
    return m['ax'][0] * x + m['ax'][1], m['az'][0] * z + m['az'][1]

def plan_svg(plan, marks):
    P = data['plans'][plan]; W, H = P['w'], P['h']; s = W / 760.0
    o = [f'<div class="plan"><img src="img/plan_{plan}.png" alt=""><svg viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid meet">']
    for m in marks:
        x, y = to_px(plan, m['x'], m['z'])
        if m.get('kind') == 'room':
            o.append(f'<text x="{x:.0f}" y="{y - 6*s:.0f}" text-anchor="middle" class="rt" style="font-size:{17*s:.0f}px;stroke-width:{5*s:.0f}px">{e(m["text"])}</text>'
                     f'<text x="{x:.0f}" y="{y + 12*s:.0f}" text-anchor="middle" class="rs" style="font-size:{13*s:.0f}px;stroke-width:{5*s:.0f}px">{e(m.get("sub", ""))}</text>')
            chips = m.get('chips', []); cw = lambda c: (12 + len(c[0]) * 8.5) * s
            tot = sum(cw(c) + 5 * s for c in chips) - 5 * s; cx = x - tot / 2
            for c in chips:
                o.append(f'<rect x="{cx:.0f}" y="{y + 19*s:.0f}" width="{cw(c):.0f}" height="{18*s:.0f}" rx="{9*s:.0f}" fill="{c[1]}"/>'
                         f'<text x="{cx + cw(c)/2:.0f}" y="{y + 32*s:.0f}" text-anchor="middle" class="ct" style="font-size:{11.5*s:.0f}px">{e(c[0])}</text>')
                cx += cw(c) + 5 * s
        else:
            t = m['text']; col = m.get('color', '#14171c'); dy = m.get('dy', -24) * s
            tw_ = (12 + len(t) * 8.4) * s
            o.append(f'<line x1="{x:.0f}" y1="{y:.0f}" x2="{x:.0f}" y2="{y + dy + 9*s:.0f}" stroke="{col}" stroke-width="{2*s:.1f}"/>'
                     f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{4.5*s:.0f}" fill="{col}" stroke="#fff" stroke-width="{2*s:.0f}"/>'
                     f'<rect x="{x - tw_/2:.0f}" y="{y + dy - 9*s:.0f}" width="{tw_:.0f}" height="{19*s:.0f}" rx="{3*s:.0f}" fill="{col}"/>'
                     f'<text x="{x:.0f}" y="{y + dy + 5*s:.0f}" text-anchor="middle" class="mt" style="font-size:{12.5*s:.0f}px">{e(t)}</text>')
    o.append('</svg></div>')
    return ''.join(o)

def room_center(r):
    rs = r.get('rects') or [r['rect']]
    b = max(rs, key=lambda q: (q[2] - q[0]) * (q[3] - q[1]))
    return (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
def A(a): return {'x': a[0], 'z': a[2]}

# ---------- страницы ----------
pages, N = [], [0]
def stamp(title):
    who = e(COMP.get('name', '')) + ' · ' if COMP.get('name') else ''
    return (f'<div class="stamp"><div>{who}<b>{e(NAME)}</b> · отопление{", охлаждение" if has_fc else ""}, ГВС на тепловом насосе</div>'
            f'<div>{e(title)}</div><div>Стадия: {e(STAGE)}</div><div>Лист {N[0]}</div></div>')
def page(title, inner):
    N[0] += 1
    pages.append(f'<section class="pg"><div class="body">{inner}</div>{stamp(title)}</section>')

# 1. обложка
N[0] += 1
systems = ['тёплый пол'] if has_ufh else []
if has_rad: systems.append('радиаторы')
if has_fc: systems.append('охлаждение фанкойлами')
systems.append('горячая вода')
logo = f'<img class="logo" src="{e(os.path.basename(COMP["logo"]))}">' if COMP.get('logo') and os.path.exists(COMP['logo']) else ''
if logo: shutil.copy(COMP['logo'], D)
meta_lines = [f'<b>Объект:</b> {e(NAME)}, {len(living)} помещений, {fmt(area, 1)} м²']
if city: meta_lines.append(f'<b>Климат:</b> {e(city)}, {CLIM_W} зимой' + (f' / {CLIM_S} летом' if has_fc else ''))
meta_lines.append(f'<b>Стадия:</b> {e(STAGE)}' + (f'<br><b>Дата:</b> {e(DATE)}' if DATE else ''))
if COMP.get('name'): meta_lines.append(f'<b>Исполнитель:</b> {e(COMP["name"])}' + (f', {e(COMP["phone"])}' if COMP.get('phone') else ''))
pages.append(f'''<section class="pg cover"><div class="side">{logo}<div class="kick">Инженерное предложение</div>
<h1>Отопление{", охлаждение" if has_fc else ""} и горячая вода для вашего дома</h1>
<p>{e(NAME)}. Тепловой насос {e(HPNAME)} круглый год греет дом{", летом охлаждает его" if has_fc else ""} и готовит горячую воду. Системы: {", ".join(systems)}.</p>
<div class="meta">{"<br>".join(meta_lines)}</div></div>
<div class="hero"><img src="img/v_xray_se.jpg" alt=""></div></section>''')

# 2. коротко
pts = []
if has_ufh: pts.append(f'<li><b>Тёплый пол</b> в {sum(1 for r in living if r.get("ufh"))} помещениях — основное отопление, {len(loops)} контуров</li>')
if has_rad: pts.append(f'<li><b>Радиаторы под окнами</b> ({len(rads)} шт) — догрев и защита от холода от стёкол' + (f'; полотенцесушители в санузлах ({len(trs)} шт)' if trs else '') + '</li>')
if has_fc: pts.append(f'<li><b>Настенные фанкойлы</b> в {len(fcs)} помещениях — летом охлаждают воздух водой 7 °C, без фреона в доме</li>')
dhw = EQ.get('dhwTank') or {}
pts.append(f'<li><b>Горячая вода</b> — {e(dhw.get("title", "бойлер косвенного нагрева").split("(")[0].strip().lower())}, нагрев тепловым насосом, рециркуляция</li>')
pts.append('<li><b>Одна котельная</b>, наружный блок теплового насоса — у её стены на площадке</li>')
pts.append('<li><b>Все трубы в полу</b>, к приборам — вертикальные подъёмы у стен; под потолком и над окнами труб нет</li>')
stats = [(kw(heatW), f'нужно тепла зимой при {CLIM_W}')]
if has_fc: stats.append((kw(coolW), f'нужно холода летом (≈ {kw(coolW*0.7)} одновременно)'))
stats.append((e(re.sub(r'\s*\(.*?\)', '', HP.get('model') or 'ТН')), 'тепловой насос' + (f' {e(VENDOR)}' if VENDOR and VENDOR != 'на выбор' else '')))
if has_ufh: stats.append((f"{fmt(T.get('ufhM') or sum(l['lengthM'] for l in loops))} м", f'труб тёплого пола, {len(loops)} контуров'))
if has_rad: stats.append((f'{len(rads)}' + (f' + {len(trs)}' if trs else ''), 'радиаторов' + (' и полотенцесушителей' if trs else '')))
if has_fc: stats.append((str(len(fcs)), 'настенных фанкойлов'))
toc = ['Как устроен ваш дом — план с оборудованием', 'Как работает система', 'Схема котельной', 'Планы систем', '3D-визуализация', 'Оборудование и порядок работ']
page('Коротко о решении', f'''<div class="g2e"><div class="col"><div class="kick">Коротко о решении</div><h2>Что будет в вашем доме</h2>
<ul class="pts">{"".join(pts)}</ul></div>
<div class="col"><div class="kick">Главные цифры</div><div class="stats">{"".join(f"<div><b>{a}</b><span>{b}</span></div>" for a, b in stats)}</div>
<div class="toc"><div class="kick" style="margin-top:6mm">Содержание</div><ol>{"".join(f"<li>{t}</li>" for t in toc)}</ol></div></div></div>''')

# 3. как устроен дом
marks, rows = [], ''
nrad = {}
for r in rads: nrad[r['roomName']] = nrad.get(r['roomName'], 0) + 1
nloop = {}
for l in loops: nloop[l['roomName']] = nloop.get(l['roomName'], 0) + 1
fcm = {f['roomName']: f['model'] for f in fcs}
for r in rooms:
    chips = []
    if r.get('ufh'): chips.append(('ТП', '#e8590c'))
    if nrad.get(r['name']): chips.append(('Р' + (f'×{nrad[r["name"]]}' if nrad[r['name']] > 1 else ''), '#c92a2a'))
    if r.get('towel'): chips.append(('ПС', '#7048e8'))
    if r.get('fc'): chips.append(('ФК', '#087f5b'))
    if r.get('tech'): chips.append(('ТН', '#1c7ed6'))
    cx, cz = room_center(r)
    marks.append({'kind': 'room', 'x': cx, 'z': cz, 'text': r['name'], 'sub': f"{fmt(r['area'], 1)} м²", 'chips': chips})
    if r.get('tech'): continue
    ufh = f"{nloop.get(r['name'], 0)} × {int(round(r['ufh']['step'] * 1000))} мм" if r.get('ufh') else '—'
    rad = f"{nrad[r['name']]} шт" if nrad.get(r['name']) else ('полотенцесуш.' if r.get('towel') else '—')
    rows += (f"<tr><td>{e(r['name'])}</td><td class=n>{fmt(r['area'], 1)}</td><td class=n>{fmt(r.get('load'))}</td>"
             f"<td class=n>{fmt(r['cool']) if r.get('cool') else '—'}</td><td>{ufh}</td><td>{rad}</td>" + (f"<td>{e(fcm.get(r['name'], '—'))}</td>" if has_fc else '') + '</tr>')
rows += (f"<tr class=tot><td>Итого</td><td class=n>{fmt(area, 1)}</td><td class=n>{fmt(heatW)}</td><td class=n>{fmt(coolW) if coolW else '—'}</td>"
         f"<td>{len(loops)} конт.</td><td>{len(rads)}{' + ' + str(len(trs)) if trs else ''}</td>" + (f"<td>{len(fcs)} шт</td>" if has_fc else '') + '</tr>')
legend = '<span><i style="background:#e8590c"></i>ТП — тёплый пол</span>'
if has_rad: legend += '<span><i style="background:#c92a2a"></i>Р — радиатор</span>'
if trs: legend += '<span><i style="background:#7048e8"></i>ПС — полотенцесушитель</span>'
if has_fc: legend += '<span><i style="background:#087f5b"></i>ФК — фанкойл</span>'
legend += '<span><i style="background:#1c7ed6"></i>ТН — котельная</span>'
page('Как устроен ваш дом', f'''<div class="gp"><div>{plan_svg('arch', marks)}<div class="lg">{legend}</div></div>
<div class="col"><div class="kick">Как устроен ваш дом</div><h2>Что стоит в каждой комнате</h2>
<p>Зимой основное тепло даёт {"тёплый пол" if has_ufh else "радиаторы"}{", радиаторы под окнами добавляют тепло и отсекают холод от стёкол" if has_rad and has_ufh else ""}.{" Летом охлаждают фанкойлы на стенах." if has_fc else ""}</p>
<table class="sm"><tr><th>Помещение</th><th class=n>м²</th><th class=n>Тепло, Вт</th><th class=n>Холод, Вт</th><th>Тёплый пол</th><th>Радиатор</th>{"<th>Фанкойл</th>" if has_fc else ""}</tr>{rows}</table>
<p class="cap">Тепло — теплопотери при {CLIM_W} снаружи и +21 °C внутри.{f" Холод — теплопритоки при {CLIM_S} снаружи и +24 °C внутри." if has_fc else ""} Оценка эскизной стадии.</p></div></div>''')

# 4. как работает
def flow(items):
    s = ''
    for i, (t, sub, col) in enumerate(items):
        if i: s += '<div class="arr">▼</div>'
        s += f'<div class="fb" style="border-left-color:{col}"><b>{e(t)}</b><span>{e(sub)}</span></div>'
    return s
buf = EQ.get('bufferTank') or {}
win = [(f'Тепловой насос {HP.get("model") or ""}'.strip(), 'берёт тепло из уличного воздуха', '#1c7ed6'),
       ('Буферная ёмкость', 'накапливает тепло, сглаживает включения', '#495057')]
if has_ufh: win.append(('Тёплый пол 35/30 °C', 'коллекторы ' + ', '.join(m['id'] for m in mans if man_kind(m) == 'ufh'), '#e8590c'))
if has_rad: win.append(('Радиаторы 50/40 °C', 'коллектор КР', '#c92a2a'))
cols = [f'<div><div class="mode" style="background:#fff5f5;color:#c92a2a">Зима — отопление</div>{flow(win)}<p class="cap">Температура воды меняется по погоде: чем теплее на улице, тем ниже — тем дешевле.</p></div>']
if has_fc:
    cols.append('<div><div class="mode" style="background:#e6fcf5;color:#087f5b">Лето — охлаждение</div>' + flow([
        ('Тепловой насос', 'работает в обратную сторону, охлаждает воду до 7 °C', '#1c7ed6'), ('Буферная ёмкость', 'в изоляции от конденсата', '#495057'),
        ('Фанкойлы 7/12 °C', f'{len(fcs)} настенных блоков · коллектор КФ', '#087f5b'), ('Конденсат', 'по трубам с уклоном в канализацию', '#ae3ec9')]) +
        '<p class="cap">Тёплый пол и радиаторы летом закрыты автоматически.</p></div>')
cols.append('<div><div class="mode" style="background:#fff4e6;color:#d9480f">Круглый год — горячая вода</div>' + flow([
    ('Тепловой насос', 'по приоритету переключается на нагрев воды трёхходовым клапаном', '#1c7ed6'),
    ('Бойлер ГВС', 'вода 50–55 °C, раз в неделю ТЭН прогревает до 60 °C', '#f08c00'),
    ('Рециркуляция', 'горячая вода из крана сразу', '#d9480f'), ('Санузлы и кухня', 'подводки в полу, подъёмы у стен', '#22b8cf')]) + '</div>')
page('Как работает система', f'<div class="kick">Как работает система</div><h2>Один тепловой насос — {len(cols)} режима</h2><div class="g3">{"".join(cols)}</div>')

# 5. схема котельной (генерируется по составу систем)
groups = []
if has_ufh: groups.append(('Группа ТП', 'смес. 35/30 °C', '#e03131', [m for m in mans if man_kind(m) == 'ufh']))
if has_rad: groups.append(('Группа радиат.', 'смес. 50/40 °C', '#c92a2a', [m for m in mans if man_kind(m) == 'rad']))
if has_fc: groups.append(('Группа ФК', 'прямая 7/12 °C', '#0ca678', [m for m in mans if man_kind(m) == 'fc']))
gy0, gh = 40, 125
sv = ['<svg viewBox="0 0 1000 520" class="sch"><g class="bx">',
      f'<rect x="20" y="190" width="140" height="120" rx="6"/><text x="90" y="235" class="b">ТН-1</text><text x="90" y="258">{e((HP.get("model") or "")[:16])}</text><text x="90" y="279">наружный блок</text>',
      '<rect x="215" y="215" width="90" height="70" rx="6"/><text x="260" y="245" class="b">3-ход.</text><text x="260" y="266">клапан</text>',
      '<rect x="360" y="120" width="110" height="170" rx="30"/><text x="415" y="200" class="b">Буфер</text>',
      '<rect x="360" y="350" width="110" height="150" rx="30"/><text x="415" y="420" class="b">Бойлер</text><text x="415" y="442">ГВС</text>',
      '<rect x="525" y="60" width="40" height="300" rx="4" class="gr"/><text x="545" y="50" class="s">гребёнка</text>',
      '<rect x="215" y="400" width="90" height="60" rx="6"/><text x="260" y="425" class="b">В1</text><text x="260" y="446">ввод воды</text>',
      '<rect x="610" y="420" width="150" height="70" rx="6"/><text x="685" y="450" class="b">Т3 / Т4</text><text x="685" y="472">санузлы, кухня</text>']
pipes = ['<path d="M160 230 H215" stroke="#e03131"/><path d="M160 275 H200 V300" stroke="#1c7ed6"/><path d="M305 235 H360" stroke="#e03131"/>',
         '<path d="M290 285 V390 H360" stroke="#e03131"/><path d="M470 160 H525" stroke="#e03131"/><path d="M470 250 H525" stroke="#1c7ed6"/>',
         '<path d="M470 440 H610" stroke="#f08c00"/><path d="M305 430 H360" stroke="#22b8cf"/>']
for i, (t, sub, col, ms) in enumerate(groups):
    y = gy0 + i * gh
    sv.append(f'<rect x="610" y="{y}" width="150" height="70" rx="6"/><text x="685" y="{y+30}" class="b">{t}</text><text x="685" y="{y+52}">{sub}</text>')
    pipes.append(f'<path d="M565 {y+35} H610" stroke="{col}"/>')
    for j, m in enumerate(ms[:3]):
        my = y + j * 42 - (len(ms[:3]) - 1) * 21 + 10
        sv.append(f'<rect x="830" y="{my}" width="150" height="38" rx="6"/><text x="905" y="{my+25}" class="b">{e(m["id"])} · {m["ports"]} вых.</text>')
        pipes.append(f'<path d="M760 {y+35} H795 V{my+19} H830" stroke="{col}"/>')
sv.append('</g><g fill="none" stroke-width="5">' + ''.join(pipes) + '</g>')
sv.append('<g class="lb"><text x="20" y="40" class="h">Обозначения</text><text x="20" y="66"><tspan fill="#e03131">━━</tspan> подача Т1</text><text x="20" y="90"><tspan fill="#1c7ed6">━━</tspan> обратка Т2</text>'
          + ('<text x="20" y="114"><tspan fill="#0ca678">━━</tspan> фанкойлы Х1/Х2</text>' if has_fc else '') +
          '<text x="20" y="138"><tspan fill="#f08c00">━━</tspan> горячая вода Т3</text><text x="20" y="162"><tspan fill="#22b8cf">━━</tspan> холодная вода В1</text></g></svg>')
extra_eq = [EQ[k]['title'] for k in ('expansionTank', 'safetyGroup', 'filter', 'antifreeze', 'controller') if isinstance(EQ.get(k), dict) and EQ[k].get('title')]
page('Схема котельной', f'''<div class="kick">Схема котельной</div><h2>Как подключено оборудование</h2><div class="schw">{"".join(sv)}</div>
<p class="cap">Упрощённая принципиальная схема.{(" Также: " + "; ".join(e(x).lower() for x in extra_eq) + ".") if extra_eq else ""}</p>''')

# 6+. планы систем
def plan_page(title, plan, mk, right):
    page(title, f'<div class="gp"><div>{plan_svg(plan, mk)}</div><div class="col">{right}</div></div>')
def table(head, rows, cls='sm'):
    return f'<table class="{cls}"><tr>{"".join(head)}</tr>{rows}</table>'
if has_ufh:
    mk = [dict(A(m['anchor']), text=m['id'], color='#e8590c', dy=-30) for m in mans if man_kind(m) == 'ufh']
    mk += [dict(A(l['anchor']), text=l['id'], color='#495057', dy=-20) for l in loops]
    rows = ''.join(f"<tr><td>{e(l['id'])}</td><td>{e(l['roomName'])}</td><td class=n>{fmt(l['lengthM'], 1)}</td><td class=n>{int(round(l['stepM']*1000))}</td></tr>" for l in sorted(loops, key=lambda l: l['id']))
    cls = 'sm xs' if len(loops) > 16 else 'sm'
    pipe = (EQ.get('ufhPipe') or {}).get('model', 'PE-RT 16×2')
    plan_page('План: тёплый пол', 'ufh', mk, f'''<div class="kick">План · тёплый пол</div><h2>{len(loops)} контуров от {sum(1 for m in mans if man_kind(m)=="ufh")} коллекторов</h2>
<p>Каждая комната — свои контуры и свой термостат. Труба {e(pipe)}, длина контура ≤ 90 м.</p>
{table(["<th>Контур</th><th>Помещение</th><th class=n>Длина, м</th><th class=n>Шаг, мм</th>"], rows, cls)}''')
if has_rad:
    mk = [dict(A(r['anchor']), text=r['id'], color='#c92a2a') for r in rads] + [dict(A(t['anchor']), text=t['id'], color='#7048e8') for t in trs]
    mk += [dict(A(m['anchor']), text=m['id'], color='#14171c', dy=30) for m in mans if man_kind(m) == 'rad']
    rows = ''.join(f"<tr><td>{e(r['id'])}</td><td>{e(r['roomName'])}</td><td>тип {e(str(r.get('type','')))}, {r.get('h')}×{r.get('l')}</td><td class=n>{fmt(r.get('watts'))}</td></tr>" for r in rads)
    rows += ''.join(f"<tr><td>{e(t['id'])}</td><td>{e(t['roomName'])}</td><td>полотенцесушитель</td><td class=n>{fmt(t.get('watts'))}</td></tr>" for t in trs)
    plan_page('План: радиаторы', 'rad', mk, f'''<div class="kick">План · радиаторы</div><h2>Радиаторы под окнами</h2>
<p>Нижнее подключение, термоголова. Каждый прибор — отдельный луч от коллектора КР в полу.</p>
{table(["<th>№</th><th>Помещение</th><th>Прибор</th><th class=n>Вт</th>"], rows)}<p class="cap">Мощность при воде 50/40 °C (паспорт 75/65/20 × 0,385).</p>''')
if has_fc:
    mk = [dict(A(f['anchor']), text=f['id'], color='#087f5b') for f in fcs] + [dict(A(m['anchor']), text=m['id'], color='#14171c', dy=30) for m in mans if man_kind(m) == 'fc']
    rows = ''.join(f"<tr><td>{e(f['id'])}</td><td>{e(f['roomName'])}</td><td>{e(f['model'])}</td><td class=n>{fmt(f.get('coolW'))}</td><td class=n>{fmt((f.get('capCoolW') or 0)/1000, 2)}</td></tr>" for f in fcs)
    src = (EQ.get('fcWall') or {}).get('source') or ('каталог ' + (EQ.get('fcWall') or {}).get('brand', '') if (EQ.get('fcWall') or {}).get('inCatalog') else 'типовая позиция')
    plan_page('План: охлаждение', 'fc', mk, f'''<div class="kick">План · охлаждение</div><h2>{len(fcs)} настенных фанкойлов</h2>
<p>Вода 7 °C идёт от коллектора КФ в полу и поднимается к фанкойлу у стены. Конденсат уходит с уклоном в канализацию.</p>
{table(["<th>№</th><th>Помещение</th><th>Модель</th><th class=n>Нужно, Вт</th><th class=n>Мощн., кВт</th>"], rows)}<p class="cap">Данные фанкойлов: {e(src)}. Мощность — номинальная при 7/12 °C.</p>''')
mk = []
for f in data.get('fixtures') or []:
    if f.get('kind') in ('sink', 'shower'): mk.append({'x': f['x'], 'z': f['z'], 'text': {'sink': 'Раковина', 'shower': 'Душ'}[f['kind']], 'color': '#f08c00'})
ea = data.get('equipmentAnchors') or {}
if 'dhwTank' in ea: mk.append(dict(A(ea['dhwTank']), text='Бойлер ГВС', color='#14171c', dy=34))
wet = [r['name'] for r in living if r.get('wet')]
plan_page('План: горячая и холодная вода', 'dhw', mk, f'''<div class="kick">План · вода</div><h2>Горячая и холодная вода</h2><ul class="pts">
<li><b>Ввод холодной воды</b> в котельной: фильтр, счётчик, редуктор давления</li>
<li><b>Бойлер</b> нагревается тепловым насосом, ТЭН — дезинфекция раз в неделю</li>
<li><b>Рециркуляция Т4</b> — горячая вода у крана сразу</li><li><b>Трубы в полу</b>, к приборам — подъёмы по стене</li>
<li><b>Мокрые зоны:</b> {e(", ".join(wet) or "по плану")}, кухня</li></ul>''')

# 3D
page('3D: общий вид', '<div class="g3d"><div class="cell"><img class="img" src="img/v_ext.jpg"><div class="cap">Дом снаружи</div></div><div class="cell"><img class="img" src="img/v_xray_nw.jpg"><div class="cap">«Рентген»: стены прозрачные, видны все системы</div></div></div>')
ns = {n['id']: n for n in data.get('nodeShots', [])}
def cell(f, cap, big=False):
    return f'<div class="cell{" big" if big else ""}"><img class="img" src="img/{f}"><div class="cap">{e(cap)}</div></div>'
if 'Котельная' in ns:
    side = [ns[k] for k in ns if k not in ('Котельная', 'ТН') and not k.startswith('ФК')][:2]
    while len(side) < 2: side.append({'file': 'v_xray_se.jpg', 'title': 'Общий вид систем'})
    page('3D: котельная и коллекторы', '<div class="g3e">' + cell(ns['Котельная']['file'], ns['Котельная']['title'], True) + ''.join(cell(s['file'], s['title']) for s in side) + '</div>')
fcn = next((ns[k] for k in ns if k.startswith('ФК')), None)
big = fcn or {'file': 'v_room.jpg', 'title': 'Приборы в комнате'}
page('3D: приборы в комнатах', '<div class="g3e">' + cell(big['file'], big['title'], True) + cell('v_room.jpg', 'Самая большая комната: приборы и трассы') +
     (cell('v_wet.jpg', 'Санузел: приборы, полотенцесушитель, стояк') if os.path.exists(os.path.join(D, 'img', 'v_wet.jpg')) else cell('v_xray_nw.jpg', 'Общий вид')) + '</div>')

# ТН
spec = ''.join(f"<tr><td>{e(str(a))}</td><td class=n>{e(str(b))}</td></tr>" for a, b in (HP.get('specs') or [])[:8])
qr = os.path.exists(os.path.join(D, 'qr.png'))
hp_img = ns['ТН']['file'] if 'ТН' in ns else 'v_ext.jpg'
hp_src = HP.get('source') or (('каталог ' + HP.get('brand', '')) if HP.get('inCatalog') else 'типовая позиция — уточнить модель')
page('Тепловой насос', f'''<div class="gp2">{cell(hp_img, "Наружный блок у стены котельной на площадке с виброопорами")}
<div class="col"><div class="kick">Тепловой насос</div><h2>{e(HPNAME)}</h2><p>{e(HP.get("note") or HP.get("verdict") or "")}</p>
<table class="sm">{spec}</table><p class="cap">Источник данных: {e(hp_src)}.</p>
{'<div class="qr"><img src="qr.png"><p><b>Интерактивная 3D-модель</b><br>Пройдитесь по дому и рассмотрите каждый узел.</p></div>' if qr else ''}</div></div>''')

# спецификация (+ смета при наличии цен)
items = [(k, v) for k, v in EQ.items() if isinstance(v, dict) and v.get('title')]
cur = EQ.get('currency', '')
def qnum(q):
    m = re.match(r'\s*[≈~]?\s*([\d\s]+[,.]?\d*)', str(q or ''))
    try: return float(m.group(1).replace(' ', '').replace(',', '.')) if m else None
    except ValueError: return None
priced = any(isinstance(v.get('price'), (int, float)) for _, v in items)
rows, total = '', 0
for i, (k, q) in enumerate(items, 1):
    src = q.get('source') or (('каталог ' + (q.get('brand') or '')) if q.get('inCatalog') else 'типовая позиция')
    pr = q.get('price'); qty = qnum(q.get('qty')); sm = pr * qty if isinstance(pr, (int, float)) and qty else None
    if sm: total += sm
    rows += (f"<tr><td class=n>{i}</td><td>{e(q['title'])}</td><td>{e(q.get('model') or '')}</td><td>{e(str(q.get('qty') or ''))}</td><td>{e(src)}</td>"
             + (f"<td class=n>{fmt(pr) if isinstance(pr,(int,float)) else '—'}</td><td class=n>{fmt(sm) if sm else '—'}</td>" if priced else '') + '</tr>')
if priced: rows += f"<tr class=tot><td></td><td colspan=5>Итого оборудование (без монтажа), {e(cur)}</td><td class=n>{fmt(total)}</td></tr>"
head = '<th class=n>№</th><th>Наименование</th><th>Марка / модель</th><th>Кол-во</th><th>Источник</th>' + (f'<th class=n>Цена, {e(cur)}</th><th class=n>Сумма</th>' if priced else '')
page('Спецификация оборудования', f'''<div class="kick">Оборудование</div><h2>Спецификация{" и стоимость" if priced else ""}</h2>
<table class="sm xs"><tr>{head}</tr>{rows}</table><p class="cap">«Типовая позиция» — подбирается при рабочем проекте; марка уточняется с заказчиком.{" Цены — по данным заказчика/поставщика на дату предложения." if priced else ""}</p>''')

# порядок работ
need = [f'<li><b>Электропитание</b> {e(META.get("power") or "уточнить: 220 или 380 В")}, выделенная линия для теплового насоса</li>',
        '<li><b>Площадка</b> под наружный блок у стены котельной</li>', '<li><b>Решение по отделке</b> пола — от покрытия зависит шаг тёплого пола</li>']
need += [f'<li>{e(n)}</li>' for n in META.get('notes', [])]
page('Порядок работ', '''<div class="kick">Порядок работ</div><h2>Как будем делать</h2><div class="steps">
<div><b>1</b><h3>Проект</h3><p>Уточняем план, высоту потолков, напряжение в сети. Рабочие чертежи и смета.</p></div>
<div><b>2</b><h3>Черновой монтаж</h3><p>Котельная, коллекторы в нишах, трубы в полу до стяжки, подъёмы к приборам, канализация конденсата.</p></div>
<div><b>3</b><h3>Опрессовка</h3><p>Проверяем все контуры давлением до заливки стяжки. Акт с фото.</p></div>
<div><b>4</b><h3>Стяжка и отделка</h3><p>Заливка стяжки, отделка стен, набор прочности стяжки.</p></div>
<div><b>5</b><h3>Чистовой монтаж</h3><p>Приборы, тепловой насос, автоматика, термостаты.</p></div>
<div><b>6</b><h3>Пуск и обучение</h3><p>Наладка, балансировка контуров, первый прогрев стяжки, обучение управлению.</p></div></div>
<div class="kick" style="margin-top:8mm">Что нужно от вас</div><ul class="pts">''' + ''.join(need) + '</ul>')

css = open(os.path.join(HERE, 'style.css')).read()
open(os.path.join(D, 'kp.html'), 'w').write(f'<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Инженерное предложение — {e(NAME)}</title><style>{css}</style></head><body>{"".join(pages)}</body></html>')
print('pages', len(pages), '->', os.path.join(D, 'kp.html'))
