'use strict';
/* ============================================================
   Sistema de campañas Meta Ads · Mercadeo
   Todo se guarda en el navegador (IndexedDB). Los respaldos se
   exportan como .zip (datos + fotos) o como Excel (solo datos).
   ============================================================ */

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const ANIO_INICIO = 2027;

const TIPOS_PIEZA = [
  { v: 'IMAGEN', l: 'Imagen sola', max: 1 },
  { v: 'CARRUSEL', l: 'Carrusel', max: 20 },
  { v: 'VIDEO', l: 'Video (captura de portada)', max: 1 },
  { v: 'VIDEOS', l: 'Conjunto de videos (capturas)', max: 20 },
];

// Qué secciones del formulario aparecen según el departamento
const GRUPOS = {
  vehiculos: ['VEN', 'VEU'],
  servicio: ['SER', 'LAT'],
  repuestos: ['REP', 'ACC'],
  t100: ['T100'],
};

const DEFAULT_CATALOGOS = {
  concesionarios: [
    { nombre: 'Toyopuerto', abrev: 'TP', sufijo: '0095', color: '#5B8DEF' },
    { nombre: 'Toyoandina', abrev: 'TA', sufijo: '0375', color: '#3DB489' },
    { nombre: 'Panamericana', abrev: 'PA', sufijo: '0399', color: '#E2679A' },
    { nombre: 'Datoca', abrev: 'DA', sufijo: '0638', color: '#8E6FE3' },
  ],
  departamentos: [
    { codigo: 'VEN', nombre: 'Vehículos nuevos' },
    { codigo: 'VEU', nombre: 'Vehículos usados' },
    { codigo: 'REP', nombre: 'Repuestos' },
    { codigo: 'ACC', nombre: 'Accesorios' },
    { codigo: 'SER', nombre: 'Servicio' },
    { codigo: 'LAT', nombre: 'Latonería y pintura' },
    { codigo: 'T100', nombre: '' },
  ],
  formatos: ['Post estático', 'Reel', 'Carrusel', 'Secuencia de formatos'],
  tipo_cliente: ['Nuevo', 'Viejo', 'No se'],
  modelos: ['4Runner', 'Agya', 'Corolla', 'Corolla Cross', 'Fortuner', 'Fortuner SW4', 'Hilux', 'Land Cruiser 70', 'Prado TX', 'Prado WX', 'Yaris Cross', 'Yaris E', 'Yaris G', 'Yaris Sedan'],
};

const DEFAULT_INFO = {
  concesionarios: {},          // notas por concesionario
  departamentos: {},           // descripción por código
  indicadores: {},             // descripción por clave
  formatos: {},                // descripción por formato
  notas_archivos: '',
  notas_generales: '',
};

const INDICADORES = [
  { k: 'conversaciones_obtenidas', n: 'Conversaciones obtenidas', d: '' },
  { k: 'costo_por_conversacion', n: 'Costo por conversación', d: 'Se calcula solo: importe gastado ÷ conversaciones obtenidas.' },
  { k: 'importe_gastado_usd', n: 'Importe gastado (USD)', d: '' },
  { k: 'presupuesto_campana_usd', n: 'Presupuesto de la campaña (USD)', d: '' },
  { k: 'cpu_obtenidos', n: 'CPU obtenidos', d: '' },
  { k: 'cpu_obtenidos_ads', n: 'CPU obtenidos por Ads', d: '' },
  { k: 'tickets_recibidos', n: 'Tickets recibidos', d: '' },
  { k: 'tickets_concretados', n: 'Tickets concretados', d: '' },
  { k: 'cambios_realizados', n: 'Cambios realizados', d: '' },
  { k: 'unidades_vendidas', n: 'Unidades vendidas', d: '' },
  { k: 'vendido_por_ads', n: 'Vendido por Ads', d: '' },
  { k: 'tipo_cliente', n: 'Tipo de cliente', d: '' },
];

/* ---------------- IndexedDB ---------------- */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('mercadeo-campanas', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const s of ['campanas', 'eventos', 'imagenes', 'kv']) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
        }
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  req(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode);
      const q = fn(t.objectStore(store));
      t.oncomplete = () => res(q && q.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  },
  all(s) { return this.req(s, 'readonly', o => o.getAll()); },
  get(s, id) { return this.req(s, 'readonly', o => o.get(id)); },
  put(s, v) { return this.req(s, 'readwrite', o => o.put(v)); },
  del(s, id) { return this.req(s, 'readwrite', o => o.delete(id)); },
  clear(s) { return this.req(s, 'readwrite', o => o.clear()); },
  keys(s) { return this.req(s, 'readonly', o => o.getAllKeys()); },
};
const kvGet = async (k, def) => { const r = await DB.get('kv', k); return r ? r.value : def; };
const kvSet = (k, value) => DB.put('kv', { id: k, value });

/* ---------------- Estado ---------------- */
const S = {
  campanas: [],
  eventos: [],
  cat: structuredClone(DEFAULT_CATALOGOS),
  info: structuredClone(DEFAULT_INFO),
  meta: { ultimoRespaldo: null, cambios: 0 },
  view: 'dashboard',
  f: { anio: Math.max(ANIO_INICIO, new Date().getFullYear()), mes: 'Todos', conc: 'Todos', dep: 'Todos' },
  cal: { anio: null, mes: null },
  lista: { anio: 'Todos', conc: 'Todos', dep: 'Todos', q: '' },
  infoEdit: false,
};

/* ---------------- Utilidades ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
}));
const nowIso = () => new Date().toISOString();
const usd = n => (n == null || isNaN(n)) ? '—' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });
const int = n => (n == null || isNaN(n)) ? '—' : Math.round(n).toLocaleString('en-US');
const sum = (arr, fn) => arr.reduce((a, x) => a + (Number(fn(x)) || 0), 0);
const pad = n => String(n).padStart(2, '0');
const fmtDate = iso => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const toIso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseIso = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const todayIso = () => toIso(new Date());

function parseNum(v) {
  if (v == null) return null;
  let s = String(v).trim().replace(/\$|\s/g, '');
  if (s === '') return null;
  // Acepta 1.234,56 / 1,234.56 / 69,97 / 69.97
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    const parts = s.split(',');
    s = (parts.length === 2 && parts[1].length !== 3) ? s.replace(',', '.') : s.replace(/,/g, '');
  }
  const n = Number(s);
  return isNaN(n) ? NaN : n;
}

const anioDe = c => c.fecha_lanzamiento ? Number(c.fecha_lanzamiento.slice(0, 4)) : null;
const mesDe = c => c.fecha_lanzamiento ? Number(c.fecha_lanzamiento.slice(5, 7)) : null;
const costoConv = c => (c.conversaciones_obtenidas > 0 && c.importe_gastado_usd != null) ? c.importe_gastado_usd / c.conversaciones_obtenidas : null;
const unidades = c => sum(c.vehiculos || [], v => v.unidades_vendidas);
const unidadesAds = c => sum((c.vehiculos || []).filter(v => v.vendido_por_ads === 'Si'), v => v.unidades_vendidas);
const concInfo = nombre => S.cat.concesionarios.find(c => c.nombre === nombre) || { nombre, abrev: nombre?.slice(0, 2).toUpperCase(), sufijo: '', color: '#5A6672' };
const colorConc = nombre => concInfo(nombre).color || '#5A6672';
const tipoPieza = v => TIPOS_PIEZA.find(t => t.v === v) || TIPOS_PIEZA[0];
const enGrupo = (deps, g) => (deps || []).some(d => GRUPOS[g].includes(d));

function resumenVehiculos(c) {
  return (c.vehiculos || []).map(v => `${v.nombre_vehiculo}: ${v.unidades_vendidas} ${v.unidades_vendidas == 1 ? 'unidad' : 'unidades'} | Ads: ${v.vendido_por_ads} | Cliente: ${v.tipo_cliente}`).join(' ; ');
}

function toast(msg, type = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), type === 'error' ? 6000 : 3200);
}

/* ---------------- Nombres de archivo ---------------- */
function slug(s, max = 40) {
  const out = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '');
  return out || 'SIN-NOMBRE';
}
const safeFolder = s => String(s || 'Sin concesionario').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\\/:*?"<>|]+/g, '-').trim();
const abrevDe = nombre => slug(concInfo(nombre).abrev || nombre, 6);

function nombreFotoCampana(c, piezaIdx, imgIdx) {
  const p = c.piezas[piezaIdx];
  const ym = c.fecha_lanzamiento ? c.fecha_lanzamiento.slice(0, 7) : 'SIN-FECHA';
  const deps = (c.departamentos || []).map(d => slug(d, 6)).join('-') || 'SIN-DEP';
  const id = String(c.identificador_campana || '').replace(/\D/g, '') || 'SIN-ID';
  return `${abrevDe(c.concesionario)}_${ym}_${deps}_${slug(c.nombre_campana)}_${id}_${p.tipo}-${pad(piezaIdx + 1)}_${pad(imgIdx + 1)}.jpg`;
}
function nombreFotoEvento(e, imgIdx) {
  const ym = e.fecha_inicio ? e.fecha_inicio.slice(0, 7) : 'SIN-FECHA';
  return `EV_${abrevDe(e.concesionario)}_${ym}_${slug(e.nombre_evento)}_${pad(imgIdx + 1)}.jpg`;
}
function carpetaFotos(fechaIso, conc, sub = '') {
  const y = fechaIso ? fechaIso.slice(0, 4) : 'sin-fecha';
  const m = fechaIso ? Number(fechaIso.slice(5, 7)) : 0;
  const mes = m ? `${pad(m)}-${MESES[m - 1]}` : 'sin-mes';
  return `fotos/${y}/${mes}/${safeFolder(conc)}/${sub}`;
}

/* ---------------- Imágenes ---------------- */
const imgCache = new Map();    // id -> objectURL
const pendingImgs = new Map(); // id -> {blob} (aún no guardadas)

async function comprimir(file) {
  const bmp = await createImageBitmap(file);
  const max = 1280;
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.82));
  return blob;
}
async function getImgBlob(id) {
  if (pendingImgs.has(id)) return pendingImgs.get(id);
  const r = await DB.get('imagenes', id);
  return r ? r.blob : null;
}
async function getImgUrl(id) {
  if (imgCache.has(id)) return imgCache.get(id);
  const b = await getImgBlob(id);
  if (!b) return '';
  const u = URL.createObjectURL(b);
  imgCache.set(id, u);
  return u;
}
async function hydrateImgs(root = document) {
  for (const el of $$('img[data-img]', root)) {
    if (el.src) continue;
    const u = await getImgUrl(el.dataset.img);
    if (u) el.src = u;
  }
}
async function borrarImagenes(ids) {
  for (const id of ids) {
    await DB.del('imagenes', id);
    if (imgCache.has(id)) { URL.revokeObjectURL(imgCache.get(id)); imgCache.delete(id); }
  }
}
const idsImagenesCampana = c => (c.piezas || []).flatMap(p => p.imagenes);
const idsImagenesEvento = e => e.imagenes || [];

/* ---------------- Persistencia ---------------- */
async function marcarCambio() {
  S.meta.cambios = (S.meta.cambios || 0) + 1;
  await kvSet('meta', S.meta);
  renderBackupStatus();
}
async function cargarTodo() {
  S.campanas = await DB.all('campanas');
  S.eventos = await DB.all('eventos');
  S.cat = Object.assign(structuredClone(DEFAULT_CATALOGOS), await kvGet('catalogos', {}));
  S.info = Object.assign(structuredClone(DEFAULT_INFO), await kvGet('info', {}));
  S.meta = Object.assign({ ultimoRespaldo: null, cambios: 0 }, await kvGet('meta', {}));
}

function fechaHoraLarga(iso) {
  const d = new Date(iso);
  const f = d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const h = d.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' });
  return { fecha: f[0].toUpperCase() + f.slice(1), hora: h };
}
function estadoRespaldo() {
  const last = S.meta.ultimoRespaldo, cambios = S.meta.cambios || 0;
  const dias = last ? Math.floor((Date.now() - new Date(last)) / 864e5) : null;
  const rel = last ? (dias === 0 ? 'Hoy' : dias === 1 ? 'Ayer' : `Hace ${dias} días`) : '';
  let cls, estado;
  if (!cambios) { cls = 'ok'; estado = last ? 'Todo respaldado' : 'Sin datos por respaldar'; }
  else if (!last || dias >= 7) { cls = 'alert'; estado = `${cambios} ${cambios === 1 ? 'cambio' : 'cambios'} sin respaldar`; }
  else { cls = 'pending'; estado = `${cambios} ${cambios === 1 ? 'cambio' : 'cambios'} sin respaldar`; }
  return { last, cambios, rel, cls, estado };
}
function renderBackupStatus() {
  const el = $('#backupStatus');
  const st = estadoRespaldo();
  el.className = 'backup-status ' + st.cls;
  let when = '<b>Último respaldo</b>Nunca se ha hecho un respaldo';
  if (st.last) { const { fecha, hora } = fechaHoraLarga(st.last); when = `<b>Último respaldo</b>${fecha}<br>${hora} <span class="bs-rel">(${st.rel.toLowerCase()})</span>`; }
  el.innerHTML = `<div class="bs-state">${st.estado}</div><div class="bs-when">${when}</div>${st.cambios ? '<button class="btn sm" data-act="respaldar-ya">Respaldar ahora</button>' : ''}`;
  const nb = $('.nav button[data-view="respaldo"]');
  nb.querySelector('.badge')?.remove();
  if (st.cambios) nb.insertAdjacentHTML('beforeend', `<span class="badge ${st.cls === 'alert' ? 'alert' : ''}" title="Cambios sin respaldar">${st.cambios}</span>`);
}

/* ---------------- Tema claro / oscuro ---------------- */
function temaActual() {
  return document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}
function renderThemeToggle() {
  const t = temaActual();
  $$('[data-theme-set]').forEach(b => { b.classList.toggle('on', b.dataset.themeSet === t); b.setAttribute('aria-pressed', b.dataset.themeSet === t); });
  $('#themeLabel').textContent = t === 'dark' ? 'Modo oscuro' : 'Modo claro';
}
function cambiarTema(nuevo) {
  document.documentElement.dataset.theme = nuevo;
  try { localStorage.setItem('tema', nuevo); } catch { }
  renderThemeToggle();
}

