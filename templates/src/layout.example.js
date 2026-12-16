// ПРИМЕР LAYOUT реального дома 186 м² (снят с чертежа). Схема полей — references/LAYOUT_SCHEMA.md.
// ===== LAYOUT (проект 2): одноэтажный дом по чертежу заказчика =====
// Единицы — метры, Y вверх. План: X слева→направо, Z сверху чертежа (север/сад) → вниз (юг/вход).
// Начало координат — внешний угол левой верхней стены. Масштаб снят с чертежа (≈ 39.9 px/м, сверено по площадям).
// Наружные стены 0.4 м (кладка + утеплитель). Перегородки — толщина t у каждой.
// Гостиная, кухня и холл — единое открытое пространство (между ними стен нет, только границы зон).
const LAYOUT = {
  project: { name: 'Дом 186 м²', file: 'Дом_186_ТН_ТП_ФК.rvt' },
  floors: 1,
  floorY: [0],            // чистый пол
  ceilH: 3.0,             // до потолка (низ плиты)
  slab: 0.25,             // плита покрытия 3.00…3.25
  roofTop: 3.25,
  parapetTop: 3.75,
  groundY: -0.45,
  extWall: 0.4,
  // наружный контур (внешняя грань), по часовой стрелке
  ext: [[0, 0], [14.5, 0], [14.5, 4.0], [15.55, 4.0], [15.55, 10.6], [14.5, 10.6], [14.5, 14.45], [9.0, 14.45], [9.0, 16.5], [0, 16.5]],
  bbox: { x0: 0, x1: 15.55, z0: 0, z1: 16.5 },
  totalArea: 205.0,       // м² по внешнему контуру (≈ 186 м² полезной по чертежу)

  // Помещения. rect — чистые размеры [x0, z0, x1, z1]; у холла несколько прямоугольников (rects).
  // load — теплопотери, Вт (Душанбе −9 °C / +21 °C); cool — теплопритоки летом, Вт (+40 °C / +24 °C).
  // ufh — контуры ТП: { loops, step (м) }; fc — фанкойл: { type: 'wall', model }
  // rad — радиаторы под окнами: { count, share — доля теплопотерь помещения на радиаторы (остальное — ТП) }; towel — водяной полотенцесушитель
  rooms: [
    { id: 'bed2',    name: 'Спальня 2',       area: 19.28, rect: [0.4, 0.4, 5.55, 4.15],   load: 1250, cool: 1950, rad: { count: 2, share: 0.4 }, ufh: { loops: 2, step: 0.15 }, fc: { type: 'wall', model: 'FP-2PGD' } },
    { id: 'bath1',   name: 'С/У 1',           area: 6.95,  rect: [5.75, 0.4, 8.6, 2.84],   load: 450,  cool: 0,    towel: true, ufh: { loops: 1, step: 0.10 }, wet: true },
    { id: 'master',  name: 'Мастер-спальня',  area: 20.18, rect: [8.8, 0.4, 14.1, 4.15],   load: 1350, cool: 2100, rad: { count: 1, share: 0.4 }, ufh: { loops: 2, step: 0.15 }, fc: { type: 'wall', model: 'FP-2PGD' } },
    { id: 'office',  name: 'Рабочая комната', area: 13.50, rect: [0.4, 4.4, 4.3, 7.9],    load: 850,  cool: 1400, rad: { count: 1, share: 0.4 }, ufh: { loops: 1, step: 0.15 }, fc: { type: 'wall', model: 'FP-2PGD' } },
    { id: 'bath2',   name: 'С/У 2',           area: 7.99,  rect: [0.4, 8.1, 4.3, 10.2],    load: 500,  cool: 0,    towel: true, ufh: { loops: 1, step: 0.10 }, wet: true },
    { id: 'bed1',    name: 'Спальня 1',       area: 19.28, rect: [0.4, 10.4, 5.55, 14.2],  load: 1250, cool: 1950, rad: { count: 1, share: 0.4 }, ufh: { loops: 2, step: 0.15 }, fc: { type: 'wall', model: 'FP-2PGD' } },
    { id: 'boiler',  name: 'Котельная',       area: 8.16,  rect: [0.4, 14.5, 5.55, 16.1],  load: 200,  cool: 0,    ufh: null, tech: true },
    { id: 'hall',    name: 'Холл',            area: 32.52, rect: [5.75, 2.96, 8.6, 11.85],
      rects: [[5.75, 2.96, 8.6, 11.85], [4.5, 4.4, 5.75, 10.2]],
      exclude: [[5.75, 10.42, 6.35, 11.85], [7.98, 10.42, 8.6, 11.85]],          // вентшахты
      load: 900, cool: 1950, ufh: { loops: 2, step: 0.15 }, fc: { type: 'wall', model: 'FP-2PGD', wallHint: 'z=2.9 (стена С/У 1, сторона холла)' } },
    { id: 'tambour', name: 'Тамбур',          area: 10.67, rect: [5.75, 11.98, 8.6, 16.1], load: 700,  cool: 0,    ufh: { loops: 1, step: 0.15 } },
    { id: 'living',  name: 'Гостиная',        area: 36.10, rect: [8.8, 4.4, 15.15, 10.2],  load: 2600, cool: 4400, rad: { count: 2, share: 0.4 }, ufh: { loops: 3, step: 0.15 }, fc: { type: 'wall', model: 'FP-3PJY', wallHint: 'z=4.275 (стена мастер-спальни, сторона гостиной)' } },
    { id: 'kitchen', name: 'Кухня',           area: 21.41, rect: [8.8, 10.2, 14.1, 14.05], load: 1300, cool: 2450, rad: { count: 1, share: 0.4 }, ufh: { loops: 2, step: 0.15 }, fc: { type: 'wall', model: 'FP-2PGD', wallHint: 'x=8.7 (стена тамбура, сторона кухни)' } },
  ],

  // Вентиляционные шахты в холле (сплошные короба на всю высоту)
  shafts: [[5.75, 10.42, 6.35, 11.85], [7.98, 10.42, 8.6, 11.85]],

  // Перегородки: ось a→b, толщина t
  walls: [
    { a: [5.65, 0.4],  b: [5.65, 4.15],  t: 0.2 },   // спальня 2 | С/У 1, холл
    { a: [0.4, 4.275], b: [5.75, 4.275], t: 0.25 },  // спальня 2 | рабочая, коридор
    { a: [4.4, 4.4],   b: [4.4, 10.2],   t: 0.2 },   // рабочая, С/У 2 | коридор
    { a: [0.4, 8.0],   b: [4.3, 8.0],    t: 0.2 },   // рабочая | С/У 2
    { a: [0.4, 10.3],  b: [5.75, 10.3],  t: 0.2 },   // С/У 2, коридор | спальня 1
    { a: [5.65, 10.4], b: [5.65, 16.1],  t: 0.2 },   // спальня 1, котельная | холл, тамбур
    { a: [0.4, 14.35], b: [5.55, 14.35], t: 0.3 },   // спальня 1 | котельная
    { a: [5.75, 2.9],  b: [8.6, 2.9],    t: 0.12 },  // С/У 1 | холл
    { a: [8.7, 0.4],   b: [8.7, 4.3],    t: 0.2 },   // С/У 1, холл | мастер-спальня
    { a: [8.8, 4.275], b: [14.1, 4.275], t: 0.25 },  // мастер-спальня | гостиная
    { a: [8.7, 10.42], b: [8.7, 14.05],  t: 0.2 },   // шахта, тамбур | кухня
    { a: [5.75, 11.915], b: [8.6, 11.915], t: 0.13 },// холл | тамбур
  ],

  // Проёмы. wall: 'ext' — наружная стена (line — координата ВНЕШНЕЙ грани), 'int' — перегородка (line — её ось).
  // axis 'x': стена вдоль X (на линии z = line); axis 'z': стена вдоль Z (на линии x = line).
  openings: [
    // --- наружные ---
    { wall: 'ext', axis: 'z', line: 0,     from: 1.4,  to: 3.0,  sill: 0.8, top: 2.4, type: 'window',  room: 'bed2' },
    { wall: 'ext', axis: 'x', line: 0,     from: 1.8,  to: 3.4,  sill: 0.8, top: 2.4, type: 'window',  room: 'bed2' },
    { wall: 'ext', axis: 'x', line: 0,     from: 6.7,  to: 7.7,  sill: 1.5, top: 2.3, type: 'window',  room: 'bath1' },
    { wall: 'ext', axis: 'x', line: 0,     from: 10.2, to: 12.6, sill: 0.8, top: 2.4, type: 'window',  room: 'master' },
    { wall: 'ext', axis: 'z', line: 14.5,  from: 1.3,  to: 2.9,  sill: 0.0, top: 2.4, type: 'extdoor', room: 'master' },   // выход на террасу
    { wall: 'ext', axis: 'z', line: 0,     from: 5.0,  to: 7.0,  sill: 0.8, top: 2.4, type: 'window',  room: 'office' },
    { wall: 'ext', axis: 'z', line: 0,     from: 8.7,  to: 9.5,  sill: 1.5, top: 2.3, type: 'window',  room: 'bath2' },
    { wall: 'ext', axis: 'z', line: 0,     from: 11.3, to: 13.3, sill: 0.8, top: 2.4, type: 'window',  room: 'bed1' },
    { wall: 'ext', axis: 'x', line: 16.5,  from: 2.4,  to: 4.4,  sill: 1.3, top: 2.3, type: 'window',  room: 'boiler' },
    { wall: 'ext', axis: 'x', line: 16.5,  from: 6.7,  to: 7.75, sill: 0.0, top: 2.4, type: 'extdoor', room: 'tambour' }, // главный вход
    { wall: 'ext', axis: 'z', line: 15.55, from: 4.9,  to: 6.4,  sill: 0.6, top: 2.6, type: 'window',  room: 'living' },
    { wall: 'ext', axis: 'z', line: 15.55, from: 6.55, to: 8.25, sill: 0.0, top: 2.6, type: 'extdoor', room: 'living' },  // двустворчатая на террасу
    { wall: 'ext', axis: 'z', line: 15.55, from: 8.4,  to: 9.8,  sill: 0.6, top: 2.6, type: 'window',  room: 'living' },
    { wall: 'ext', axis: 'x', line: 14.45, from: 10.2, to: 12.8, sill: 0.9, top: 2.4, type: 'window',  room: 'kitchen' },
    { wall: 'ext', axis: 'z', line: 14.5,  from: 11.1, to: 12.1, sill: 0.0, top: 2.4, type: 'extdoor', room: 'kitchen' },
    // --- внутренние ---
    { wall: 'int', axis: 'z', line: 5.65,  from: 3.2,  to: 4.05, sill: 0, top: 2.1, type: 'door' },     // холл → спальня 2
    { wall: 'int', axis: 'z', line: 8.7,   from: 0.8,  to: 1.55, sill: 0, top: 2.1, type: 'door' },     // мастер → С/У 1
    { wall: 'int', axis: 'z', line: 8.7,   from: 3.2,  to: 4.05, sill: 0, top: 2.1, type: 'door' },     // холл → мастер-спальня
    { wall: 'int', axis: 'z', line: 4.4,   from: 5.4,  to: 6.25, sill: 0, top: 2.1, type: 'door' },     // коридор → рабочая
    { wall: 'int', axis: 'z', line: 4.4,   from: 8.5,  to: 9.2,  sill: 0, top: 2.1, type: 'door' },     // коридор → С/У 2
    { wall: 'int', axis: 'x', line: 10.3,  from: 4.6,  to: 5.45, sill: 0, top: 2.1, type: 'door' },     // коридор → спальня 1
    { wall: 'int', axis: 'z', line: 5.65,  from: 14.9, to: 15.7, sill: 0, top: 2.1, type: 'door' },     // тамбур → котельная
    { wall: 'int', axis: 'x', line: 11.915, from: 6.45, to: 7.9, sill: 0, top: 2.3, type: 'opening' },  // холл ↔ тамбур
  ],

  site: {
    terrace: { x0: 14.5, x1: 17.8, z0: -0.5, z1: 14.45, y: -0.15 },       // терраса вдоль восточного фасада
    porch: { x0: 5.2, x1: 9.3, z0: 16.5, z1: 18.7, y: -0.15 },            // крыльцо у входа
    porchColumns: [[5.75, 18.35], [8.6, 18.35]],
    porchCanopy: { x0: 5.2, x1: 9.3, z0: 16.5, z1: 18.7, y: 3.0, t: 0.2 },
    // площадка наружного блока ТН — у западной стены котельной
    hpPad: { x0: -1.35, x1: -0.2, z0: 14.4, z1: 16.1 },
  },

  tech: {
    boilerRoom: [0.4, 14.5, 5.55, 16.1],
    // ввод трасс ТН (необязательно): стена ввода и отметка; без подсказки — середина «полосы» между буфером и бойлером
    hpPenetration: { x: 0, z: 15.27, y: 0.4 },
    // необязательные подсказки (v8): niches — [{ ids: ['К1','КР'], wall: 'x=4.4', from: 6.44 }]; без них ниши выбирает алгоритм (RULES.md §3)
    // все трассы — в полу (ярусы: A −0.094 магистрали/ГВС/лучи ФК, U −0.062 тёплый пол, R −0.03 лучи радиаторов, конденсат)
    floorTiers: { A: -0.094, U: -0.062, R: -0.03 },
    // сантехприборы (раковины не под окнами; стояки Ø110 — в углах у приборов)
    fixtures: [
      { room: 'bath1', x: 5.95, z: 1.2, kind: 'sink' }, { room: 'bath1', x: 6.4, z: 2.6, kind: 'shower' },
      { room: 'bath2', x: 1.1, z: 8.35, kind: 'sink' }, { room: 'bath2', x: 1.4, z: 9.95, kind: 'shower' },
      { room: 'kitchen', x: 9.2, z: 11.3, kind: 'sink' },
      { room: 'bath1', x: 6.45, z: 0.75, kind: 'toilet' }, { room: 'bath2', x: 0.75, z: 8.95, kind: 'toilet' },
      { room: 'boiler', x: 2.3, z: 15.85, kind: 'drain' },
    ],
    sewerRisers: [[5.87, 0.53], [0.53, 8.23], [8.88, 10.47], [8.47, 0.53]],
  },
};