/* ============================================================
   Navegación
   ============================================================ */
function go(view) {
  S.view = view;
  $$('.nav button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  render();
  $('#view').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function render() {
  const v = S.view;
  if (v === 'dashboard') renderDashboard();
  else if (v === 'campanas') renderCampanas();
  else if (v === 'eventos') renderEventos();
  else if (v === 'respaldo') renderRespaldo();
  else if (v === 'catalogos') renderCatalogos();
  else if (v === 'info') renderInfo();
  hydrateImgs($('#view'));
}

/* ============================================================
   Dashboard
   ============================================================ */
function aniosDisponibles() {
  const set = new Set([ANIO_INICIO, new Date().getFullYear(), Number(S.f.anio)]);
  S.campanas.forEach(c => anioDe(c) && set.add(anioDe(c)));
  S.eventos.forEach(e => e.fecha_inicio && set.add(Number(e.fecha_inicio.slice(0, 4))));
  return [...set].sort();
}
function filtrar(f, ignorarMes = false) {
  return S.campanas.filter(c =>
    anioDe(c) === Number(f.anio) &&
    (ignorarMes || f.mes === 'Todos' || mesDe(c) === Number(f.mes)) &&
    (f.conc === 'Todos' || c.concesionario === f.conc) &&
    (f.dep === 'Todos' || (c.departamentos || []).includes(f.dep)));
}
const opts = (list, sel, todos = true) =>
  (todos ? `<option ${sel === 'Todos' ? 'selected' : ''}>Todos</option>` : '') +
  list.map(o => { const v = typeof o === 'object' ? o.v : o; const l = typeof o === 'object' ? o.l : o; return `<option value="${esc(v)}" ${String(sel) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('');

function filtrosHtml(f, prefix) {
  return `<div class="filters">
    <label>Año<select data-f="${prefix}anio">${opts(aniosDisponibles(), f.anio, false)}</select></label>
    <label>Mes<select data-f="${prefix}mes">${opts(MESES.map((m, i) => ({ v: i + 1, l: m })), f.mes)}</select></label>
    <label>Concesionario<select data-f="${prefix}conc">${opts(S.cat.concesionarios.map(c => c.nombre), f.conc)}</select></label>
    <label>Departamento<select data-f="${prefix}dep">${opts(S.cat.departamentos.map(d => d.codigo), f.dep)}</select></label>
  </div>`;
}

function barChart(labels, series, fmt = int) {
  // series: [{values, color}]
  const W = 640, H = 210, L = 4, R = 4, T = 26, B = 24;
  const n = labels.length, gw = (W - L - R) / n;
  const max = Math.max(1, ...series.flatMap(s => s.values));
  const gap = 4;
  const bw = Math.min(30, (gw - 10 - gap * (series.length - 1)) / series.length);
  const ch = H - T - B;
  let out = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  labels.forEach((lab, i) => {
    const cx = L + gw * i + gw / 2;
    const totalW = bw * series.length + gap * (series.length - 1);
    series.forEach((s, j) => {
      const v = s.values[i] || 0;
      const h = v > 0 ? Math.max(bw, ch * v / max) : 0;
      const x = cx - totalW / 2 + j * (bw + gap);
      const r = Math.min(9, bw / 2);
      out += `<rect x="${x.toFixed(1)}" y="${T}" width="${bw.toFixed(1)}" height="${ch}" rx="${r}" style="fill:var(--track)"/>`;
      if (h) out += `<rect x="${x.toFixed(1)}" y="${(T + ch - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${r}" style="fill:${s.color}"><title>${esc(lab)}: ${esc(fmt(v))}</title></rect>`;
      if (v > 0 && series.length === 1) out += `<text class="bar-v" x="${cx}" y="${(T - 8).toFixed(1)}" text-anchor="middle">${esc(fmt(v))}</text>`;
    });
    out += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${esc(lab)}</text>`;
  });
  return out + '</svg>';
}

const ICO = {
  camp: '<svg viewBox="0 0 24 24"><path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1z"/><path d="M16 8.5a5 5 0 0 1 0 7"/></svg>',
  usd: '<svg viewBox="0 0 24 24"><path d="M12 3.5v17M16 7.5c-.6-1.3-2-2-4-2-2.4 0-4 1.2-4 3s1.6 2.6 4 3.2 4 1.4 4 3.3-1.7 3-4 3c-2.1 0-3.6-.8-4.2-2.2"/></svg>',
  wallet: '<svg viewBox="0 0 24 24"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17v3"/><rect x="4" y="8" width="16" height="11" rx="3"/><circle cx="16" cy="13.5" r="1"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M5 18.5V7a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 19 7v6a2.5 2.5 0 0 1-2.5 2.5H8.5z"/><path d="M9 9.5h6M9 12.5h4"/></svg>',
  tag: '<svg viewBox="0 0 24 24"><path d="M4 11.5V5a1 1 0 0 1 1-1h6.5L20 12.5 12.5 20z"/><circle cx="8.5" cy="8.5" r="1.3"/></svg>',
};
function meter(v, total) {
  if (!total) return '<div class="kpi-sub">Sin presupuesto cargado</div>';
  const p = v / total, on = Math.min(10, Math.round(p * 10));
  return `<div class="meter" style="margin-top:12px" title="${Math.round(p * 100)}% del presupuesto">${Array.from({ length: 10 }, (_, i) => `<i class="${i < on ? (p > 1 ? 'over' : 'on') : ''}"></i>`).join('')}</div>`;
}
function renderDashboard() {
  const f = S.f;
  const sel = filtrar(f);
  const anual = filtrar(f, true);
  const inv = sum(sel, c => c.importe_gastado_usd), conv = sum(sel, c => c.conversaciones_obtenidas);
  const pres = sum(sel, c => c.presupuesto_campana_usd);
  const meses = MESES.map((m, i) => {
    const cs = anual.filter(c => mesDe(c) === i + 1);
    const inv = sum(cs, c => c.importe_gastado_usd), conv = sum(cs, c => c.conversaciones_obtenidas);
    return { m, n: cs.length, inv, conv, cpc: conv ? inv / conv : null, u: sum(cs, unidades), ua: sum(cs, unidadesAds) };
  });
  const filas = [
    ['CPU obtenidos', sum(sel, c => c.cpu_obtenidos), 'LAT y SER'],
    ['CPU obtenidos por Ads', sum(sel, c => c.cpu_obtenidos_ads), 'LAT y SER'],
    ['Tickets recibidos', sum(sel, c => c.tickets_recibidos), 'REP y ACC'],
    ['Tickets concretados', sum(sel, c => c.tickets_concretados), 'REP y ACC'],
    ['Cambios realizados', sum(sel, c => c.cambios_realizados), 'T100'],
    ['Unidades vendidas', sum(sel, unidades), 'Total de unidades registradas'],
    ['Unidades vendidas por Ads', sum(sel, unidadesAds), 'Unidades con vendido por Ads = Si'],
  ];
  const eventos = S.eventos.filter(e => e.fecha_inicio && Number(e.fecha_inicio.slice(0, 4)) === Number(f.anio) && (f.conc === 'Todos' || e.concesionario === f.conc))
    .sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio));

  let porConc = '';
  if (f.conc === 'Todos') {
    const rows = S.cat.concesionarios.map(cc => {
      const cs = sel.filter(c => c.concesionario === cc.nombre);
      const i = sum(cs, c => c.importe_gastado_usd), v = sum(cs, c => c.conversaciones_obtenidas);
      return `<tr><td><span class="dot" style="background:${esc(cc.color)}"></span>${esc(cc.nombre)}</td><td class="num">${cs.length}</td><td class="num">${usd(i)}</td><td class="num">${int(v)}</td><td class="num">${v ? usd(i / v) : '—'}</td><td class="num">${int(sum(cs, unidades))}</td><td class="num">${int(sum(cs, unidadesAds))}</td></tr>`;
    }).join('');
    porConc = `<section class="panel"><h2>Por concesionario</h2><div class="table-wrap"><table>
      <thead><tr><th>Concesionario</th><th class="num">Campañas</th><th class="num">Inversión USD</th><th class="num">Conversaciones</th><th class="num">Costo/conv.</th><th class="num">Unidades</th><th class="num">Por Ads</th></tr></thead>
      <tbody>${rows}</tbody></table></div></section>`;
  }

  $('#view').innerHTML = `
  <div class="page-head">
    <div><h1>Dashboard de <b>campañas</b></h1>
    <p class="lead">Meta Ads · Usa los filtros para consultar otro año, mes, concesionario o departamento.</p></div>
    ${filtrosHtml(f, '')}
  </div>
  <div class="kpis">
    <div class="kpi"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.camp}</span>Campañas</span></div>
      <div><div class="kpi-v">${int(sel.length)}</div><div class="kpi-sub">${f.mes === 'Todos' ? 'en ' + f.anio : 'en ' + MESES[f.mes - 1].toLowerCase()}</div></div></div>
    <div class="kpi k2"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.usd}</span>Inversión</span>${pres ? `<span class="chip">${Math.round(inv / pres * 100)}% usado</span>` : ''}</div>
      <div><div class="kpi-v">${usd(inv)}</div>${meter(inv, pres)}</div></div>
    <div class="kpi k3"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.wallet}</span>Presupuesto</span></div>
      <div><div class="kpi-v">${usd(pres)}</div><div class="kpi-sub">${pres ? 'Disponible: ' + usd(Math.max(0, pres - inv)) : 'USD'}</div></div></div>
    <div class="kpi k4"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.chat}</span>Conversaciones</span></div>
      <div><div class="kpi-v">${int(conv)}</div><div class="kpi-sub">de las campañas</div></div></div>
    <div class="kpi dark"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.tag}</span>Costo por conversación</span></div>
      <div><div class="kpi-v">${conv ? usd(inv / conv) : '—'}</div><div class="kpi-sub">Inversión ÷ conversaciones</div></div></div>
  </div>

  <section class="panel" id="calendario" style="margin-bottom:16px"></section>

  <div class="grid-2" style="margin-bottom:16px">
    <section class="panel">
      <h2>Resumen mensual ${esc(f.anio)}</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Mes</th><th class="num">Campañas</th><th class="num">Inversión USD</th><th class="num">Conversaciones</th><th class="num">Costo/conv.</th></tr></thead>
        <tbody>${meses.map(r => `<tr class="${r.n ? '' : 'zero'}"><td>${r.m}</td><td class="num">${r.n}</td><td class="num">${usd(r.inv)}</td><td class="num">${int(r.conv)}</td><td class="num">${r.cpc != null ? usd(r.cpc) : '—'}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td><td class="num">${anual.length}</td><td class="num">${usd(sum(meses, r => r.inv))}</td><td class="num">${int(sum(meses, r => r.conv))}</td><td class="num">${sum(meses, r => r.conv) ? usd(sum(meses, r => r.inv) / sum(meses, r => r.conv)) : '—'}</td></tr></tfoot>
      </table></div>
      <div class="chart-title"><span class="legend-pill"><span class="dot" style="background:var(--c-inv);margin:0"></span>Inversión USD por mes</span></div>
      ${barChart(MESES.map(m => m.slice(0, 3)), [{ values: meses.map(r => r.inv), color: 'var(--c-inv)' }], v => '$' + Math.round(v))}
      <div class="chart-title"><span class="legend-pill"><span class="dot" style="background:var(--c-conv);margin:0"></span>Conversaciones por mes</span></div>
      ${barChart(MESES.map(m => m.slice(0, 3)), [{ values: meses.map(r => r.conv), color: 'var(--c-conv)' }])}
    </section>
    <div class="stack">
      <section class="panel">
        <h2>Indicadores adicionales</h2>
        <table><thead><tr><th>Indicador</th><th class="num">Valor</th><th>Descripción</th></tr></thead>
        <tbody>${filas.map(r => `<tr><td>${r[0]}</td><td class="num"><b>${int(r[1])}</b></td><td class="muted small">${r[2]}</td></tr>`).join('')}</tbody></table>
      </section>
      <section class="panel">
        <h2>Unidades vendidas por mes</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Mes</th><th class="num">Unidades</th><th class="num">Por Ads</th></tr></thead>
          <tbody>${meses.map(r => `<tr class="${r.u ? '' : 'zero'}"><td>${r.m}</td><td class="num">${r.u}</td><td class="num">${r.ua}</td></tr>`).join('')}</tbody>
        </table></div>
        <div class="chart-title"><span class="legend-pill"><span class="dot" style="background:var(--c-uni);margin:0"></span>Unidades</span><span class="legend-pill"><span class="dot" style="background:var(--c-ads);margin:0"></span>Por Ads</span></div>
        ${barChart(MESES.map(m => m[0]), [{ values: meses.map(r => r.u), color: 'var(--c-uni)' }, { values: meses.map(r => r.ua), color: 'var(--c-ads)' }])}
      </section>
    </div>
  </div>
  ${porConc}
  <section class="panel" style="margin-top:16px">
    <h2>Eventos del año</h2>
    ${eventos.length ? `<div class="table-wrap"><table><thead><tr><th>Evento</th><th>Concesionario</th><th>Inicio</th><th>Fin</th><th class="num">Duración</th></tr></thead>
    <tbody>${eventos.map(e => `<tr><td><a href="#" data-open-ev="${e.id}">${esc(e.nombre_evento)}</a></td><td>${esc(e.concesionario)}</td><td>${fmtDate(e.fecha_inicio)}</td><td>${fmtDate(e.fecha_fin)}</td><td class="num">${duracion(e.fecha_inicio, e.fecha_fin)} d</td></tr>`).join('')}</tbody></table></div>`
      : `<p class="muted">No hay eventos registrados para este año${f.conc !== 'Todos' ? ' y concesionario' : ''}.</p>`}
  </section>`;
  renderCalendario();
}
const duracion = (a, b) => (!a ? 0 : Math.round((parseIso(b || a) - parseIso(a)) / 864e5) + 1);

/* ---------------- Calendario ---------------- */
function syncCal() {
  const f = S.f;
  S.cal.anio = Number(f.anio);
  if (f.mes !== 'Todos') S.cal.mes = Number(f.mes);
  else if (!S.cal.mes) S.cal.mes = (new Date().getFullYear() === S.cal.anio) ? new Date().getMonth() + 1 : 1;
}
function campanasCalendario() {
  return S.campanas.filter(c => c.fecha_lanzamiento &&
    (S.f.conc === 'Todos' || c.concesionario === S.f.conc) &&
    (S.f.dep === 'Todos' || (c.departamentos || []).includes(S.f.dep)));
}
function eventosCalendario() {
  return S.eventos.filter(e => e.fecha_inicio && (S.f.conc === 'Todos' || e.concesionario === S.f.conc));
}
function etiqueta(conc, nombre) {
  const ab = concInfo(conc).abrev || '';
  return ab && !slug(nombre, 8).startsWith(slug(ab, 6)) ? `${ab} · ${nombre}` : nombre;
}
function renderCalendario() {
  if (!S.cal.anio) syncCal();
  const { anio, mes } = S.cal;
  const first = new Date(anio, mes - 1, 1);
  const last = new Date(anio, mes, 0);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const items = [
    ...campanasCalendario().map(c => ({ kind: 'c', id: c.id, s: c.fecha_lanzamiento, e: c.fecha_cierre && c.fecha_cierre >= c.fecha_lanzamiento ? c.fecha_cierre : c.fecha_lanzamiento, label: etiqueta(c.concesionario, c.nombre_campana), color: colorConc(c.concesionario), title: `${c.concesionario}: ${c.nombre_campana} (${fmtDate(c.fecha_lanzamiento)} – ${fmtDate(c.fecha_cierre)})` })),
    ...eventosCalendario().map(e => ({ kind: 'e', id: e.id, s: e.fecha_inicio, e: e.fecha_fin && e.fecha_fin >= e.fecha_inicio ? e.fecha_fin : e.fecha_inicio, label: etiqueta(e.concesionario, e.nombre_evento), title: `Evento de ${e.concesionario}: ${e.nombre_evento}` })),
  ];
  const today = todayIso();
  let weeks = '';
  const d = new Date(start);
  while (d <= last || d.getDay() !== 1) {
    const ws = toIso(d);
    const wEndD = new Date(d); wEndD.setDate(d.getDate() + 6);
    const we = toIso(wEndD);
    let days = '';
    for (let i = 0; i < 7; i++) {
      const dd = new Date(d); dd.setDate(d.getDate() + i);
      const iso = toIso(dd);
      const out = dd.getMonth() !== mes - 1;
      days += `<button class="cal-day ${out ? 'out' : ''} ${iso === today ? 'today' : ''}" data-day="${iso}" aria-label="Ver ${fmtDate(iso)}"><span class="cal-num">${dd.getDate()}</span></button>`;
    }
    const wk = items.filter(it => it.s <= we && it.e >= ws)
      .map(it => ({ ...it, a: it.s < ws ? ws : it.s, b: it.e > we ? we : it.e }))
      .sort((x, y) => x.a.localeCompare(y.a) || y.b.localeCompare(x.b) || (x.kind === 'e' ? -1 : 1));
    const lanes = [];
    let bars = '';
    for (const it of wk) {
      const c0 = Math.round((parseIso(it.a) - parseIso(ws)) / 864e5);
      const c1 = Math.round((parseIso(it.b) - parseIso(ws)) / 864e5);
      let lane = lanes.findIndex(endCol => endCol < c0);
      if (lane === -1) { lane = lanes.length; lanes.push(c1); } else lanes[lane] = c1;
      const cls = ['cal-bar', it.kind === 'e' ? 'evento' : '', it.s < ws ? 'cont-l' : '', it.e > we ? 'cont-r' : ''].join(' ');
      bars += `<button class="${cls}" style="grid-column:${c0 + 1}/${c1 + 2};grid-row:${lane + 1};${it.color ? '--bc:' + it.color : ''}" data-${it.kind === 'c' ? 'open-camp' : 'open-ev'}="${it.id}" title="${esc(it.title)}">${esc(it.label)}</button>`;
    }
    const h = 40 + lanes.length * 25 + 8;
    weeks += `<div class="cal-week" style="min-height:max(92px, ${h}px)">${days}<div class="cal-bars">${bars}</div></div>`;
    d.setDate(d.getDate() + 7);
  }
  const legend = S.cat.concesionarios.filter(c => S.f.conc === 'Todos' || c.nombre === S.f.conc)
    .map(c => `<span class="legend-pill"><span class="dot" style="background:${esc(c.color)};margin:0"></span>${esc(c.nombre)}</span>`).join('') +
    `<span class="legend-pill"><span class="dot" style="border:1.5px dashed var(--ink);margin:0"></span>Evento</span>`;
  $('#calendario').innerHTML = `
    <div class="cal-head">
      <div class="cal-nav">
        <button class="btn icon" data-cal="-1" aria-label="Mes anterior">‹</button>
        <button class="btn icon" data-cal="1" aria-label="Mes siguiente">›</button>
        <div class="cal-title"><b>${MESES[mes - 1]}</b> ${anio}</div>
        <button class="btn sm" data-cal="hoy">Hoy</button>
      </div>
      <div class="cal-legend">${legend}</div>
    </div>
    <div class="cal-dow">${DIAS.map(x => `<div>${x}</div>`).join('')}</div>
    <div class="cal-grid">${weeks}</div>
    <p class="small muted" style="margin:14px 0 0">Haz clic en un día para ver todas las campañas y eventos activos, o en una barra para ver esa campaña.</p>`;
}

/* ---------------- Detalle (drawer) ---------------- */
function openDrawer(html) {
  const dr = $('#drawer');
  dr.innerHTML = html;
  dr.hidden = false; $('#drawerBackdrop').hidden = false;
  document.body.style.overflow = 'hidden';
  hydrateImgs(dr);
  dr.focus();
}
function closeDrawer() {
  $('#drawer').hidden = true; $('#drawerBackdrop').hidden = true;
  document.body.style.overflow = '';
}

function piezasHtml(piezas, nombreFn) {
  if (!piezas || !piezas.length) return '';
  return `<div class="pieces">${piezas.map((p, pi) => `
    <div class="piece-view"><h4>${esc(tipoPieza(p.tipo).l)} ${piezas.length > 1 ? pi + 1 : ''}${p.imagenes.length > 1 ? ` · ${p.imagenes.length} imágenes` : ''}</h4>
    <div class="thumbs">${p.imagenes.map((id, ii) => `<button class="thumb" data-lb="${id}" data-name="${esc(nombreFn(pi, ii))}" aria-label="Ampliar imagen"><img data-img="${id}" alt=""></button>`).join('')}</div></div>`).join('')}</div>`;
}

function campCard(c) {
  const deps = c.departamentos || [];
  const kv = [
    ['Inversión', usd(c.importe_gastado_usd)], ['Presupuesto', usd(c.presupuesto_campana_usd)],
    ['Conversaciones', int(c.conversaciones_obtenidas)], ['Costo/conversación', costoConv(c) != null ? usd(costoConv(c)) : '—'],
  ];
  if (enGrupo(deps, 'servicio')) kv.push(['CPU obtenidos', int(c.cpu_obtenidos)], ['CPU por Ads', int(c.cpu_obtenidos_ads)]);
  if (enGrupo(deps, 'repuestos')) kv.push(['Tickets recibidos', int(c.tickets_recibidos)], ['Tickets concretados', int(c.tickets_concretados)]);
  if (enGrupo(deps, 't100')) kv.push(['Cambios realizados', int(c.cambios_realizados)]);
  if ((c.vehiculos || []).length) kv.push(['Unidades vendidas', int(unidades(c))], ['Unidades por Ads', int(unidadesAds(c))]);
  const notas = [
    ['Categoría de servicios', c.categoria_servicios], ['Categoría de repuestos', c.categoria_repuestos],
    ['Formato del anuncio', c.formato_anuncio], ['Incentivos', c.incentivos], ['Observaciones', c.observaciones],
  ].filter(n => n[1]);
  return `<article class="camp-card" style="--c:${esc(colorConc(c.concesionario))}">
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:start">
      <div><h3>${esc(c.nombre_campana)}</h3>
      <div class="small muted">${esc(c.concesionario)} · ID ${esc(c.identificador_campana || 'sin ID')} · ${fmtDate(c.fecha_lanzamiento)} – ${fmtDate(c.fecha_cierre)}</div></div>
      <button class="btn sm" data-edit-camp="${c.id}">Editar</button>
    </div>
    <div style="margin-top:8px">${deps.map(d => `<span class="tag">${esc(d)}</span>`).join('')} ${(c.formatos || []).map(x => `<span class="tag outline">${esc(x)}</span>`).join('')}</div>
    <div class="kv">${kv.map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('')}</div>
    ${(c.vehiculos || []).length ? `<div class="table-wrap"><table><thead><tr><th>Vehículo</th><th class="num">Unidades</th><th>Por Ads</th><th>Cliente</th></tr></thead><tbody>
      ${c.vehiculos.map(v => `<tr><td>${esc(v.nombre_vehiculo)}</td><td class="num">${int(v.unidades_vendidas)}</td><td>${esc(v.vendido_por_ads)}</td><td>${esc(v.tipo_cliente)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${notas.map(([k, v]) => `<p class="note"><span>${k}:</span> ${esc(v)}</p>`).join('')}
    ${piezasHtml(c.piezas, (pi, ii) => nombreFotoCampana(c, pi, ii))}
  </article>`;
}
function evCard(e) {
  return `<article class="camp-card ev">
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:start">
      <div><h3>${esc(e.nombre_evento)}</h3><div class="small muted">Evento · ${esc(e.concesionario)} · ${fmtDate(e.fecha_inicio)} – ${fmtDate(e.fecha_fin)} · ${duracion(e.fecha_inicio, e.fecha_fin)} d</div></div>
      <button class="btn sm" data-edit-ev="${e.id}">Editar</button>
    </div>
    ${(e.imagenes || []).length ? `<div class="thumbs" style="margin-top:10px">${e.imagenes.map((id, ii) => `<button class="thumb" data-lb="${id}" data-name="${esc(nombreFotoEvento(e, ii))}" aria-label="Ampliar imagen"><img data-img="${id}" alt=""></button>`).join('')}</div>` : ''}
  </article>`;
}
function abrirDia(iso) {
  const cs = campanasCalendario().filter(c => c.fecha_lanzamiento <= iso && (c.fecha_cierre && c.fecha_cierre >= c.fecha_lanzamiento ? c.fecha_cierre : c.fecha_lanzamiento) >= iso)
    .sort((a, b) => a.concesionario.localeCompare(b.concesionario));
  const es = eventosCalendario().filter(e => e.fecha_inicio <= iso && (e.fecha_fin || e.fecha_inicio) >= iso);
  const d = parseIso(iso);
  const titulo = d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const inv = sum(cs, c => c.importe_gastado_usd);
  openDrawer(`<div class="drawer-head"><div><h1 style="font-size:24px">${titulo[0].toUpperCase() + titulo.slice(1)}</h1>
    <p class="lead">${cs.length} ${cs.length === 1 ? 'campaña activa' : 'campañas activas'}${es.length ? ` y ${es.length} ${es.length === 1 ? 'evento' : 'eventos'}` : ''}${cs.length ? `. Inversión total de esas campañas: ${usd(inv)}` : ''}</p></div>
    <button class="btn ghost" data-close>Cerrar</button></div>
    ${es.map(evCard).join('')}
    ${cs.map(campCard).join('') || (es.length ? '' : '<p class="muted">No hay campañas ni eventos activos este día.</p>')}
    <div class="btn-row" style="margin-top:6px"><button class="btn" data-new-camp="${iso}">Nueva campaña desde este día</button><button class="btn" data-new-ev="${iso}">Nuevo evento</button></div>`);
}
function verCampana(id) {
  const c = S.campanas.find(x => x.id === id); if (!c) return;
  openDrawer(`<div class="drawer-head"><h1 style="font-size:24px">Detalle de campaña</h1><button class="btn ghost" data-close>Cerrar</button></div>${campCard(c)}`);
}
function verEvento(id) {
  const e = S.eventos.find(x => x.id === id); if (!e) return;
  openDrawer(`<div class="drawer-head"><h1 style="font-size:24px">Detalle de evento</h1><button class="btn ghost" data-close>Cerrar</button></div>${evCard(e)}`);
}

async function lightbox(id, name) {
  const u = await getImgUrl(id);
  const lb = $('#lightbox');
  lb.innerHTML = `<div class="lb"><img src="${u}" alt="">
    <div class="lb-bar"><code>${esc(name)}</code><a class="btn sm" href="${u}" download="${esc(name)}">Descargar</a><button class="btn sm" data-lb-close>Cerrar</button></div></div>`;
  lb.showModal();
}

/* ============================================================
   Lista de campañas
   ============================================================ */
function renderCampanas() {
  const L = S.lista;
  const q = L.q.trim().toLowerCase();
  const rows = S.campanas.filter(c =>
    (L.anio === 'Todos' || anioDe(c) === Number(L.anio)) &&
    (L.conc === 'Todos' || c.concesionario === L.conc) &&
    (L.dep === 'Todos' || (c.departamentos || []).includes(L.dep)) &&
    (!q || `${c.nombre_campana} ${c.identificador_campana} ${c.observaciones || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => (b.fecha_lanzamiento || '').localeCompare(a.fecha_lanzamiento || ''));
  $('#view').innerHTML = `
  <div class="page-head">
    <div><h1>Campañas</h1><p class="lead">${S.campanas.length} ${S.campanas.length === 1 ? 'campaña registrada' : 'campañas registradas'}. El año y el mes de cada campaña se toman de su fecha de lanzamiento.</p></div>
    <button class="btn primary" data-new-camp>Nueva campaña</button>
  </div>
  <div class="filters" style="margin-bottom:14px">
    <label>Año<select data-f="l.anio">${opts(aniosDisponibles(), L.anio)}</select></label>
    <label>Concesionario<select data-f="l.conc">${opts(S.cat.concesionarios.map(c => c.nombre), L.conc)}</select></label>
    <label>Departamento<select data-f="l.dep">${opts(S.cat.departamentos.map(d => d.codigo), L.dep)}</select></label>
    <label>Buscar<input type="search" data-f="l.q" value="${esc(L.q)}" placeholder="Nombre, ID u observación"></label>
  </div>
  <section class="panel">
  ${rows.length ? `<div class="table-wrap"><table>
    <thead><tr><th>Lanzamiento</th><th>Cierre</th><th>Concesionario</th><th>Campaña</th><th>Dptos.</th><th class="num">Inversión</th><th class="num">Conv.</th><th class="num">Costo/conv.</th><th class="num">Unid.</th><th class="num">Piezas</th><th></th></tr></thead>
    <tbody>${rows.map(c => `<tr>
      <td>${fmtDate(c.fecha_lanzamiento)}</td><td>${fmtDate(c.fecha_cierre)}</td>
      <td><span class="dot" style="background:${esc(colorConc(c.concesionario))}"></span>${esc(c.concesionario)}</td>
      <td><a href="#" data-open-camp="${c.id}">${esc(c.nombre_campana)}</a><div class="small muted">${esc(c.identificador_campana || 'sin ID')}</div></td>
      <td>${(c.departamentos || []).map(d => `<span class="tag">${esc(d)}</span>`).join('')}</td>
      <td class="num">${usd(c.importe_gastado_usd)}</td><td class="num">${int(c.conversaciones_obtenidas)}</td>
      <td class="num">${costoConv(c) != null ? usd(costoConv(c)) : '—'}</td><td class="num">${(c.vehiculos || []).length ? int(unidades(c)) : ''}</td>
      <td class="num">${(c.piezas || []).length || ''}</td>
      <td><div class="row-actions"><button class="btn sm" data-edit-camp="${c.id}">Editar</button><button class="btn sm danger" data-del-camp="${c.id}">Eliminar</button></div></td>
    </tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">${S.campanas.length ? 'Ninguna campaña coincide con los filtros.' : 'Aún no hay campañas. Registra la primera para empezar.'}<br>${S.campanas.length ? '' : '<button class="btn primary" data-new-camp>Nueva campaña</button>'}</div>`}
  </section>`;
}

/* ============================================================
   Formulario de campaña
   ============================================================ */
let F = null;          // borrador de la campaña en edición
let FE = null;         // borrador del evento en edición
let origImgs = [];     // imágenes al abrir el formulario
let activeDrop = null; // zona donde se pegan las imágenes

function nuevaCampana(fecha) {
  return {
    id: uid(), _nueva: true, fecha_registro: null, concesionario: S.f.conc !== 'Todos' ? S.f.conc : '',
    fecha_lanzamiento: fecha || '', fecha_cierre: '', identificador_campana: '', nombre_campana: '',
    departamentos: [], formatos: [], conversaciones_obtenidas: null, importe_gastado_usd: null, presupuesto_campana_usd: null,
    cpu_obtenidos: null, cpu_obtenidos_ads: null, tickets_recibidos: null, tickets_concretados: null, cambios_realizados: null,
    categoria_repuestos: '', formato_anuncio: '', categoria_servicios: '', incentivos: '', observaciones: '',
    vehiculos: [], piezas: [],
  };
}

const fld = (k, label, type = 'text', extra = '') => {
  const v = F[k];
  const val = v == null ? '' : (type === 'money' ? String(v) : v);
  const t = type === 'date' ? 'date' : 'text';
  const im = type === 'money' ? 'inputmode="decimal"' : type === 'int' ? 'inputmode="numeric"' : '';
  return `<label class="f ${extra}" data-field="${k}"><span>${label}</span><input type="${t}" ${im} data-k="${k}" data-type="${type}" value="${esc(val)}"></label>`;
};
const checks = (k, list) => `<div class="checks">${list.map(v => `<label class="check"><input type="checkbox" data-chk="${k}" value="${esc(v)}" ${(F[k] || []).includes(v) ? 'checked' : ''}>${esc(v)}</label>`).join('')}</div>`;

function abrirFormCampana(id, fecha) {
  closeDrawer();
  const base = id ? S.campanas.find(c => c.id === id) : nuevaCampana(fecha);
  F = structuredClone(base);
  F.vehiculos = F.vehiculos || []; F.piezas = F.piezas || [];
  origImgs = idsImagenesCampana(F);
  activeDrop = null;
  const m = $('#modal');
  m.innerHTML = `
  <div class="modal-head"><h2 style="margin:0">${id ? 'Editar campaña' : 'Nueva campaña'}</h2><button class="btn ghost" data-cancel>Cancelar</button></div>
  <div class="modal-body">
    <div id="formErrors"></div>
    <fieldset><legend>Datos de la campaña</legend><div class="fgrid">
      <label class="f" data-field="concesionario"><span>Concesionario</span><select data-k="concesionario" data-type="text"><option value="">Elegir…</option>${S.cat.concesionarios.map(c => `<option ${F.concesionario === c.nombre ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
      ${fld('identificador_campana', 'Identificador de campaña (Meta)', 'text')}
      ${fld('fecha_lanzamiento', 'Fecha de lanzamiento', 'date')}
      ${fld('fecha_cierre', 'Fecha de cierre', 'date')}
      ${fld('nombre_campana', 'Nombre de la campaña', 'text', 'wide')}
      <div class="f wide" data-field="departamentos"><span>Departamentos</span>${checks('departamentos', S.cat.departamentos.map(d => d.codigo))}</div>
      <div class="f wide" data-field="formatos"><span>Formatos</span>${checks('formatos', S.cat.formatos)}</div>
    </div></fieldset>
    <fieldset><legend>Inversión y conversaciones</legend><div class="fgrid">
      ${fld('presupuesto_campana_usd', 'Presupuesto USD', 'money')}
      ${fld('importe_gastado_usd', 'Importe gastado USD', 'money')}
      ${fld('conversaciones_obtenidas', 'Conversaciones obtenidas', 'int')}
      <div class="f"><span>Costo por conversación</span><div class="computed" id="costoCalc">—</div></div>
    </div></fieldset>
    <fieldset data-grupo="servicio"><legend>Servicio y latonería (SER, LAT)</legend><div class="fgrid">
      ${fld('cpu_obtenidos', 'CPU obtenidos', 'int')}${fld('cpu_obtenidos_ads', 'CPU obtenidos por Ads', 'int')}${fld('categoria_servicios', 'Categoría de servicios', 'text')}
    </div></fieldset>
    <fieldset data-grupo="repuestos"><legend>Repuestos y accesorios (REP, ACC)</legend><div class="fgrid">
      ${fld('tickets_recibidos', 'Tickets recibidos', 'int')}${fld('tickets_concretados', 'Tickets concretados', 'int')}
      ${fld('categoria_repuestos', 'Categoría de repuestos', 'text')}
      <label class="f" data-field="formato_anuncio"><span>Formato del anuncio</span><input type="text" data-k="formato_anuncio" data-type="text" list="dlFormatos" value="${esc(F.formato_anuncio)}"></label>
    </div></fieldset>
    <fieldset data-grupo="t100"><legend>T100</legend><div class="fgrid">${fld('cambios_realizados', 'Cambios realizados', 'int')}</div></fieldset>
    <fieldset data-grupo="vehiculos"><legend>Vehículos vendidos (VEN, VEU)</legend><div id="vehBox"></div></fieldset>
    <fieldset><legend>Otros</legend><div class="fgrid">
      <label class="f wide"><span>Incentivos</span><input type="text" data-k="incentivos" data-type="text" value="${esc(F.incentivos)}"></label>
      <label class="f wide"><span>Observaciones</span><textarea data-k="observaciones" data-type="text">${esc(F.observaciones)}</textarea></label>
    </div></fieldset>
    <fieldset><legend>Piezas publicitarias</legend>
      <p class="hint" style="margin:0 0 10px">Agrega una pieza, haz clic en su recuadro y pega la imagen con Ctrl+V (o arrástrala, o usa “Elegir archivo”). Para videos, pega una captura de la portada.</p>
      <div id="piezasBox"></div>
      <div class="btn-row">${TIPOS_PIEZA.map(t => `<button class="btn sm" data-add-pieza="${t.v}">+ ${t.l}</button>`).join('')}</div>
    </fieldset>
    <datalist id="dlModelos">${S.cat.modelos.map(m => `<option value="${esc(m)}">`).join('')}</datalist>
    <datalist id="dlFormatos">${['Post', 'Reel', 'Carrusel', ...S.cat.formatos].filter((v, i, a) => a.indexOf(v) === i).map(m => `<option value="${esc(m)}">`).join('')}</datalist>
  </div>
  <div class="modal-foot"><span class="hint">${F.fecha_registro ? 'Registrada el ' + new Date(F.fecha_registro).toLocaleString('es') : 'Los campos que no apliquen pueden quedar vacíos.'}</span>
    <div class="btn-row"><button class="btn" data-cancel>Cancelar</button><button class="btn primary" data-save-camp>Guardar campaña</button></div></div>`;
  m.dataset.kind = 'camp';
  renderVehiculos(); renderPiezas(); actualizarGrupos(); actualizarCosto();
  m.showModal();
  m.scrollTop = 0;
}

function leerCampos(root, obj) {
  $$('[data-k]', root).forEach(el => {
    const k = el.dataset.k, t = el.dataset.type;
    if (t === 'money' || t === 'int') obj[k] = parseNum(el.value);
    else obj[k] = el.value.trim();
  });
  $$('[data-chk]', root).forEach(el => { obj[el.dataset.chk] = []; });
  $$('[data-chk]:checked', root).forEach(el => obj[el.dataset.chk].push(el.value));
}

function actualizarGrupos() {
  const deps = $$('[data-chk="departamentos"]:checked', $('#modal')).map(x => x.value);
  $$('fieldset[data-grupo]', $('#modal')).forEach(fs => { fs.hidden = !enGrupo(deps, fs.dataset.grupo); });
}
function actualizarCosto() {
  const inv = parseNum($('[data-k="importe_gastado_usd"]', $('#modal')).value);
  const cv = parseNum($('[data-k="conversaciones_obtenidas"]', $('#modal')).value);
  $('#costoCalc').textContent = (cv > 0 && inv != null && !isNaN(inv)) ? usd(inv / cv) : '—';
}

function renderVehiculos() {
  const box = $('#vehBox');
  box.innerHTML = `${F.vehiculos.length ? `<div class="table-wrap"><table class="veh-table"><thead><tr><th>Vehículo</th><th>Unidades</th><th>Vendido por Ads</th><th>Tipo de cliente</th><th></th></tr></thead><tbody>
    ${F.vehiculos.map((v, i) => `<tr>
      <td><input class="inp" list="dlModelos" data-veh="${i}" data-vk="nombre_vehiculo" value="${esc(v.nombre_vehiculo)}" placeholder="Modelo"></td>
      <td style="width:100px"><input class="inp" inputmode="numeric" data-veh="${i}" data-vk="unidades_vendidas" value="${esc(v.unidades_vendidas ?? '')}"></td>
      <td style="width:130px"><select class="inp" data-veh="${i}" data-vk="vendido_por_ads">${['No', 'Si'].map(o => `<option ${v.vendido_por_ads === o ? 'selected' : ''}>${o}</option>`).join('')}</select></td>
      <td style="width:140px"><select class="inp" data-veh="${i}" data-vk="tipo_cliente">${S.cat.tipo_cliente.map(o => `<option ${v.tipo_cliente === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></td>
      <td style="width:40px"><button class="btn sm ghost" data-rm-veh="${i}" aria-label="Quitar vehículo">✕</button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="hint" style="margin:0 0 8px">Sin vehículos registrados.</p>'}
    <button class="btn sm" data-add-veh>+ Agregar vehículo</button>`;
}

function renderPiezas() {
  const box = $('#piezasBox');
  box.innerHTML = F.piezas.map((p, pi) => {
    const t = tipoPieza(p.tipo);
    return `<div class="piece-edit">
      <div class="piece-edit-head">
        <div class="btn-row" style="align-items:center"><b>Pieza ${pi + 1}</b>
          <select class="inp" style="width:auto" data-pieza-tipo="${pi}">${TIPOS_PIEZA.map(o => `<option value="${o.v}" ${p.tipo === o.v ? 'selected' : ''}>${o.l}</option>`).join('')}</select></div>
        <div class="btn-row">${pi > 0 ? `<button class="btn sm ghost" data-mv-pieza="${pi}" data-dir="-1" aria-label="Subir pieza">↑</button>` : ''}<button class="btn sm danger" data-rm-pieza="${pi}">Quitar pieza</button></div>
      </div>
      <div class="drop ${activeDrop === pi ? 'active' : ''}" tabindex="0" data-drop="${pi}">
        ${p.imagenes.map((id, ii) => `<div class="thumb"><img data-img="${id}" alt="">${p.imagenes.length > 1 ? `<span class="ord">${ii + 1}</span>` : ''}<button class="rm" data-rm-img="${pi}:${ii}" aria-label="Quitar imagen">×</button></div>`).join('')}
        <span class="drop-msg">${p.imagenes.length >= t.max ? 'Pegar otra imagen reemplaza la actual' : p.imagenes.length ? 'Pega o suelta otra imagen' : 'Haz clic aquí y pega (Ctrl+V), o suelta una imagen'} · <button class="btn sm ghost" data-pick>Elegir archivo</button></span>
      </div>
      ${p.imagenes.length ? `<div class="fname">Se guardará como: ${esc(nombreFotoCampana(previewF(), pi, 0))}${p.imagenes.length > 1 ? ` … _${pad(p.imagenes.length)}.jpg` : ''}</div>` : ''}
    </div>`;
  }).join('');
  hydrateImgs(box);
}
function previewF() {
  const tmp = structuredClone(F);
  leerCampos($('#modal'), tmp);
  tmp.piezas = F.piezas;
  return tmp;
}

async function agregarImagenes(files, destino) {
  const imgs = [...files].filter(f => f.type.startsWith('image/'));
  if (!imgs.length) { toast('Solo se pueden agregar imágenes.', 'error'); return; }
  for (const file of imgs) {
    let blob;
    try { blob = await comprimir(file); } catch { toast('No se pudo leer una de las imágenes.', 'error'); continue; }
    const id = uid();
    pendingImgs.set(id, blob);
    if (destino.kind === 'camp') {
      const p = F.piezas[destino.idx];
      if (tipoPieza(p.tipo).max === 1) p.imagenes = [id];
      else if (p.imagenes.length < tipoPieza(p.tipo).max) p.imagenes.push(id);
    } else {
      FE.imagenes.push(id);
    }
  }
  if (destino.kind === 'camp') renderPiezas(); else renderEvImgs();
}

function validarCampana(c) {
  const err = [], warn = [], bad = new Set();
  if (!c.concesionario) { err.push('Elige el concesionario.'); bad.add('concesionario'); }
  if (!c.nombre_campana) { err.push('Escribe el nombre de la campaña.'); bad.add('nombre_campana'); }
  if (!c.fecha_lanzamiento) { err.push('Indica la fecha de lanzamiento.'); bad.add('fecha_lanzamiento'); }
  if (c.fecha_cierre && c.fecha_lanzamiento && c.fecha_cierre < c.fecha_lanzamiento) { err.push('La fecha de cierre no puede ser anterior al lanzamiento.'); bad.add('fecha_cierre'); }
  if (!c.departamentos.length) { err.push('Marca al menos un departamento.'); bad.add('departamentos'); }
  const idm = c.identificador_campana;
  if (idm && !/^\d+$/.test(idm)) { err.push('El identificador de campaña solo puede tener números.'); bad.add('identificador_campana'); }
  if (idm) {
    const dup = S.campanas.find(x => x.id !== c.id && x.identificador_campana === idm);
    if (dup) { err.push(`El identificador ${idm} ya está registrado en “${dup.nombre_campana}” (${dup.concesionario}, ${fmtDate(dup.fecha_lanzamiento)}).`); bad.add('identificador_campana'); }
    const suf = concInfo(c.concesionario).sufijo;
    if (suf && c.concesionario && !idm.endsWith(suf)) warn.push(`El identificador no termina en ${suf}, que es el final habitual de las campañas de ${c.concesionario}. Verifica que el concesionario sea el correcto.`);
  }
  const money = ['presupuesto_campana_usd', 'importe_gastado_usd'];
  const ints = ['conversaciones_obtenidas', 'cpu_obtenidos', 'cpu_obtenidos_ads', 'tickets_recibidos', 'tickets_concretados', 'cambios_realizados'];
  const nombres = { presupuesto_campana_usd: 'Presupuesto', importe_gastado_usd: 'Importe gastado', conversaciones_obtenidas: 'Conversaciones', cpu_obtenidos: 'CPU obtenidos', cpu_obtenidos_ads: 'CPU por Ads', tickets_recibidos: 'Tickets recibidos', tickets_concretados: 'Tickets concretados', cambios_realizados: 'Cambios realizados' };
  for (const k of money) if (c[k] != null && (isNaN(c[k]) || c[k] < 0)) { err.push(`${nombres[k]} debe ser un monto válido, mayor o igual a 0.`); bad.add(k); }
  for (const k of ints) if (c[k] != null && (isNaN(c[k]) || c[k] < 0 || !Number.isInteger(c[k]))) { err.push(`${nombres[k]} debe ser un número entero, mayor o igual a 0.`); bad.add(k); }
  if (c.cpu_obtenidos_ads != null && c.cpu_obtenidos != null && c.cpu_obtenidos_ads > c.cpu_obtenidos) { err.push('Los CPU por Ads no pueden ser más que los CPU obtenidos.'); bad.add('cpu_obtenidos_ads'); }
  if (c.tickets_concretados != null && c.tickets_recibidos != null && c.tickets_concretados > c.tickets_recibidos) { err.push('Los tickets concretados no pueden ser más que los recibidos.'); bad.add('tickets_concretados'); }
  if (c.importe_gastado_usd != null && c.presupuesto_campana_usd != null && c.importe_gastado_usd > c.presupuesto_campana_usd * 1.1) warn.push('El importe gastado supera el presupuesto en más de 10%.');
  c.vehiculos.forEach((v, i) => {
    if (!v.nombre_vehiculo) err.push(`Vehículo ${i + 1}: escribe el modelo.`);
    const u = v.unidades_vendidas;
    if (u == null || isNaN(u) || u < 1 || !Number.isInteger(u)) err.push(`Vehículo ${i + 1}: las unidades deben ser un número entero mayor que 0.`);
  });
  return { err, warn, bad };
}

async function guardarCampana() {
  const m = $('#modal');
  const c = structuredClone(F);
  leerCampos(m, c);
  // Vehículos: leer y descartar filas vacías
  c.vehiculos = F.vehiculos.map(v => ({ ...v, nombre_vehiculo: (v.nombre_vehiculo || '').trim(), unidades_vendidas: parseNum(v.unidades_vendidas) }))
    .filter(v => v.nombre_vehiculo || v.unidades_vendidas != null);
  // Limpiar secciones que no aplican a los departamentos marcados
  if (!enGrupo(c.departamentos, 'servicio')) { c.cpu_obtenidos = null; c.cpu_obtenidos_ads = null; c.categoria_servicios = ''; }
  if (!enGrupo(c.departamentos, 'repuestos')) { c.tickets_recibidos = null; c.tickets_concretados = null; c.categoria_repuestos = ''; c.formato_anuncio = ''; }
  if (!enGrupo(c.departamentos, 't100')) c.cambios_realizados = null;
  if (!enGrupo(c.departamentos, 'vehiculos')) c.vehiculos = [];
  c.piezas = F.piezas.filter(p => p.imagenes.length);

  const { err, warn, bad } = validarCampana(c);
  $$('.f.invalid', m).forEach(x => x.classList.remove('invalid'));
  bad.forEach(k => { const el = $(`[data-field="${k}"]`, m); if (el) el.classList.add('invalid'); });
  if (err.length) {
    $('#formErrors').innerHTML = `<ul class="err-list">${err.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`;
    m.scrollTop = 0; $('.modal-body', m).scrollIntoView({ block: 'start' });
    return;
  }
  if (warn.length && !confirm(warn.join('\n\n') + '\n\n¿Guardar de todas formas?')) return;

  // Imágenes: guardar nuevas, borrar las que se quitaron
  const usadas = new Set(idsImagenesCampana(c));
  for (const id of usadas) if (pendingImgs.has(id)) await DB.put('imagenes', { id, blob: pendingImgs.get(id), creada: nowIso() });
  await borrarImagenes(origImgs.filter(id => !usadas.has(id)));
  for (const id of [...pendingImgs.keys()]) if (!usadas.has(id)) pendingImgs.delete(id);
  usadas.forEach(id => pendingImgs.delete(id));

  delete c._nueva;
  if (!c.fecha_registro) c.fecha_registro = nowIso();
  c.updatedAt = nowIso();
  await DB.put('campanas', c);
  const i = S.campanas.findIndex(x => x.id === c.id);
  if (i >= 0) S.campanas[i] = c; else S.campanas.push(c);
  await marcarCambio();
  cerrarModal(false);
  render();
  toast('Campaña guardada');
}

function cerrarModal(descartar = true) {
  if (descartar) {
    // Descarta imágenes pegadas que no se guardaron
    for (const id of [...pendingImgs.keys()]) {
      pendingImgs.delete(id);
      if (imgCache.has(id)) { URL.revokeObjectURL(imgCache.get(id)); imgCache.delete(id); }
    }
  }
  F = null; FE = null; activeDrop = null;
  const m = $('#modal');
  if (m.open) m.close();
}

async function eliminarCampana(id) {
  const c = S.campanas.find(x => x.id === id); if (!c) return;
  if (!confirm(`¿Eliminar la campaña “${c.nombre_campana}” de ${c.concesionario}?\n\nTambién se eliminarán sus vehículos y fotos. Esta acción no se puede deshacer.`)) return;
  await borrarImagenes(idsImagenesCampana(c));
  await DB.del('campanas', id);
  S.campanas = S.campanas.filter(x => x.id !== id);
  await marcarCambio();
  closeDrawer(); render();
  toast('Campaña eliminada');
}

/* ============================================================
   Eventos
   ============================================================ */
function renderEventos() {
  const evs = [...S.eventos].sort((a, b) => (b.fecha_inicio || '').localeCompare(a.fecha_inicio || ''));
  $('#view').innerHTML = `
  <div class="page-head"><div><h1>Eventos</h1><p class="lead">Los eventos se registran sin métricas de resultados y aparecen en el calendario del dashboard.</p></div>
  <button class="btn primary" data-new-ev>Nuevo evento</button></div>
  <section class="panel">
  ${evs.length ? `<div class="table-wrap"><table><thead><tr><th>Evento</th><th>Concesionario</th><th>Inicio</th><th>Fin</th><th class="num">Duración</th><th class="num">Fotos</th><th></th></tr></thead>
  <tbody>${evs.map(e => `<tr><td><a href="#" data-open-ev="${e.id}">${esc(e.nombre_evento)}</a></td><td><span class="dot" style="background:${esc(colorConc(e.concesionario))}"></span>${esc(e.concesionario)}</td>
  <td>${fmtDate(e.fecha_inicio)}</td><td>${fmtDate(e.fecha_fin)}</td><td class="num">${duracion(e.fecha_inicio, e.fecha_fin)} d</td><td class="num">${(e.imagenes || []).length || ''}</td>
  <td><div class="row-actions"><button class="btn sm" data-edit-ev="${e.id}">Editar</button><button class="btn sm danger" data-del-ev="${e.id}">Eliminar</button></div></td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">Aún no hay eventos registrados.<br><button class="btn primary" data-new-ev>Nuevo evento</button></div>`}
  </section>`;
}

function abrirFormEvento(id, fecha) {
  closeDrawer();
  const base = id ? S.eventos.find(e => e.id === id) : { id: uid(), concesionario: S.f.conc !== 'Todos' ? S.f.conc : '', nombre_evento: '', fecha_inicio: fecha || '', fecha_fin: fecha || '', imagenes: [] };
  FE = structuredClone(base); FE.imagenes = FE.imagenes || [];
  origImgs = [...FE.imagenes];
  activeDrop = null;
  const m = $('#modal');
  m.dataset.kind = 'ev';
  m.innerHTML = `
  <div class="modal-head"><h2 style="margin:0">${id ? 'Editar evento' : 'Nuevo evento'}</h2><button class="btn ghost" data-cancel>Cancelar</button></div>
  <div class="modal-body"><div id="formErrors"></div>
    <fieldset><legend>Datos del evento</legend><div class="fgrid">
      <label class="f" data-field="concesionario"><span>Concesionario</span><select data-k="concesionario" data-type="text"><option value="">Elegir…</option>${S.cat.concesionarios.map(c => `<option ${FE.concesionario === c.nombre ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
      <label class="f wide" data-field="nombre_evento"><span>Nombre del evento</span><input data-k="nombre_evento" data-type="text" value="${esc(FE.nombre_evento)}"></label>
      <label class="f" data-field="fecha_inicio"><span>Inicio</span><input type="date" data-k="fecha_inicio" data-type="text" value="${esc(FE.fecha_inicio)}"></label>
      <label class="f" data-field="fecha_fin"><span>Fin</span><input type="date" data-k="fecha_fin" data-type="text" value="${esc(FE.fecha_fin)}"></label>
    </div></fieldset>
    <fieldset><legend>Fotos del evento</legend><div id="evImgs"></div></fieldset>
  </div>
  <div class="modal-foot"><span></span><div class="btn-row"><button class="btn" data-cancel>Cancelar</button><button class="btn primary" data-save-ev>Guardar evento</button></div></div>`;
  renderEvImgs();
  m.showModal();
}
function renderEvImgs() {
  const box = $('#evImgs');
  box.innerHTML = `<div class="drop ${activeDrop === 'ev' ? 'active' : ''}" tabindex="0" data-drop="ev">
    ${FE.imagenes.map((id, ii) => `<div class="thumb"><img data-img="${id}" alt=""><button class="rm" data-rm-evimg="${ii}" aria-label="Quitar imagen">×</button></div>`).join('')}
    <span class="drop-msg">Haz clic aquí y pega (Ctrl+V), o suelta imágenes · <button class="btn sm ghost" data-pick>Elegir archivo</button></span></div>`;
  hydrateImgs(box);
}
async function guardarEvento() {
  const m = $('#modal');
  const e = structuredClone(FE);
  leerCampos(m, e);
  if (e.fecha_inicio && !e.fecha_fin) e.fecha_fin = e.fecha_inicio;
  const err = [], bad = [];
  if (!e.concesionario) { err.push('Elige el concesionario.'); bad.push('concesionario'); }
  if (!e.nombre_evento) { err.push('Escribe el nombre del evento.'); bad.push('nombre_evento'); }
  if (!e.fecha_inicio) { err.push('Indica la fecha de inicio.'); bad.push('fecha_inicio'); }
  if (e.fecha_fin && e.fecha_inicio && e.fecha_fin < e.fecha_inicio) { err.push('La fecha de fin no puede ser anterior al inicio.'); bad.push('fecha_fin'); }
  $$('.f.invalid', m).forEach(x => x.classList.remove('invalid'));
  bad.forEach(k => $(`[data-field="${k}"]`, m)?.classList.add('invalid'));
  if (err.length) { $('#formErrors').innerHTML = `<ul class="err-list">${err.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`; return; }
  const usadas = new Set(e.imagenes);
  for (const id of usadas) if (pendingImgs.has(id)) await DB.put('imagenes', { id, blob: pendingImgs.get(id), creada: nowIso() });
  await borrarImagenes(origImgs.filter(id => !usadas.has(id)));
  pendingImgs.clear();
  if (!e.fecha_registro) e.fecha_registro = nowIso();
  e.updatedAt = nowIso();
  await DB.put('eventos', e);
  const i = S.eventos.findIndex(x => x.id === e.id);
  if (i >= 0) S.eventos[i] = e; else S.eventos.push(e);
  await marcarCambio();
  cerrarModal(false); render();
  toast('Evento guardado');
}
async function eliminarEvento(id) {
  const e = S.eventos.find(x => x.id === id); if (!e) return;
  if (!confirm(`¿Eliminar el evento “${e.nombre_evento}”? Sus fotos también se eliminarán.`)) return;
  await borrarImagenes(idsImagenesEvento(e));
  await DB.del('eventos', id);
  S.eventos = S.eventos.filter(x => x.id !== id);
  await marcarCambio(); closeDrawer(); render();
  toast('Evento eliminado');
}

/* ============================================================
   Respaldo
   ============================================================ */
let dirHandle = null;
const soportaCarpeta = () => 'showDirectoryPicker' in window;

function nombreRespaldo() {
  const d = new Date();
  return `respaldo_campanas_${toIso(d)}_${pad(d.getHours())}${pad(d.getMinutes())}.zip`;
}
const LEEME = `RESPALDO DEL SISTEMA DE CAMPAÑAS

datos.json  Todos los registros (campañas, vehículos, eventos, catálogos e información).
fotos/      Las imágenes, ordenadas por año / mes / concesionario.

Para restaurar: abre el sistema, ve a Respaldo y usa "Importar respaldo" con este .zip.
No cambies los nombres de las fotos ni de las carpetas: el sistema los usa para encontrarlas.

Nombre de las fotos de campañas:
  CONCESIONARIO_AÑO-MES_DEPARTAMENTOS_NOMBRE-CAMPAÑA_ID-META_TIPO-PIEZA_IMAGEN.jpg
Nombre de las fotos de eventos:
  EV_CONCESIONARIO_AÑO-MES_NOMBRE-EVENTO_IMAGEN.jpg
La explicación completa está en la sección Info del sistema.
`;

async function construirZip() {
  if (typeof JSZip === 'undefined') throw new Error('No se cargó la librería de respaldo (vendor/jszip.min.js).');
  const zip = new JSZip();
  const mapa = {};
  const usados = new Set();
  const unico = path => {
    let p = path, i = 2;
    while (usados.has(p.toLowerCase())) p = path.replace(/\.jpg$/, `_v${i++}.jpg`);
    usados.add(p.toLowerCase());
    return p;
  };
  for (const c of S.campanas) {
    for (const [pi, p] of (c.piezas || []).entries()) {
      for (const [ii, id] of p.imagenes.entries()) {
        const blob = await getImgBlob(id); if (!blob) continue;
        const path = unico(carpetaFotos(c.fecha_lanzamiento, c.concesionario) + nombreFotoCampana(c, pi, ii));
        zip.file(path, blob); mapa[id] = path;
      }
    }
  }
  for (const e of S.eventos) {
    for (const [ii, id] of (e.imagenes || []).entries()) {
      const blob = await getImgBlob(id); if (!blob) continue;
      const path = unico(carpetaFotos(e.fecha_inicio, e.concesionario, 'eventos/') + nombreFotoEvento(e, ii));
      zip.file(path, blob); mapa[id] = path;
    }
  }
  const datos = { app: 'campanas-mercadeo', version: 1, exportado: nowIso(), campanas: S.campanas, eventos: S.eventos, catalogos: S.cat, info: S.info, imagenes: mapa };
  zip.file('datos.json', JSON.stringify(datos, null, 1), { compression: 'DEFLATE' });
  zip.file('LEEME.txt', LEEME);
  return zip.generateAsync({ type: 'blob' });
}

function descargarBlob(blob, nombre) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function respaldoHecho() {
  S.meta.ultimoRespaldo = nowIso(); S.meta.cambios = 0;
  await kvSet('meta', S.meta);
  renderBackupStatus();
  if (S.view === 'respaldo') renderRespaldo();
}

async function elegirCarpeta() {
  try {
    dirHandle = await window.showDirectoryPicker({ id: 'respaldo-campanas', mode: 'readwrite' });
    await kvSet('dirHandle', dirHandle);
    toast(`Carpeta de respaldo: ${dirHandle.name}`);
    renderRespaldo();
  } catch (e) { if (e.name !== 'AbortError') toast('No se pudo elegir la carpeta: ' + e.message, 'error'); }
}
async function guardarEnCarpeta() {
  if (!dirHandle) return elegirCarpeta();
  try {
    let p = await dirHandle.queryPermission({ mode: 'readwrite' });
    if (p !== 'granted') p = await dirHandle.requestPermission({ mode: 'readwrite' });
    if (p !== 'granted') { toast('El navegador no dio permiso para escribir en la carpeta.', 'error'); return; }
    const blob = await construirZip();
    const nombre = nombreRespaldo();
    const fh = await dirHandle.getFileHandle(nombre, { create: true });
    const w = await fh.createWritable(); await w.write(blob); await w.close();
    await respaldoHecho();
    toast(`Respaldo guardado en ${dirHandle.name}/${nombre}`);
  } catch (e) { toast('No se pudo guardar el respaldo: ' + e.message, 'error'); }
}
async function descargarRespaldo() {
  try { descargarBlob(await construirZip(), nombreRespaldo()); await respaldoHecho(); toast('Respaldo descargado'); }
  catch (e) { toast('No se pudo crear el respaldo: ' + e.message, 'error'); }
}

async function importarRespaldo(file, modo) {
  if (typeof JSZip === 'undefined') { toast('No se cargó la librería de respaldo.', 'error'); return; }
  let zip, datos;
  try {
    zip = await JSZip.loadAsync(file);
    const j = zip.file('datos.json');
    if (!j) throw new Error('el archivo no contiene datos.json');
    datos = JSON.parse(await j.async('string'));
    if (datos.app !== 'campanas-mercadeo') throw new Error('no es un respaldo de este sistema');
  } catch (e) { toast('No se pudo leer el respaldo: ' + e.message, 'error'); return; }

  const leerImg = async id => {
    const path = (datos.imagenes || {})[id]; if (!path) return;
    const f = zip.file(path); if (!f) return;
    const b = await f.async('blob');
    await DB.put('imagenes', { id, blob: new Blob([b], { type: 'image/jpeg' }), creada: nowIso() });
  };
  const camps = datos.campanas || [], evs = datos.eventos || [];

  if (modo === 'reemplazar') {
    if (!confirm(`Se borrarán todos los datos actuales de este navegador y se cargarán los del respaldo (${camps.length} campañas, ${evs.length} eventos).\n\n¿Continuar?`)) return;
    for (const s of ['campanas', 'eventos', 'imagenes']) await DB.clear(s);
    imgCache.forEach(u => URL.revokeObjectURL(u)); imgCache.clear();
    for (const c of camps) { await DB.put('campanas', c); for (const id of idsImagenesCampana(c)) await leerImg(id); }
    for (const e of evs) { await DB.put('eventos', e); for (const id of idsImagenesEvento(e)) await leerImg(id); }
    if (datos.catalogos) await kvSet('catalogos', datos.catalogos);
    if (datos.info) await kvSet('info', datos.info);
    await cargarTodo();
    S.meta.cambios = 0; await kvSet('meta', S.meta);
    renderBackupStatus(); render();
    toast(`Respaldo restaurado: ${camps.length} campañas y ${evs.length} ${evs.length === 1 ? 'evento' : 'eventos'}.`);
    return;
  }

  // Fusionar por ID: gana la versión editada más recientemente
  const res = { nuevas: 0, actualizadas: 0, locales: 0, iguales: 0 };
  const fusionar = async (store, lista, idsImgs) => {
    const locales = new Map((store === 'campanas' ? S.campanas : S.eventos).map(x => [x.id, x]));
    for (const r of lista) {
      const l = locales.get(r.id);
      if (!l) {
        await DB.put(store, r); for (const id of idsImgs(r)) await leerImg(id); res.nuevas++;
      } else if ((r.updatedAt || '') > (l.updatedAt || '')) {
        const nuevas = new Set(idsImgs(r));
        await borrarImagenes(idsImgs(l).filter(id => !nuevas.has(id)));
        await DB.put(store, r); for (const id of nuevas) if (!(await DB.get('imagenes', id))) await leerImg(id);
        res.actualizadas++;
      } else if ((r.updatedAt || '') < (l.updatedAt || '')) res.locales++;
      else res.iguales++;
    }
  };
  await fusionar('campanas', camps, idsImagenesCampana);
  await fusionar('eventos', evs, idsImagenesEvento);
  // Catálogos: se agregan los valores que falten
  if (datos.catalogos) {
    const c = S.cat, d = datos.catalogos;
    for (const x of d.concesionarios || []) if (!c.concesionarios.some(y => y.nombre === x.nombre)) c.concesionarios.push(x);
    for (const x of d.departamentos || []) if (!c.departamentos.some(y => y.codigo === x.codigo)) c.departamentos.push(x);
    for (const k of ['formatos', 'tipo_cliente', 'modelos']) for (const x of d[k] || []) if (!c[k].includes(x)) c[k].push(x);
    await kvSet('catalogos', c);
  }
  if (datos.info) {
    const i = S.info, d = datos.info;
    for (const k of ['concesionarios', 'departamentos', 'indicadores', 'formatos']) for (const [kk, v] of Object.entries(d[k] || {})) if (!i[k][kk] && v) i[k][kk] = v;
    for (const k of ['notas_archivos', 'notas_generales']) if (!i[k] && d[k]) i[k] = d[k];
    await kvSet('info', i);
  }
  await cargarTodo();
  if (res.nuevas || res.actualizadas) await marcarCambio();
  render();
  toast(`Importación lista: ${res.nuevas} nuevos, ${res.actualizadas} actualizados, ${res.locales} conservados (la versión local era más reciente), ${res.iguales} sin cambios.`);
}

function exportarExcel() {
  if (typeof XLSX === 'undefined') { toast('No se cargó la librería de Excel (vendor/xlsx.full.min.js).', 'error'); return; }
  const camps = [...S.campanas].sort((a, b) => (a.fecha_lanzamiento || '').localeCompare(b.fecha_lanzamiento || ''));
  const hCamp = camps.map(c => ({
    registro_id: c.id, fecha_registro: c.fecha_registro ? new Date(c.fecha_registro).toLocaleString('es') : '', concesionario: c.concesionario,
    fecha_lanzamiento: c.fecha_lanzamiento, fecha_cierre: c.fecha_cierre, anio: anioDe(c), mes_numero: mesDe(c), mes_nombre: mesDe(c) ? MESES[mesDe(c) - 1] : '',
    identificador_campana: c.identificador_campana, nombre_campana: c.nombre_campana, departamentos: (c.departamentos || []).join(', '), formatos: (c.formatos || []).join(', '),
    conversaciones_obtenidas: c.conversaciones_obtenidas, costo_por_conversacion_usd: costoConv(c), importe_gastado_usd: c.importe_gastado_usd, presupuesto_campana_usd: c.presupuesto_campana_usd,
    cpu_obtenidos: c.cpu_obtenidos, cpu_obtenidos_ads: c.cpu_obtenidos_ads, tickets_recibidos: c.tickets_recibidos, tickets_concretados: c.tickets_concretados, cambios_realizados: c.cambios_realizados,
    categoria_repuestos: c.categoria_repuestos, formato_anuncio: c.formato_anuncio, categoria_servicios: c.categoria_servicios, incentivos: c.incentivos, observaciones: c.observaciones,
    resumen_ventas_vehiculos: resumenVehiculos(c),
    piezas: (c.piezas || []).map(p => `${tipoPieza(p.tipo).l} (${p.imagenes.length})`).join(', '),
  }));
  const hVeh = camps.flatMap(c => (c.vehiculos || []).map(v => ({ vehiculo_id: v.id, registro_id: c.id, concesionario: c.concesionario, nombre_campana: c.nombre_campana, nombre_vehiculo: v.nombre_vehiculo, vendido_por_ads: v.vendido_por_ads, unidades_vendidas: v.unidades_vendidas, tipo_cliente: v.tipo_cliente })));
  const hEv = [...S.eventos].sort((a, b) => (a.fecha_inicio || '').localeCompare(b.fecha_inicio || '')).map(e => ({ evento_id: e.id, fecha_registro: e.fecha_registro ? new Date(e.fecha_registro).toLocaleString('es') : '', concesionario: e.concesionario, nombre_evento: e.nombre_evento, fecha_inicio: e.fecha_inicio, fecha_fin: e.fecha_fin, anio_inicio: e.fecha_inicio ? Number(e.fecha_inicio.slice(0, 4)) : '', mes_inicio: e.fecha_inicio ? Number(e.fecha_inicio.slice(5, 7)) : '' }));
  const hCat = [
    ...S.cat.concesionarios.map(c => ({ catalogo: 'concesionarios', valor: c.nombre, abreviatura: c.abrev, final_id_meta: c.sufijo })),
    ...S.cat.departamentos.map(d => ({ catalogo: 'departamentos', valor: d.codigo, abreviatura: '', final_id_meta: '', nombre: d.nombre })),
    ...S.cat.formatos.map(v => ({ catalogo: 'formatos', valor: v })),
    ...['Si', 'No'].map(v => ({ catalogo: 'vendido_por_ads', valor: v })),
    ...S.cat.tipo_cliente.map(v => ({ catalogo: 'tipo_cliente', valor: v })),
  ];
  const wb = XLSX.utils.book_new();
  const add = (rows, name, empty) => XLSX.utils.book_append_sheet(wb, rows.length ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([empty]), name);
  add(hCamp, 'Campañas', ['registro_id']); add(hVeh, 'Vehículos', ['vehiculo_id']); add(hEv, 'Eventos', ['evento_id']); add(hCat, 'Catálogos', ['catalogo', 'valor']);
  XLSX.writeFile(wb, `campanas_${toIso(new Date())}.xlsx`);
  toast('Excel exportado');
}

async function renderRespaldo() {
  const last = S.meta.ultimoRespaldo;
  let uso = '';
  try { const est = await navigator.storage?.estimate?.(); if (est) uso = `Espacio usado en este navegador: ${(est.usage / 1048576).toFixed(1)} MB.`; } catch { }
  const nImgs = (await DB.keys('imagenes')).length;
  if (S.view !== 'respaldo') return;
  $('#view').innerHTML = `
  <div class="page-head"><div><h1>Respaldo</h1>
  <p class="lead">Los datos viven en este navegador. El respaldo es un archivo .zip con todos los registros y las fotos; guárdalo en la laptop con frecuencia. ${uso}</p></div></div>
  <div class="grid-2">
    <section class="panel">
      <h2>Guardar respaldo</h2>
      ${(() => { const st = estadoRespaldo(); const fh = last ? fechaHoraLarga(last) : null; return `<div class="last-backup backup-status ${st.cls}"><div class="bs-state">${st.estado}</div><div class="bs-when"><b>${fh ? `${fh.fecha}, ${fh.hora}` : 'Nunca se ha hecho un respaldo'}</b>${fh ? st.rel : ''}</div></div>`; })()}
      <p>${S.campanas.length} campañas, ${S.eventos.length} eventos y ${nImgs} fotos guardados en este navegador.</p>
      ${soportaCarpeta() ? `
        <p class="small muted">${dirHandle ? `Carpeta elegida: <b>${esc(dirHandle.name)}</b>. Cada respaldo se guarda ahí con la fecha y hora en el nombre.` : 'Elige una carpeta de la laptop y los respaldos se guardarán ahí directamente, sin pasar por Descargas.'}</p>
        <div class="btn-row"><button class="btn primary" data-act="guardar-carpeta">${dirHandle ? 'Guardar respaldo en la carpeta' : 'Elegir carpeta y guardar'}</button>
        ${dirHandle ? '<button class="btn" data-act="elegir-carpeta">Cambiar carpeta</button>' : ''}
        <button class="btn" data-act="descargar">Descargar .zip</button></div>`
      : `<p class="small muted">Este navegador no permite guardar en una carpeta fija; el respaldo se descargará. Chrome o Edge sí lo permiten.</p>
        <div class="btn-row"><button class="btn primary" data-act="descargar">Descargar respaldo (.zip)</button></div>`}
      <h2 style="margin-top:22px">Exportar a Excel</h2>
      <p class="small muted">Solo los datos (sin fotos), con las mismas hojas del archivo original: Campañas, Vehículos, Eventos y Catálogos. Útil para compartir reportes; no sirve para restaurar.</p>
      <button class="btn" data-act="excel">Exportar a Excel</button>
    </section>
    <section class="panel">
      <h2>Importar respaldo</h2>
      <p class="small muted"><b>Fusionar</b> agrega lo que falte y actualiza un registro solo si la versión del respaldo es más reciente. Úsalo para traer datos cargados en otro equipo.</p>
      <p class="small muted"><b>Reemplazar todo</b> borra los datos de este navegador y deja exactamente lo que trae el respaldo. Úsalo para restaurar en un equipo nuevo.</p>
      <div class="btn-row"><button class="btn" data-act="importar-fusionar">Fusionar desde .zip</button><button class="btn danger" data-act="importar-reemplazar">Reemplazar todo desde .zip</button></div>
    </section>
  </div>`;
}

/* ============================================================
   Catálogos
   ============================================================ */
function renderCatalogos() {
  const c = S.cat;
  $('#view').innerHTML = `
  <div class="page-head"><div><h1>Catálogos</h1><p class="lead">Las listas de opciones de los formularios. Si cambias el nombre de un concesionario o el código de un departamento, se actualiza en todos los registros.</p></div>
  <button class="btn primary" data-act="guardar-cat">Guardar catálogos</button></div>
  <div id="catErrors"></div>
  <div class="stack">
  <section class="panel"><h2>Concesionarios</h2>
    <div class="table-wrap"><table id="tConc"><thead><tr><th>Nombre</th><th>Abreviatura</th><th>Final del ID de Meta</th><th>Color en el calendario</th><th></th></tr></thead>
    <tbody>${c.concesionarios.map(x => concRow(x)).join('')}</tbody></table></div>
    <button class="btn sm" data-act="add-conc" style="margin-top:8px">+ Agregar concesionario</button>
  </section>
  <section class="panel"><h2>Departamentos</h2>
    <div class="table-wrap"><table id="tDep"><thead><tr><th>Código</th><th>Nombre</th><th></th></tr></thead>
    <tbody>${c.departamentos.map(x => depRow(x)).join('')}</tbody></table></div>
    <button class="btn sm" data-act="add-dep" style="margin-top:8px">+ Agregar departamento</button>
    <p class="hint">Las secciones especiales del formulario se activan con los códigos VEN y VEU (vehículos), SER y LAT (CPU), REP y ACC (tickets) y T100 (cambios).</p>
  </section>
  <div class="grid-3">
    <section class="panel"><h2>Formatos</h2><label class="f"><span>Uno por línea</span><textarea id="catFormatos" rows="6">${esc(c.formatos.join('\n'))}</textarea></label></section>
    <section class="panel"><h2>Tipos de cliente</h2><label class="f"><span>Uno por línea</span><textarea id="catClientes" rows="6">${esc(c.tipo_cliente.join('\n'))}</textarea></label></section>
    <section class="panel"><h2>Modelos de vehículo</h2><label class="f"><span>Sugerencias al registrar ventas, uno por línea</span><textarea id="catModelos" rows="6">${esc(c.modelos.join('\n'))}</textarea></label></section>
  </div></div>`;
}
const concRow = x => `<tr data-orig="${esc(x.nombre || '')}"><td><input class="inp" data-c="nombre" value="${esc(x.nombre || '')}"></td><td style="width:120px"><input class="inp" data-c="abrev" value="${esc(x.abrev || '')}"></td><td style="width:160px"><input class="inp" data-c="sufijo" inputmode="numeric" value="${esc(x.sufijo || '')}"></td><td style="width:150px"><input type="color" data-c="color" value="${esc(x.color || '#5A6672')}"></td><td style="width:50px"><button class="btn sm ghost" data-act="rm-row" aria-label="Quitar">✕</button></td></tr>`;
const depRow = x => `<tr data-orig="${esc(x.codigo || '')}"><td style="width:140px"><input class="inp" data-c="codigo" value="${esc(x.codigo || '')}"></td><td><input class="inp" data-c="nombre" value="${esc(x.nombre || '')}"></td><td style="width:50px"><button class="btn sm ghost" data-act="rm-row" aria-label="Quitar">✕</button></td></tr>`;

async function guardarCatalogos() {
  const err = [];
  const lines = id => $(id).value.split('\n').map(s => s.trim()).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
  const concs = $$('#tConc tbody tr').map(tr => ({ orig: tr.dataset.orig, nombre: $('[data-c="nombre"]', tr).value.trim(), abrev: $('[data-c="abrev"]', tr).value.trim().toUpperCase(), sufijo: $('[data-c="sufijo"]', tr).value.trim(), color: $('[data-c="color"]', tr).value }));
  const deps = $$('#tDep tbody tr').map(tr => ({ orig: tr.dataset.orig, codigo: $('[data-c="codigo"]', tr).value.trim().toUpperCase(), nombre: $('[data-c="nombre"]', tr).value.trim() }));
  const formatos = lines('#catFormatos'), clientes = lines('#catClientes'), modelos = lines('#catModelos');
  if (concs.some(x => !x.nombre)) err.push('Todos los concesionarios necesitan nombre.');
  if (new Set(concs.map(x => x.nombre.toLowerCase())).size !== concs.length) err.push('Hay concesionarios con el mismo nombre.');
  if (new Set(concs.filter(x => x.abrev).map(x => x.abrev)).size !== concs.filter(x => x.abrev).length) err.push('Hay concesionarios con la misma abreviatura.');
  if (concs.some(x => x.sufijo && !/^\d+$/.test(x.sufijo))) err.push('El final del ID de Meta solo puede tener números.');
  if (deps.some(x => !x.codigo)) err.push('Todos los departamentos necesitan código.');
  if (new Set(deps.map(x => x.codigo)).size !== deps.length) err.push('Hay departamentos con el mismo código.');
  // No se puede quitar un valor en uso
  const usadosConc = new Set([...S.campanas, ...S.eventos].map(x => x.concesionario));
  for (const o of S.cat.concesionarios) if (usadosConc.has(o.nombre) && !concs.some(x => x.orig === o.nombre)) err.push(`No se puede quitar “${o.nombre}”: tiene registros.`);
  const usadosDep = new Set(S.campanas.flatMap(c => c.departamentos || []));
  for (const o of S.cat.departamentos) if (usadosDep.has(o.codigo) && !deps.some(x => x.orig === o.codigo)) err.push(`No se puede quitar el departamento ${o.codigo}: tiene campañas.`);
  const usadosFmt = new Set(S.campanas.flatMap(c => c.formatos || []));
  for (const f of usadosFmt) if (!formatos.includes(f)) err.push(`No se puede quitar el formato “${f}”: tiene campañas.`);
  const usadosCli = new Set(S.campanas.flatMap(c => (c.vehiculos || []).map(v => v.tipo_cliente)));
  for (const f of usadosCli) if (!clientes.includes(f)) err.push(`No se puede quitar el tipo de cliente “${f}”: tiene vehículos registrados.`);
  if (err.length) { $('#catErrors').innerHTML = `<ul class="err-list">${err.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`; window.scrollTo(0, 0); return; }

  // Propagar renombres
  const renC = concs.filter(x => x.orig && x.orig !== x.nombre), renD = deps.filter(x => x.orig && x.orig !== x.codigo);
  if (renC.length || renD.length) {
    for (const c of S.campanas) {
      let ch = false;
      for (const r of renC) if (c.concesionario === r.orig) { c.concesionario = r.nombre; ch = true; }
      for (const r of renD) if ((c.departamentos || []).includes(r.orig)) { c.departamentos = c.departamentos.map(d => d === r.orig ? r.codigo : d); ch = true; }
      if (ch) { c.updatedAt = nowIso(); await DB.put('campanas', c); }
    }
    for (const e of S.eventos) for (const r of renC) if (e.concesionario === r.orig) { e.concesionario = r.nombre; e.updatedAt = nowIso(); await DB.put('eventos', e); }
    for (const r of renC) if (S.info.concesionarios[r.orig] != null) { S.info.concesionarios[r.nombre] = S.info.concesionarios[r.orig]; delete S.info.concesionarios[r.orig]; }
    for (const r of renD) if (S.info.departamentos[r.orig] != null) { S.info.departamentos[r.codigo] = S.info.departamentos[r.orig]; delete S.info.departamentos[r.orig]; }
    await kvSet('info', S.info);
    if (renC.some(r => S.f.conc === r.orig)) S.f.conc = 'Todos';
  }
  S.cat = { concesionarios: concs.map(({ orig, ...x }) => x), departamentos: deps.map(({ orig, ...x }) => x), formatos, tipo_cliente: clientes, modelos };
  await kvSet('catalogos', S.cat);
  await marcarCambio();
  renderCatalogos();
  toast('Catálogos guardados');
}

/* ============================================================
   Info
   ============================================================ */
function renderInfo() {
  const ed = S.infoEdit, I = S.info;
  const txt = (val, path, rows = 2) => ed
    ? `<textarea class="inp" rows="${rows}" data-info="${path}" placeholder="Por completar">${esc(val || '')}</textarea>`
    : (val ? esc(val).replace(/\n/g, '<br>') : '<span class="blank">Por completar</span>');
  const ej = S.campanas[0] && S.campanas[0].piezas?.length ? S.campanas[0] : null;
  const ejemplo = ej ? nombreFotoCampana(ej, 0, 0) : 'TP_2027-01_VEN_VEN-ENE-PRADO-AGYA_120238849228270095_CARRUSEL-01_03.jpg';
  $('#view').innerHTML = `
  <div class="page-head"><div><h1>Info</h1><p class="lead">Referencia para quien use el sistema: cómo se nombran las fotos, qué significa cada abreviatura y cómo se calculan los indicadores.</p></div>
  ${ed ? '<div class="btn-row"><button class="btn" data-act="info-cancel">Cancelar</button><button class="btn primary" data-act="info-save">Guardar información</button></div>' : '<button class="btn" data-act="info-edit">Editar información</button>'}</div>
  <div class="stack">
  <section class="panel info-section"><h2>Cómo se nombran las fotos</h2>
    <div class="prose">
    <p>Dentro del sistema cada foto tiene un identificador interno único. Al exportar un respaldo o descargar una foto, el sistema le pone un nombre legible armado con los datos de la campaña, para que se pueda ubicar desde la carpeta sin abrir el sistema.</p>
    </div>
    <h3>Fotos de campañas</h3>
    <div class="code-line">CONCESIONARIO_AÑO-MES_DEPARTAMENTOS_NOMBRE-DE-LA-CAMPAÑA_ID-META_TIPO-PIEZA_IMAGEN.jpg</div>
    <div class="parts">
      <code>CONCESIONARIO</code><span>Abreviatura del concesionario (ver tabla de concesionarios abajo).</span>
      <code>AÑO-MES</code><span>Año y mes de la fecha de lanzamiento de la campaña.</span>
      <code>DEPARTAMENTOS</code><span>Códigos de los departamentos marcados, unidos con guion (por ejemplo REP-SER).</span>
      <code>NOMBRE</code><span>Nombre de la campaña en mayúsculas, sin acentos ni espacios, recortado a 40 caracteres.</span>
      <code>ID-META</code><span>Identificador de la campaña en Meta. Si no se cargó, dice SIN-ID.</span>
      <code>TIPO-PIEZA</code><span>Tipo de pieza y su número dentro de la campaña: IMAGEN-01, CARRUSEL-02, VIDEO-03, VIDEOS-04.</span>
      <code>IMAGEN</code><span>Número de la imagen dentro de la pieza: 01, 02, 03… (en un carrusel, el orden de las tarjetas).</span>
    </div>
    <p class="small muted">Ejemplo: <code>${esc(ejemplo)}</code></p>
    <h3 style="margin-top:14px">Fotos de eventos</h3>
    <div class="code-line">EV_CONCESIONARIO_AÑO-MES_NOMBRE-DEL-EVENTO_IMAGEN.jpg</div>
    <h3 style="margin-top:14px">Carpetas dentro del respaldo</h3>
    <div class="code-line">fotos / AÑO / MES-Nombre / Concesionario / … &nbsp;(las de eventos van en una subcarpeta “eventos”)</div>
    <p class="small muted" style="margin-top:10px">Si cambias el nombre, la fecha o el concesionario de una campaña, sus fotos se nombran con los datos nuevos en el siguiente respaldo.</p>
    <h3 style="margin-top:14px">Notas</h3><div>${txt(I.notas_archivos, 'notas_archivos', 3)}</div>
  </section>

  <section class="panel info-section"><h2>Concesionarios</h2>
    <div class="table-wrap"><table><thead><tr><th>Abreviatura</th><th>Concesionario</th><th>Final del ID de Meta</th><th>Notas</th></tr></thead>
    <tbody>${S.cat.concesionarios.map(c => `<tr><td><span class="dot" style="background:${esc(c.color)}"></span><b>${esc(c.abrev)}</b></td><td>${esc(c.nombre)}</td><td>${esc(c.sufijo) || '<span class="blank">—</span>'}</td><td>${txt(I.concesionarios[c.nombre], 'concesionarios.' + c.nombre)}</td></tr>`).join('')}</tbody></table></div>
    <p class="hint">El final del ID de Meta corresponde a la cuenta publicitaria de cada concesionario. El sistema avisa si una campaña tiene un ID que no coincide con su concesionario.</p>
  </section>

  <section class="panel info-section"><h2>Departamentos</h2>
    <div class="table-wrap"><table><thead><tr><th>Código</th><th>Nombre</th><th>Descripción</th></tr></thead>
    <tbody>${S.cat.departamentos.map(d => `<tr><td><b>${esc(d.codigo)}</b></td><td>${d.nombre ? esc(d.nombre) : '<span class="blank">Por completar en Catálogos</span>'}</td><td>${txt(I.departamentos[d.codigo], 'departamentos.' + d.codigo)}</td></tr>`).join('')}</tbody></table></div>
  </section>

  <section class="panel info-section"><h2>Formatos y tipos de pieza</h2>
    <h3>Formatos de la campaña</h3>
    <div class="table-wrap"><table><thead><tr><th>Formato</th><th>Descripción</th></tr></thead>
    <tbody>${S.cat.formatos.map(f => `<tr><td><b>${esc(f)}</b></td><td>${txt(I.formatos[f], 'formatos.' + f)}</td></tr>`).join('')}</tbody></table></div>
    <h3 style="margin-top:14px">Tipos de pieza (fotos)</h3>
    <div class="table-wrap"><table><thead><tr><th>Tipo</th><th>En el nombre del archivo</th><th>Qué se sube</th></tr></thead><tbody>
      <tr><td>Imagen sola</td><td><code>IMAGEN</code></td><td>Una imagen.</td></tr>
      <tr><td>Carrusel</td><td><code>CARRUSEL</code></td><td>Varias imágenes, en el orden en que se publicaron.</td></tr>
      <tr><td>Video</td><td><code>VIDEO</code></td><td>Una captura de la portada del video.</td></tr>
      <tr><td>Conjunto de videos</td><td><code>VIDEOS</code></td><td>Una captura de la portada de cada video.</td></tr>
    </tbody></table></div>
  </section>

  <section class="panel info-section"><h2>Indicadores</h2>
    <div class="table-wrap"><table><thead><tr><th>Indicador</th><th>Descripción</th></tr></thead>
    <tbody>${INDICADORES.map(x => `<tr><td><b>${esc(x.n)}</b></td><td>${txt(I.indicadores[x.k] ?? x.d, 'indicadores.' + x.k)}</td></tr>`).join('')}</tbody></table></div>
  </section>

  <section class="panel info-section"><h2>Notas generales</h2>${txt(I.notas_generales, 'notas_generales', 5)}</section>
  </div>`;
}
async function guardarInfo() {
  $$('[data-info]').forEach(el => {
    const path = el.dataset.info, v = el.value.trim();
    const dot = path.indexOf('.');
    if (dot === -1) S.info[path] = v;
    else S.info[path.slice(0, dot)][path.slice(dot + 1)] = v;
  });
  await kvSet('info', S.info);
  await marcarCambio();
  S.infoEdit = false; renderInfo();
  toast('Información guardada');
}

/* ============================================================
   Eventos de la interfaz
   ============================================================ */
function elegirArchivos(destino) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
  inp.onchange = () => inp.files.length && agregarImagenes(inp.files, destino);
  inp.click();
}
function pedirZip(modo) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.zip,application/zip';
  inp.onchange = () => inp.files[0] && importarRespaldo(inp.files[0], modo);
  inp.click();
}
const destinoDeDrop = el => el.dataset.drop === 'ev' ? { kind: 'ev' } : { kind: 'camp', idx: Number(el.dataset.drop) };

document.addEventListener('click', async e => {
  const t = e.target.closest('button, a, [data-drop]');
  if (!t) return;
  const d = t.dataset;

  if (d.themeSet) return cambiarTema(d.themeSet);
  if (d.view) return go(d.view);
  if (t.matches('a[data-open-camp], button[data-open-camp]')) { e.preventDefault(); return verCampana(d.openCamp); }
  if (t.matches('a[data-open-ev], button[data-open-ev]')) { e.preventDefault(); return verEvento(d.openEv); }
  if (d.day) return abrirDia(d.day);
  if (d.cal) {
    if (d.cal === 'hoy') { const n = new Date(); S.cal.anio = n.getFullYear(); S.cal.mes = n.getMonth() + 1; }
    else { let m = S.cal.mes + Number(d.cal), y = S.cal.anio; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } S.cal.mes = m; S.cal.anio = y; }
    if (S.cal.anio !== Number(S.f.anio)) { S.f.anio = S.cal.anio; S.f.mes = 'Todos'; renderDashboard(); }
    else renderCalendario();
    return;
  }
  if (d.close !== undefined) return closeDrawer();
  if (d.lb) return lightbox(d.lb, d.name);
  if (d.lbClose !== undefined) return $('#lightbox').close();

  if (d.newCamp !== undefined) return abrirFormCampana(null, d.newCamp || '');
  if (d.editCamp) return abrirFormCampana(d.editCamp);
  if (d.delCamp) return eliminarCampana(d.delCamp);
  if (d.newEv !== undefined) return abrirFormEvento(null, d.newEv || '');
  if (d.editEv) return abrirFormEvento(d.editEv);
  if (d.delEv) return eliminarEvento(d.delEv);

  // Formulario
  if (d.cancel !== undefined) return cerrarModal(true);
  if (d.saveCamp !== undefined) return guardarCampana();
  if (d.saveEv !== undefined) return guardarEvento();
  if (d.addVeh !== undefined) { F.vehiculos.push({ id: uid(), nombre_vehiculo: '', unidades_vendidas: 1, vendido_por_ads: 'No', tipo_cliente: S.cat.tipo_cliente[0] || '' }); renderVehiculos(); $$('[data-vk="nombre_vehiculo"]', $('#vehBox')).pop()?.focus(); return; }
  if (d.rmVeh) { F.vehiculos.splice(Number(d.rmVeh), 1); return renderVehiculos(); }
  if (d.addPieza) {
    F.piezas.push({ id: uid(), tipo: d.addPieza, imagenes: [] });
    activeDrop = F.piezas.length - 1; renderPiezas();
    $(`[data-drop="${activeDrop}"]`)?.focus();
    return;
  }
  if (d.rmPieza) {
    const p = F.piezas[Number(d.rmPieza)];
    if (p.imagenes.length && !confirm('¿Quitar esta pieza y sus imágenes?')) return;
    F.piezas.splice(Number(d.rmPieza), 1); activeDrop = null; return renderPiezas();
  }
  if (d.mvPieza) { const i = Number(d.mvPieza); [F.piezas[i - 1], F.piezas[i]] = [F.piezas[i], F.piezas[i - 1]]; return renderPiezas(); }
  if (d.rmImg) { e.stopPropagation(); const [pi, ii] = d.rmImg.split(':').map(Number); F.piezas[pi].imagenes.splice(ii, 1); return renderPiezas(); }
  if (d.rmEvimg) { e.stopPropagation(); FE.imagenes.splice(Number(d.rmEvimg), 1); return renderEvImgs(); }
  if (d.pick !== undefined) { e.stopPropagation(); return elegirArchivos(destinoDeDrop(t.closest('[data-drop]'))); }
  if (d.drop !== undefined) { activeDrop = d.drop === 'ev' ? 'ev' : Number(d.drop); $$('.drop').forEach(x => x.classList.toggle('active', x === t)); t.focus(); return; }

  // Acciones generales
  const a = d.act;
  if (!a) return;
  if (a === 'guardar-carpeta') return guardarEnCarpeta();
  if (a === 'respaldar-ya') return (soportaCarpeta() ? guardarEnCarpeta() : descargarRespaldo());
  if (a === 'elegir-carpeta') return elegirCarpeta();
  if (a === 'descargar') return descargarRespaldo();
  if (a === 'excel') return exportarExcel();
  if (a === 'importar-fusionar') return pedirZip('fusionar');
  if (a === 'importar-reemplazar') return pedirZip('reemplazar');
  if (a === 'guardar-cat') return guardarCatalogos();
  if (a === 'add-conc') { $('#tConc tbody').insertAdjacentHTML('beforeend', concRow({ nombre: '', abrev: '', sufijo: '', color: '#5A6672' })); return; }
  if (a === 'add-dep') { $('#tDep tbody').insertAdjacentHTML('beforeend', depRow({ codigo: '', nombre: '' })); return; }
  if (a === 'rm-row') { t.closest('tr').remove(); return; }
  if (a === 'info-edit') { S.infoEdit = true; return renderInfo(); }
  if (a === 'info-cancel') { S.infoEdit = false; return renderInfo(); }
  if (a === 'info-save') return guardarInfo();
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.f) {
    const k = t.dataset.f;
    if (k.startsWith('l.')) { S.lista[k.slice(2)] = t.value; return renderCampanas(); }
    S.f[k] = t.value;
    if (k === 'anio' || k === 'mes') {
      S.cal.anio = Number(S.f.anio);
      if (S.f.mes !== 'Todos') S.cal.mes = Number(S.f.mes);
    }
    return renderDashboard();
  }
  if (t.dataset.chk === 'departamentos') return actualizarGrupos();
  if (t.dataset.piezaTipo !== undefined) {
    const p = F.piezas[Number(t.dataset.piezaTipo)];
    p.tipo = t.value;
    const max = tipoPieza(p.tipo).max;
    if (p.imagenes.length > max) { toast(`${tipoPieza(p.tipo).l} admite solo ${max} imagen; se conservó la primera.`); p.imagenes = p.imagenes.slice(0, max); }
    return renderPiezas();
  }
  if (t.dataset.veh !== undefined) F.vehiculos[Number(t.dataset.veh)][t.dataset.vk] = t.value;
  if (F && t.closest('#modal') && ['concesionario', 'fecha_lanzamiento', 'nombre_campana', 'identificador_campana'].includes(t.dataset.k)) renderPiezas();
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.f === 'l.q') {
    S.lista.q = t.value; const pos = t.selectionStart;
    renderCampanas();
    const n = $('[data-f="l.q"]'); n.focus(); n.setSelectionRange(pos, pos);
    return;
  }
  if (t.dataset.veh !== undefined) F.vehiculos[Number(t.dataset.veh)][t.dataset.vk] = t.value;
  if (t.dataset.k === 'importe_gastado_usd' || t.dataset.k === 'conversaciones_obtenidas') actualizarCosto();
});

document.addEventListener('focusin', e => {
  const z = e.target.closest?.('[data-drop]');
  if (z) { activeDrop = z.dataset.drop === 'ev' ? 'ev' : Number(z.dataset.drop); $$('.drop').forEach(x => x.classList.toggle('active', x === z)); }
});

document.addEventListener('paste', e => {
  if (!$('#modal').open) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
  if (!files.length) return;
  if (activeDrop == null) {
    if (!e.target.matches('input, textarea')) toast('Haz clic en el recuadro de una pieza antes de pegar la imagen.');
    return;
  }
  e.preventDefault();
  agregarImagenes(files, activeDrop === 'ev' ? { kind: 'ev' } : { kind: 'camp', idx: activeDrop });
});
document.addEventListener('dragover', e => { if (e.target.closest?.('[data-drop]')) e.preventDefault(); });
document.addEventListener('drop', e => {
  const z = e.target.closest?.('[data-drop]');
  if (!z) return;
  e.preventDefault();
  if (e.dataTransfer.files.length) agregarImagenes(e.dataTransfer.files, destinoDeDrop(z));
});

$('#modal').addEventListener('cancel', e => { e.preventDefault(); cerrarModal(true); });
$('#lightbox').addEventListener('click', e => { if (e.target === $('#lightbox')) $('#lightbox').close(); });
$('#drawerBackdrop').addEventListener('click', closeDrawer);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#drawer').hidden && !$('#modal').open && !$('#lightbox').open) closeDrawer();
});

/* ============================================================
   Inicio
   ============================================================ */
(async function init() {
  try {
    await DB.open();
  } catch (e) {
    $('#view').innerHTML = `<div class="panel"><h1>No se puede abrir el almacenamiento</h1><p>Este navegador no permite guardar datos en esta página (${esc(e.message)}). Usa Chrome o Edge y no abras el sistema en una ventana privada.</p></div>`;
    return;
  }
  try { await navigator.storage?.persist?.(); } catch { }
  await cargarTodo();
  try { dirHandle = await kvGet('dirHandle', null); } catch { dirHandle = null; }
  renderThemeToggle();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', renderThemeToggle);
  renderBackupStatus();
  go('dashboard');
})();
