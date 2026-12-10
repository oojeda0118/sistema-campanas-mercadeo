'use strict';
/* ============================================================
   Sistema de campañas Meta Ads · Mercadeo
   Todo se guarda en el navegador (IndexedDB). Los respaldos se
   exportan como .zip (datos + fotos) o como Excel (solo datos).
   ============================================================ */

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const ANIO_INICIO = 2027;

// Datos de versiones anteriores: tipo de pieza → formato
const PIEZA_A_FORMATO = { IMAGEN: 'Post estático', CARRUSEL: 'Carrusel', VIDEO: 'Reel', VIDEOS: 'Secuencia de formatos' };
const MAX_IMGS_FORMATO = 20;

// Estado de la información enviada por el asesor o gerente
const ESTADOS_INFO = [
  { v: 'completa', l: 'Completa', largo: 'Información completa', c: '#2FB56E' },
  { v: 'parcial', l: 'Parcial', largo: 'Información parcial', c: '#E9B416' },
  { v: 'no', l: 'No recibida', largo: 'Información no recibida', c: '#E0533F' },
];
const SIN_INFO = { v: '', l: 'Sin registrar', largo: 'Información sin registrar', c: '#B8BDC3' };
const estInfo = x => ESTADOS_INFO.find(e => e.v === (x?.info_estado || '')) || SIN_INFO;
const infoDot = x => `<i class="info-dot" style="background:${estInfo(x).c}" title="${estInfo(x).largo}"></i>`;
function infoBadge(x) {
  const e = estInfo(x);
  return `<span class="info-badge" style="--ic:${e.c}"><i></i>${e.largo}${x.info_responsable ? ` · ${esc(x.info_responsable)}` : ''}</span>`;
}
// Conteo de estados sobre una lista de campañas y eventos
function conteoInfo(items) {
  const r = { completa: 0, parcial: 0, no: 0, '': 0, total: items.length };
  for (const x of items) r[estInfo(x).v]++;
  r.registrados = r.completa + r.parcial + r.no;
  r.pct = r.registrados ? r.completa / r.registrados : null;
  return r;
}
function responsablesInfo(items) {
  const g = {};
  for (const x of items) {
    const k = (x.info_responsable || '').trim() || 'Sin responsable';
    g[k] ||= { completa: 0, parcial: 0, no: 0, '': 0, n: 0 };
    g[k][estInfo(x).v]++; g[k].n++;
  }
  return Object.entries(g).map(([nombre, x]) => ({ nombre, ...x, pct: (x.completa + x.parcial + x.no) ? x.completa / (x.completa + x.parcial + x.no) : null }))
    .sort((a, b) => (b.no + b.parcial) - (a.no + a.parcial) || b.n - a.n);
}
const respTxt = r => r.detalle ? `${r.nombre} (${r.detalle})` : r.nombre;
function parseResp(t) {
  const m = String(t || '').trim().match(/^(.*?)\s*\((.*)\)\s*$/);
  return m && m[1] ? { nombre: m[1].trim(), detalle: m[2].trim() } : { nombre: String(t || '').trim(), detalle: '' };
}
function historialResponsables() {
  return (S.cat.responsables || []).map(respTxt).sort((a, b) => a.localeCompare(b, 'es'));
}
// Agrega al catálogo los nombres usados en registros que todavía no están (datos antiguos o importados)
async function sincronizarResponsables() {
  S.cat.responsables ||= [];
  const hay = new Set(S.cat.responsables.map(respTxt));
  let cambio = false;
  for (const x of [...S.campanas, ...S.eventos]) {
    const n = (x.info_responsable || '').trim();
    if (n && !hay.has(n)) { S.cat.responsables.push(parseResp(n)); hay.add(n); cambio = true; }
  }
  if (cambio) await kvSet('catalogos', S.cat);
}
const usosResp = n => [...S.campanas, ...S.eventos].filter(x => (x.info_responsable || '') === n).length;
// Grupos de nombres que parecen la misma persona (mismo nombre, distinto cargo o escritura)
function posiblesDuplicados() {
  const g = {};
  for (const r of S.cat.responsables || []) (g[claveTexto(r.nombre)] ||= []).push(r);
  return Object.values(g).filter(x => x.length > 1);
}
function canonResponsable(t) {
  const k = claveTexto(t); if (!k) return '';
  return historialResponsables().find(v => claveTexto(v) === k) || String(t).trim().replace(/\s+/g, ' ');
}
const tituloItem = x => x.nombre_campana ?? x.nombre_evento;

// Categorías de lo vendido en una campaña (fijas, para no llenar el sistema de catálogos)
const CATEGORIAS_VENTA = [
  { v: 'Vehículo nuevo', pl: 'Vehículos nuevos', dep: 'VEN', veh: true, ph: 'Modelo, ej.: Hilux 4.0' },
  { v: 'Vehículo usado', pl: 'Vehículos usados', dep: 'VEU', veh: true, usado: true, ph: 'Modelo + año, ej.: 4Runner 2019' },
  { v: 'Repuesto', pl: 'Repuestos vendidos', dep: 'REP', ph: 'Ej.: Kit de mantenimiento' },
  { v: 'Accesorio', pl: 'Accesorios vendidos', dep: 'ACC', ph: 'Ej.: Barras para Hilux' },
  { v: 'Servicio', pl: 'Servicios vendidos', dep: 'SER', ph: 'Ej.: Cambio de aceite' },
  { v: 'Latonería y pintura', pl: 'Trabajos de latonería y pintura', dep: 'LAT', ph: 'Ej.: Pintura general' },
  { v: 'Otro', pl: 'Otras ventas', dep: 'T100', ph: 'Descripción breve' },
];
const catVenta = v => CATEGORIAS_VENTA.find(c => c.v === v) || CATEGORIAS_VENTA[CATEGORIAS_VENTA.length - 1];
const esVehiculo = v => !!catVenta(v.categoria).veh;

// Qué secciones del formulario aparecen según el departamento
const GRUPOS = {
  vehiculos: ['VEN', 'VEU'],
  servicio: ['SER'],
  lat: ['LAT'],
  repuestos: ['REP', 'ACC'],
  t100: ['T100'],
};

const DEFAULT_CATALOGOS = {
  concesionarios: [
    { nombre: 'Toyopuerto', abrev: 'TP', sufijo: '0095', color: '#5B8DEF' },
    { nombre: 'Toyoandina', abrev: 'TA', sufijo: '0375', color: '#3DB489' },
    { nombre: 'Panamericana', abrev: 'PA', sufijo: '0399', color: '#E2679A' },
    { nombre: 'Datoca', abrev: 'DA', sufijo: '0638', color: '#8E6FE3', latoneria: true },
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
  formatos: ['Post estático', 'Reel', 'Carrusel', 'Historia', 'Secuencia de formatos'],
  tipo_cliente: ['Nuevo', 'Viejo', 'No se'],
  responsables: [],
  precios: {},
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
  { k: 'bpu_obtenidos', n: 'BPU obtenidos', d: 'Latonería y pintura (solo concesionarios con LAT).' },
  { k: 'bpu_obtenidos_ads', n: 'BPU obtenidos por Ads', d: '' },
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
  f: { rango: { preset: 'anio', desde: '', hasta: '' }, conc: 'Todos', dep: 'Todos' },
  cal: { anio: null, mes: null },
  lista: { rango: { preset: 'todo', desde: '', hasta: '' }, conc: 'Todos', dep: 'Todos', info: 'Todos', q: '' },
  listaEv: { rango: { preset: 'todo', desde: '', hasta: '' }, conc: 'Todos', info: 'Todos', q: '' },
  infoEdit: false,
  metas: {},     // { 2027: { Datoca: { nuevos: 25, usados: 25 } } }
  reportes: {},  // { '2027-07_2027-08': { Datoca: { resumen, contenido, diseno, feed: [ids], updatedAt } } }
  rep: null,     // filtros y página del reporte
};

/* ---------------- Rango de fechas (estilo Ads Manager) ---------------- */
const PRESETS = [
  ['todo', 'Todas las fechas'], ['hoy', 'Hoy'], ['ayer', 'Ayer'], ['ult7', 'Últimos 7 días'], ['ult14', 'Últimos 14 días'],
  ['ult28', 'Últimos 28 días'], ['ult30', 'Últimos 30 días'], ['semana', 'Esta semana'], ['semana_ant', 'La semana pasada'],
  ['mes', 'Este mes'], ['mes_ant', 'El mes pasado'], ['trim', 'Este trimestre'], ['trim_ant', 'El trimestre pasado'],
  ['anio', 'Este año'], ['anio_ant', 'El año pasado'], ['personalizado', 'Personalizado'],
];
const presetLbl = p => (PRESETS.find(x => x[0] === p) || PRESETS[PRESETS.length - 1])[1];
function rangoPreset(p) {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), d = n.getDate();
  const D = (yy, mm, dd) => toIso(new Date(yy, mm, dd));
  const dow = (n.getDay() + 6) % 7;
  const q = Math.floor(m / 3);
  switch (p) {
    case 'hoy': return { desde: D(y, m, d), hasta: D(y, m, d) };
    case 'ayer': return { desde: D(y, m, d - 1), hasta: D(y, m, d - 1) };
    case 'ult7': return { desde: D(y, m, d - 6), hasta: D(y, m, d) };
    case 'ult14': return { desde: D(y, m, d - 13), hasta: D(y, m, d) };
    case 'ult28': return { desde: D(y, m, d - 27), hasta: D(y, m, d) };
    case 'ult30': return { desde: D(y, m, d - 29), hasta: D(y, m, d) };
    case 'semana': return { desde: D(y, m, d - dow), hasta: D(y, m, d - dow + 6) };
    case 'semana_ant': return { desde: D(y, m, d - dow - 7), hasta: D(y, m, d - dow - 1) };
    case 'mes': return { desde: D(y, m, 1), hasta: D(y, m + 1, 0) };
    case 'mes_ant': return { desde: D(y, m - 1, 1), hasta: D(y, m, 0) };
    case 'trim': return { desde: D(y, q * 3, 1), hasta: D(y, q * 3 + 3, 0) };
    case 'trim_ant': return { desde: D(y, q * 3 - 3, 1), hasta: D(y, q * 3, 0) };
    case 'anio': return { desde: D(y, 0, 1), hasta: D(y, 11, 31) };
    case 'anio_ant': return { desde: D(y - 1, 0, 1), hasta: D(y - 1, 11, 31) };
    default: return { desde: '', hasta: '' };
  }
}
// Los rangos con nombre (Este mes, Este año…) se recalculan cada día; los personalizados se guardan tal cual
function normRango(r) {
  if (!r || !r.preset) return { preset: 'todo', desde: '', hasta: '' };
  if (r.preset === 'personalizado') return { preset: 'personalizado', desde: r.desde || '', hasta: r.hasta || r.desde || '' };
  return { preset: r.preset, ...rangoPreset(r.preset) };
}
const fechaCorta = iso => iso ? parseIso(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '') : '';
function rangoTxt(r) {
  if (r.preset === 'todo' || !r.desde) return 'Todas las fechas';
  const f = r.desde === r.hasta ? fechaCorta(r.desde) : `${fechaCorta(r.desde)} – ${fechaCorta(r.hasta)}`;
  return r.preset === 'personalizado' ? f : `${presetLbl(r.preset)}: ${f}`;
}
const enRango = (iso, r) => !r || !r.desde ? true : (!!iso && iso >= r.desde && iso <= r.hasta);
function guardarRangos() {
  try { localStorage.setItem('rangos', JSON.stringify({ dash: S.f.rango, camp: S.lista.rango, ev: S.listaEv.rango })); } catch { }
}
function cargarRangos() {
  let g = {};
  try { g = JSON.parse(localStorage.getItem('rangos') || '{}'); } catch { }
  S.f.rango = normRango(g.dash || { preset: 'anio' });
  S.lista.rango = normRango(g.camp || { preset: 'todo' });
  S.listaEv.rango = normRango(g.ev || { preset: 'todo' });
}
const ICO_CAL = '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
function rangoBtn(key, r) {
  return `<label class="drp-label">Fechas<button type="button" class="drp-btn" data-drp="${key}" aria-haspopup="dialog">${ICO_CAL}<span>${esc(rangoTxt(r))}</span><svg class="drp-car" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5"/></svg></button></label>`;
}
let DRP = null;
function rangoDe(key) { return key === 'dash' ? S.f.rango : key === 'camp' ? S.lista.rango : S.listaEv.rango; }
function abrirRango(key, btn) {
  const r = rangoDe(key);
  const base = parseIso(r.desde || toIso(new Date()));
  DRP = { key, preset: r.preset, desde: r.desde, hasta: r.hasta, y: base.getFullYear(), m: base.getMonth(), picking: false, btn };
  renderRangoPop();
}
function cerrarRango() { DRP = null; $('#drpPop')?.remove(); }
function mesGrid(y, m) {
  const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
  const pad0 = (first.getDay() + 6) % 7;
  const hoy = todayIso();
  let cells = '';
  for (let i = 0; i < pad0; i++) cells += '<span></span>';
  for (let d = 1; d <= last.getDate(); d++) {
    const iso = toIso(new Date(y, m, d));
    const ini = iso === DRP.desde, fin = iso === DRP.hasta;
    const dentro = DRP.desde && DRP.hasta && iso > DRP.desde && iso < DRP.hasta;
    cells += `<button type="button" class="drp-d ${ini ? 'ini' : ''} ${fin ? 'fin' : ''} ${dentro ? 'in' : ''} ${iso === hoy ? 'hoy' : ''}" data-drp-day="${iso}">${d}</button>`;
  }
  return `<div class="drp-mes"><div class="drp-mes-h">${MESES[m].toLowerCase()} ${y}</div><div class="drp-dow">${DIAS.map(x => `<span>${x}</span>`).join('')}</div><div class="drp-grid">${cells}</div></div>`;
}
function renderRangoPop() {
  if (!DRP) return;
  let pop = $('#drpPop');
  if (!pop) { pop = document.createElement('div'); pop.id = 'drpPop'; pop.className = 'drp-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Elegir fechas'); document.body.appendChild(pop); }
  const m2 = DRP.m === 11 ? { y: DRP.y + 1, m: 0 } : { y: DRP.y, m: DRP.m + 1 };
  pop.innerHTML = `
    <div class="drp-presets">${PRESETS.map(([k, l]) => `<label class="drp-opt"><input type="radio" name="drpPreset" value="${k}" ${DRP.preset === k ? 'checked' : ''} data-drp-preset="${k}"><span>${l}</span></label>`).join('')}</div>
    <div class="drp-main">
      <div class="drp-cals"><button type="button" class="btn icon sm drp-nav" data-drp-mes="-1" aria-label="Meses anteriores">‹</button>${mesGrid(DRP.y, DRP.m)}${mesGrid(m2.y, m2.m)}<button type="button" class="btn icon sm drp-nav" data-drp-mes="1" aria-label="Meses siguientes">›</button></div>
      <div class="drp-inputs"><input type="date" class="inp" data-drp-in="desde" value="${DRP.desde || ''}" aria-label="Desde"><span>–</span><input type="date" class="inp" data-drp-in="hasta" value="${DRP.hasta || ''}" aria-label="Hasta"></div>
      <div class="drp-foot"><span class="hint">${DRP.picking ? 'Elige la fecha final.' : 'Se filtra por la fecha de lanzamiento de la campaña o de inicio del evento.'}</span>
        <div class="btn-row"><button type="button" class="btn sm" data-drp-cancel>Cancelar</button><button type="button" class="btn sm primary" data-drp-ok>Actualizar</button></div></div>
    </div>`;
  const b = DRP.btn?.isConnected ? DRP.btn : $(`[data-drp="${DRP.key}"]`);
  const r = b ? b.getBoundingClientRect() : { left: 16, bottom: 80 };
  const w = pop.offsetWidth;
  pop.style.top = `${Math.min(r.bottom + 8, innerHeight - pop.offsetHeight - 12)}px`;
  pop.style.left = `${Math.max(12, Math.min(r.left, innerWidth - w - 12))}px`;
}
function aplicarRango() {
  const r = DRP.preset === 'personalizado' ? { preset: 'personalizado', desde: DRP.desde, hasta: DRP.hasta || DRP.desde } : normRango({ preset: DRP.preset });
  if (r.preset === 'personalizado' && !r.desde) { toast('Elige al menos una fecha.', 'error'); return; }
  const key = DRP.key;
  if (key === 'dash') { S.f.rango = r; S.cal.anio = null; }
  else if (key === 'camp') S.lista.rango = r;
  else S.listaEv.rango = r;
  guardarRangos(); cerrarRango();
  if (key === 'dash') renderDashboard(); else if (key === 'camp') renderCampanas(); else renderEventos();
}
// Años que cubre el rango (para las gráficas por mes); con "Todas las fechas", los años con datos
function aniosRango(r) {
  if (r.desde) { const a = Number(r.desde.slice(0, 4)), b = Number(r.hasta.slice(0, 4)); return Array.from({ length: Math.min(b - a + 1, 4) }, (_, i) => a + i); }
  const ys = [...new Set(S.campanas.map(anioDe).filter(Boolean))].sort();
  return ys.length ? ys.slice(-4) : [new Date().getFullYear()];
}
const anioRef = r => r.hasta ? Number(r.hasta.slice(0, 4)) : new Date().getFullYear();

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
const unidades = c => sum((c.ventas || []).filter(esVehiculo), v => v.cantidad);
const unidadesAds = c => sum((c.ventas || []).filter(v => esVehiculo(v) && v.vendido_por_ads === 'Si'), v => v.cantidad);
const ingresos = c => sum(c.ventas || [], v => v.monto);
const ingresosAds = c => sum((c.ventas || []).filter(v => v.vendido_por_ads === 'Si'), v => v.monto);
const tieneMontos = c => (c.ventas || []).some(v => v.monto != null);
const roas = (ing, inv) => (inv > 0 && ing > 0) ? ing / inv : null;
// ROAS = ingresos de las ventas marcadas "por Ads" ÷ inversión
const roasCamp = c => roas(ingresosAds(c), c.importe_gastado_usd);
const tieneMontosAds = c => (c.ventas || []).some(v => v.vendido_por_ads === 'Si' && v.monto != null);

/* ---------- Precios de vehículos (catálogo por año y concesionario) ---------- */
// S.cat.precios = { "2027": { "Hilux 4x4": { "Toyopuerto": 45000, ... } } }
function precioVehiculo(modelo, conc, anio) {
  const P = S.cat.precios || {}, k = claveTexto(modelo || '');
  if (!k || !conc) return null;
  const anios = Object.keys(P).map(Number).filter(a => a <= anio).sort((a, b) => b - a);
  for (const a of anios) {
    const m = Object.keys(P[a] || {}).find(x => claveTexto(x) === k);
    const v = m ? P[a][m]?.[conc] : null;
    if (v != null && v !== '') return { precio: Number(v), anio: a };
  }
  return null;
}
function anioForm() {
  const f = $('[data-k="fecha_lanzamiento"]', $('#modal'))?.value;
  return f ? Number(f.slice(0, 4)) : new Date().getFullYear();
}
function precioSugerido(v) {
  if (v.categoria !== 'Vehículo nuevo' || v.vendido_por_ads !== 'Si') return null;
  return precioVehiculo(v.descripcion, concForm(), anioForm());
}
// Completa el monto con el precio de catálogo, salvo que se haya escrito a mano
function sugerirMonto(v) {
  if (v.monto_manual) return;
  const p = precioSugerido(v);
  const cant = Number(v.cantidad) || 1;
  if (p) v.monto = String(Math.round(p.precio * cant * 100) / 100);
  else if (v.monto_auto) v.monto = '';
  v.monto_auto = !!p;
}
const fmtRoas = v => v == null ? '—' : v >= 100 ? '$' + Math.round(v).toLocaleString('en-US') : usd(v);
const cantCategoria = (c, cat) => sum((c.ventas || []).filter(v => v.categoria === cat), v => v.cantidad);
const concInfo = nombre => S.cat.concesionarios.find(c => c.nombre === nombre) || { nombre, abrev: nombre?.slice(0, 2).toUpperCase(), sufijo: '', color: '#5A6672', latoneria: false };
const tieneLat = nombre => !!concInfo(nombre).latoneria;
const colorConc = nombre => concInfo(nombre).color || '#5A6672';

/* ---------------- Formatos del anuncio ---------------- */
function normalizarCampana(c) {
  if (!c) return c;
  if (!Array.isArray(c.principal)) c.principal = [];
  if (!Array.isArray(c.anuncios)) {
    c.anuncios = (c.piezas || []).map(p => ({ id: p.id || uid(), nombre: '', formato: PIEZA_A_FORMATO[p.tipo] || 'Post estático', imagenes: p.imagenes || [], inversion: null, conversaciones: null }));
  }
  delete c.piezas;
  if (!Array.isArray(c.ventas)) {
    const usado = (c.departamentos || []).includes('VEU') && !(c.departamentos || []).includes('VEN');
    c.ventas = (c.vehiculos || []).map(v => ({ id: v.id || uid(), categoria: usado ? 'Vehículo usado' : 'Vehículo nuevo', descripcion: v.nombre_vehiculo || '', cantidad: v.unidades_vendidas, vendido_por_ads: v.vendido_por_ads || 'No', tipo_cliente: v.tipo_cliente || '' }));
  }
  delete c.vehiculos;
  // Campañas solo de latonería guardadas antes de separar CPU (servicio) y BPU (latonería)
  const ds = c.departamentos || [];
  if (ds.includes('LAT') && !ds.includes('SER') && c.bpu_obtenidos == null && c.cpu_obtenidos != null) {
    c.bpu_obtenidos = c.cpu_obtenidos; c.bpu_obtenidos_ads = c.cpu_obtenidos_ads ?? null; c.cpu_obtenidos = null; c.cpu_obtenidos_ads = null;
  }
  return c;
}
const costoAnuncio = a => (a.conversaciones > 0 && a.inversion != null && !isNaN(a.inversion)) ? a.inversion / a.conversaciones : null;
const nombreAnuncio = (a, i) => a.nombre || `${a.formato || 'Formato'} ${i + 1}`;
// Mejor formato: el que generó más conversaciones (si empatan, el de menor costo).
// Menor costo: el de menor costo por conversación, si no es el mismo.
function rankingAnuncios(c) {
  const cand = (c.anuncios || []).map((a, i) => ({ a, i, cv: Number(a.conversaciones) || 0, cpc: costoAnuncio(a) })).filter(x => x.cv > 0);
  if (cand.length < 2) return { mejor: null, barato: null };
  const mejor = [...cand].sort((x, y) => y.cv - x.cv || (x.cpc ?? 1e9) - (y.cpc ?? 1e9))[0].i;
  const conCosto = cand.filter(x => x.cpc != null);
  let barato = conCosto.length ? [...conCosto].sort((x, y) => x.cpc - y.cpc || y.cv - x.cv)[0].i : null;
  if (barato === mejor) barato = null;
  return { mejor, barato };
}
const enGrupo = (deps, g) => (deps || []).some(d => GRUPOS[g].includes(d));

function resumenVentas(c) {
  return (c.ventas || []).map(v => `${v.categoria} · ${v.descripcion}: ${v.cantidad}${v.monto != null ? ' · ' + usd(v.monto) : ''} | Ads: ${v.vendido_por_ads} | Cliente: ${v.tipo_cliente}`).join(' ; ');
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

function baseNombreCampana(c) {
  const ym = c.fecha_lanzamiento ? c.fecha_lanzamiento.slice(0, 7) : 'SIN-FECHA';
  const deps = (c.departamentos || []).map(d => slug(d, 6)).join('-') || 'SIN-DEP';
  const id = String(c.identificador_campana || '').replace(/\D/g, '') || 'SIN-ID';
  return `${abrevDe(c.concesionario)}_${ym}_${deps}_${slug(c.nombre_campana)}_${id}`;
}
// donde: 'p' (imagen principal) o el índice del formato
function nombreFotoCampana(c, donde, imgIdx = 0) {
  if (donde === 'p') return `${baseNombreCampana(c)}_PRINCIPAL.jpg`;
  const a = c.anuncios[donde];
  return `${baseNombreCampana(c)}_${slug(a.formato || 'FORMATO', 20)}-${pad(donde + 1)}_${pad(imgIdx + 1)}.jpg`;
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
const idsImagenesCampana = c => [...(c.principal || []), ...(c.anuncios || []).flatMap(a => a.imagenes || [])];
const idsImagenesEvento = e => e.imagenes || [];

/* ---------------- Persistencia ---------------- */
async function marcarCambio() {
  S.meta.cambios = (S.meta.cambios || 0) + 1;
  await kvSet('meta', S.meta);
  renderBackupStatus();
}
async function cargarTodo() {
  S.campanas = (await DB.all('campanas')).map(normalizarCampana);
  S.eventos = await DB.all('eventos');
  S.cat = Object.assign(structuredClone(DEFAULT_CATALOGOS), await kvGet('catalogos', {}));
  S.info = Object.assign(structuredClone(DEFAULT_INFO), await kvGet('info', {}));
  S.metas = await kvGet('metas', {});
  S.reportes = await kvGet('reportes', {});
  S.recursos = Object.assign({ items: [], anios: [], borrados: {} }, await kvGet('recursos', {}));
  await sincronizarResponsables();
  S.meta = Object.assign({ ultimoRespaldo: null, cambios: 0 }, await kvGet('meta', {}));
  // Migraciones de catálogo que se aplican una sola vez
  const mig = await kvGet('migraciones', {});
  if (!mig.formatoHistoria) {
    if (!S.cat.formatos.includes('Historia')) {
      const i = S.cat.formatos.indexOf('Secuencia de formatos');
      S.cat.formatos.splice(i >= 0 ? i : S.cat.formatos.length, 0, 'Historia');
      await kvSet('catalogos', S.cat);
    }
    mig.formatoHistoria = true;
    await kvSet('migraciones', mig);
  }
  if (!mig.latoneriaDatoca) {
    S.cat.concesionarios.forEach(c => { if (c.latoneria === undefined) c.latoneria = c.nombre === 'Datoca'; });
    await kvSet('catalogos', S.cat);
    mig.latoneriaDatoca = true;
    await kvSet('migraciones', mig);
  }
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
  if (S.view === 'dashboard') renderDashboard();
}


/* ============================================================
   Recursos: enlaces de uso frecuente
   ============================================================ */
const REC_COLORES = [['lav', 'Lavanda'], ['cel', 'Celeste'], ['men', 'Menta'], ['dur', 'Durazno'], ['ros', 'Rosa'], ['gri', 'Gris']];
let RF = null, RDRAG = null;
const recItems = () => S.recursos.items;
function recAnios() {
  const set = new Set([...S.recursos.anios, ...recItems().filter(r => r.anio).map(r => r.anio), Math.max(ANIO_INICIO, new Date().getFullYear())]);
  return [...set].sort((a, b) => b - a);
}
function normUrl(u) {
  u = String(u || '').trim();
  if (!u) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
  return /^https?:\/\//i.test(u) ? u : null;
}
function tipoLink(u) {
  const x = (u || '').toLowerCase();
  if (!x) return { k: 'none', l: 'Falta el enlace' };
  if (x.includes('drive.google.com/drive') || x.includes('/folders/')) return { k: 'folder', l: 'Carpeta de Drive' };
  if (x.includes('docs.google.com/document')) return { k: 'doc', l: 'Documento de Google' };
  if (x.includes('docs.google.com/spreadsheets')) return { k: 'sheet', l: 'Hoja de cálculo' };
  if (x.includes('docs.google.com/presentation')) return { k: 'slides', l: 'Presentación' };
  if (x.includes('docs.google.com/forms') || x.includes('forms.gle')) return { k: 'form', l: 'Formulario' };
  if (/\.pdf(\?|#|$)/.test(x)) return { k: 'pdf', l: 'PDF' };
  if (x.includes('drive.google.com/file')) return { k: 'file', l: 'Archivo de Drive' };
  if (x.includes('canva.com')) return { k: 'design', l: 'Canva' };
  if (x.includes('figma.com')) return { k: 'design', l: 'Figma' };
  if (x.includes('youtube.com') || x.includes('youtu.be') || x.includes('vimeo.com')) return { k: 'video', l: 'Video' };
  if (x.includes('sharepoint.com') || x.includes('onedrive')) return { k: 'file', l: 'OneDrive / SharePoint' };
  if (x.includes('dropbox.com')) return { k: 'folder', l: 'Dropbox' };
  return { k: 'web', l: 'Página web' };
}
const REC_ICO = {
  folder: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  doc: '<path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M13.5 3.5V8h4.5M8.5 12h7M8.5 15h7M8.5 18h4"/>',
  sheet: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M4 9.5h16M4 14.5h16M10 9.5V20"/>',
  slides: '<rect x="3.5" y="5" width="17" height="11.5" rx="2"/><path d="M12 16.5V20M9 20h6"/>',
  form: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>',
  pdf: '<path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M13.5 3.5V8h4.5"/><path d="M8.5 16.5v-4h1.3a1.2 1.2 0 0 1 0 2.4H8.5"/>',
  file: '<path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M13.5 3.5V8h4.5"/>',
  design: '<circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="9.5" r="1.2"/><circle cx="14.5" cy="8.5" r="1.2"/><circle cx="16" cy="13" r="1.2"/><path d="M11 20.5a2 2 0 0 1 0-4h1.5"/>',
  video: '<rect x="3.5" y="5.5" width="17" height="13" rx="3"/><path d="m10.5 9.5 4 2.5-4 2.5z"/>',
  web: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 2.5 14.4 0 17M12 3.5c-2.5 2.6-2.5 14.4 0 17"/>',
  none: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/><path d="M4 4l16 16"/>',
};
const dominio = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
function recCard(r) {
  const t = tipoLink(r.url);
  const inner = `<span class="rc-ico"><svg viewBox="0 0 24 24">${REC_ICO[t.k]}</svg></span>
      <span class="rc-tipo">${esc(t.l)}</span>
      <span class="rc-tit">${esc(r.titulo)}</span>
      ${r.subtitulo ? `<span class="rc-sub">${esc(r.subtitulo)}</span>` : ''}
      <span class="rc-dom">${r.url ? esc(dominio(r.url)) + ' ↗' : 'Agrega el enlace con “Editar”'}</span>`;
  return `<div class="rc c-${r.color || 'gri'} ${r.url ? '' : 'sin-url'}" data-rc="${r.id}" draggable="true">
    ${r.url ? `<a class="rc-link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" draggable="false" title="Abrir: ${esc(r.titulo)}">${inner}</a>` : `<div class="rc-link">${inner}</div>`}
    <div class="rc-acc">
      ${r.url ? `<button class="btn icon sm" data-rc-copy="${r.id}" title="Copiar enlace" aria-label="Copiar enlace"><svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/></svg></button>` : ''}
      <button class="btn icon sm" data-rc-edit="${r.id}" title="Editar" aria-label="Editar"><svg viewBox="0 0 24 24"><path d="M4.5 19.5h4l10-10a2.8 2.8 0 0 0-4-4l-10 10z"/></svg></button>
      <button class="btn icon sm" data-rc-dup="${r.id}" title="Duplicar" aria-label="Duplicar"><svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M14 11.5v5M11.5 14h5M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/></svg></button>
    </div>
  </div>`;
}
// Tarjetas de una sección, agrupadas por su grupo libre (si lo tienen)
function recGrid(lista, anio) {
  const q = (S.recQ || '').trim().toLowerCase();
  const vis = lista.filter(r => !q || `${r.titulo} ${r.subtitulo || ''} ${r.grupo || ''} ${r.url || ''}`.toLowerCase().includes(q)).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
  const add = `<button class="rc-add" data-rc-new="${anio ?? ''}"><span>+</span>Agregar tarjeta</button>`;
  if (!vis.length) return q ? '<p class="muted small" style="margin:4px 0 0">Ninguna tarjeta coincide con la búsqueda.</p>' : `<div class="rc-grid" data-rc-zone="${anio ?? ''}" data-rc-grupo="">${add}</div>`;
  const grupos = [];
  for (const r of vis) { const g = (r.grupo || '').trim(); let x = grupos.find(y => y.g === g); if (!x) { x = { g, items: [] }; grupos.push(x); } x.items.push(r); }
  grupos.sort((a, b) => (a.g ? 1 : 0) - (b.g ? 1 : 0));
  return grupos.map((x, i) => `${x.g ? `<h3 class="rc-grupo">${esc(x.g)} <span>${x.items.length}</span></h3>` : ''}
    <div class="rc-grid" data-rc-zone="${anio ?? ''}" data-rc-grupo="${esc(x.g)}">${x.items.map(recCard).join('')}${i === grupos.length - 1 && !q ? add : ''}</div>`).join('');
}
function renderRecursos() {
  const anios = recAnios();
  if (!S.recAnio || !anios.includes(S.recAnio)) S.recAnio = anios.includes(new Date().getFullYear()) ? new Date().getFullYear() : anios[0];
  const fijos = recItems().filter(r => !r.anio), delAnio = recItems().filter(r => r.anio === S.recAnio);
  $('#view').innerHTML = `
  <div class="page-head"><div><h1>Recursos</h1><p class="lead">Enlaces que siempre tienen que usar: carpetas, manuales, logos, planes y documentos. Haz clic en una tarjeta para abrirla. Arrástralas para ordenarlas, incluso de una sección a otra.</p></div>
    <div class="btn-row"><input type="search" class="inp rc-q" data-rc-q value="${esc(S.recQ || '')}" placeholder="Buscar recurso…" aria-label="Buscar recurso"><button class="btn primary" data-rc-new="">Nueva tarjeta</button></div></div>
  <section class="panel rc-sec">
    <div class="rc-head"><div><h2>Siempre a mano</h2><p class="hint">Recursos que no cambian de un año a otro.</p></div></div>
    ${recGrid(fijos, null)}
  </section>
  <section class="panel rc-sec">
    <div class="rc-head"><div><h2>Recursos de ${S.recAnio}</h2><p class="hint">Documentos que se renuevan cada año.</p></div>
      <div class="btn-row">
        <div class="rc-anios" role="tablist" aria-label="Año">${anios.map(a => `<button role="tab" aria-selected="${a === S.recAnio}" class="${a === S.recAnio ? 'on' : ''}" data-rc-anio="${a}">${a} <span>${recItems().filter(r => r.anio === a).length}</span></button>`).join('')}
          <button data-rc-nuevo-anio title="Agregar año">+ Año</button></div>
        <button class="btn sm" data-rc-copiar>Copiar de otro año…</button>
      </div></div>
    ${recGrid(delAnio, S.recAnio)}
  </section>`;
}
async function guardarRecursos() { await kvSet('recursos', S.recursos); await marcarCambio(); }
function abrirFormRecurso(id, anio) {
  const r = id ? recItems().find(x => x.id === id) : { id: uid(), titulo: '', subtitulo: '', url: '', grupo: '', color: 'lav', anio: anio || null };
  RF = structuredClone(r);
  const grupos = [...new Set(recItems().map(x => (x.grupo || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const m = $('#modal'); m.dataset.kind = 'rec';
  m.innerHTML = `
  <div class="modal-head"><h2 style="margin:0">${id ? 'Editar tarjeta' : 'Nueva tarjeta'}</h2><button class="btn ghost" data-cancel>Cancelar</button></div>
  <div class="modal-body"><div id="formErrors"></div>
    <fieldset><legend>Contenido</legend><div class="fgrid">
      <label class="f wide"><span>Título</span><input class="inp" data-rcf="titulo" value="${esc(RF.titulo)}" placeholder="Ej.: Manual de marca Toyota"></label>
      <label class="f wide"><span>Subtítulo (opcional)</span><input class="inp" data-rcf="subtitulo" value="${esc(RF.subtitulo || '')}" placeholder="Ej.: Versión 2025 · colores, logos y tipografías"></label>
      <label class="f wide"><span>Enlace</span><input class="inp" data-rcf="url" value="${esc(RF.url || '')}" placeholder="Pega el enlace de Drive, Canva, una página…" inputmode="url"><span class="hint" data-rf-tipo>${RF.url ? esc(tipoLink(RF.url).l) : 'Puedes dejarlo vacío y agregarlo después.'}</span></label>
    </div></fieldset>
    <fieldset><legend>Organización</legend><div class="fgrid">
      <label class="f"><span>Sección</span><select class="inp" data-rcf="anio"><option value="">Siempre a mano</option>${recAnios().map(a => `<option value="${a}" ${RF.anio === a ? 'selected' : ''}>Recursos de ${a}</option>`).join('')}</select></label>
      <label class="f"><span>Grupo (opcional)</span><input class="inp" data-rcf="grupo" list="dlRecGrupo" value="${esc(RF.grupo || '')}" placeholder="Ej.: Manuales de marca"><datalist id="dlRecGrupo">${grupos.map(g => `<option value="${esc(g)}">`).join('')}</datalist><span class="hint">Las tarjetas con el mismo grupo se muestran juntas. Escribe uno nuevo o elige uno existente.</span></label>
      <div class="f wide"><span>Color</span><div class="rc-colores" role="radiogroup" aria-label="Color">${REC_COLORES.map(([k, l]) => `<button type="button" role="radio" aria-checked="${RF.color === k}" class="rc-color c-${k} ${RF.color === k ? 'on' : ''}" data-rf-color="${k}" title="${l}" aria-label="${l}"></button>`).join('')}</div></div>
    </div></fieldset>
  </div>
  <div class="modal-foot">${id ? `<button class="btn danger" data-rc-del="${id}">Eliminar tarjeta</button>` : '<span></span>'}<div class="btn-row"><button class="btn" data-cancel>Cancelar</button><button class="btn primary" data-rc-save>Guardar</button></div></div>`;
  m.showModal();
  $('[data-rcf="titulo"]', m).focus();
}
async function guardarFormRecurso() {
  const m = $('#modal'), v = k => $(`[data-rcf="${k}"]`, m).value.trim();
  const url = normUrl(v('url'));
  const err = [];
  if (!v('titulo')) err.push('Escribe un título.');
  if (url === null) err.push('El enlace debe ser una dirección web (https://…).');
  if (err.length) { $('#formErrors').innerHTML = `<ul class="err-list">${err.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`; return; }
  const anio = v('anio') ? Number(v('anio')) : null;
  const r = { ...RF, titulo: v('titulo'), subtitulo: v('subtitulo'), url, grupo: v('grupo').replace(/\s+/g, ' '), anio, updatedAt: nowIso() };
  const i = recItems().findIndex(x => x.id === r.id);
  if (i >= 0) { if (recItems()[i].anio !== anio || (recItems()[i].grupo || '') !== r.grupo) r.orden = maxOrden(); recItems()[i] = r; }
  else { r.orden = maxOrden(); recItems().push(r); }
  await guardarRecursos();
  cerrarModal(false); if (anio) S.recAnio = anio; renderRecursos();
  toast('Tarjeta guardada');
}
const maxOrden = () => Math.max(0, ...recItems().map(r => r.orden ?? 0)) + 1;
async function duplicarRecurso(id) {
  const r = recItems().find(x => x.id === id); if (!r) return;
  const i = recItems().indexOf(r);
  const c = { ...structuredClone(r), id: uid(), titulo: r.titulo + ' (copia)', updatedAt: nowIso(), orden: (r.orden ?? 0) + .5 };
  recItems().splice(i + 1, 0, c);
  renumerar(); await guardarRecursos(); renderRecursos();
  abrirFormRecurso(c.id);
}
function renumerar() { recItems().sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)).forEach((r, i) => r.orden = i + 1); }
async function eliminarRecurso(id) {
  const r = recItems().find(x => x.id === id); if (!r) return;
  if (!confirm(`¿Eliminar la tarjeta “${r.titulo}”?\n\nSolo se borra la tarjeta; el documento sigue en su lugar.`)) return;
  S.recursos.items = recItems().filter(x => x.id !== id);
  S.recursos.borrados = { ...(S.recursos.borrados || {}), [id]: nowIso() };
  await guardarRecursos(); cerrarModal(false); renderRecursos(); toast('Tarjeta eliminada');
}
function abrirCopiarAnio() {
  const destino = S.recAnio;
  const origenes = recAnios().filter(a => a !== destino && recItems().some(r => r.anio === a));
  const m = $('#modal'); m.dataset.kind = 'rec';
  if (!origenes.length) { toast('No hay otro año con tarjetas para copiar.', 'error'); return; }
  const lista = a => recItems().filter(r => r.anio === a).sort((x, y) => (x.orden ?? 0) - (y.orden ?? 0))
    .map(r => `<label class="rc-pick"><input type="checkbox" data-rc-pick="${r.id}" checked><span><b>${esc(r.titulo)}</b>${r.grupo ? ` <span class="tag">${esc(r.grupo)}</span>` : ''}${r.subtitulo ? `<br><span class="muted small">${esc(r.subtitulo)}</span>` : ''}</span></label>`).join('');
  m.innerHTML = `
  <div class="modal-head"><h2 style="margin:0">Copiar tarjetas a ${destino}</h2><button class="btn ghost" data-cancel>Cancelar</button></div>
  <div class="modal-body">
    <p class="hint" style="margin-top:0">Copia la estructura de otro año para no armarla de nuevo. En los títulos y subtítulos, el año de origen se cambia por ${destino}; por ejemplo, “Plan de mercadeo ${origenes[0]}” pasa a “Plan de mercadeo ${destino}”.</p>
    <div class="fgrid">
      <label class="f"><span>Copiar desde</span><select class="inp" data-rc-origen>${origenes.map(a => `<option>${a}</option>`).join('')}</select></label>
      <div class="f wide"><span>Enlaces</span><div class="rc-radio">
        <label><input type="radio" name="rcLinks" value="vacio" checked> Dejar los enlaces vacíos, para pegar los documentos del año nuevo</label>
        <label><input type="radio" name="rcLinks" value="mantener"> Mantener los mismos enlaces</label></div></div>
    </div>
    <div class="rc-picks" data-rc-picks>${lista(origenes[0])}</div>
  </div>
  <div class="modal-foot"><span class="hint">Las tarjetas sin enlace se marcan “Falta el enlace”.</span><div class="btn-row"><button class="btn" data-cancel>Cancelar</button><button class="btn primary" data-rc-copiar-ok>Copiar tarjetas</button></div></div>`;
  m._recLista = lista;
  m.showModal();
}
async function copiarAnio() {
  const m = $('#modal'), destino = S.recAnio, origen = Number($('[data-rc-origen]', m).value);
  const ids = $$('[data-rc-pick]', m).filter(x => x.checked).map(x => x.dataset.rcPick);
  if (!ids.length) { toast('Elige al menos una tarjeta.', 'error'); return; }
  const vaciar = $('input[name="rcLinks"]:checked', m).value === 'vacio';
  const cambia = t => String(t || '').split(String(origen)).join(String(destino));
  let o = maxOrden();
  for (const id of ids) {
    const r = recItems().find(x => x.id === id);
    recItems().push({ ...structuredClone(r), id: uid(), anio: destino, titulo: cambia(r.titulo), subtitulo: cambia(r.subtitulo), url: vaciar ? '' : r.url, orden: o++, updatedAt: nowIso() });
  }
  await guardarRecursos(); cerrarModal(false); renderRecursos();
  toast(`${ids.length} ${ids.length === 1 ? 'tarjeta copiada' : 'tarjetas copiadas'} a ${destino}`);
}
async function nuevoAnioRecursos() {
  const sig = Math.max(...recAnios()) + 1;
  const v = prompt('¿Qué año quieres agregar?', String(sig));
  if (v === null) return;
  const a = Number(String(v).trim());
  if (!Number.isInteger(a) || a < 2000 || a > 2100) { toast('Escribe un año válido, por ejemplo ' + sig + '.', 'error'); return; }
  if (!S.recursos.anios.includes(a)) S.recursos.anios.push(a);
  S.recAnio = a; await guardarRecursos(); renderRecursos();
}
// Arrastrar tarjetas: reordenar dentro de un grupo o moverlas a otro grupo o sección
document.addEventListener('dragstart', e => {
  const el = e.target.closest?.('.rc[draggable="true"]');
  if (!el) return;
  RDRAG = el; el.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  try { e.dataTransfer.setData('text/plain', el.dataset.rc); } catch { }
});
document.addEventListener('dragover', e => {
  if (!RDRAG) return;
  const zone = e.target.closest?.('[data-rc-zone]');
  if (!zone) return;
  e.preventDefault();
  const over = e.target.closest('.rc');
  if (over && over !== RDRAG) {
    const r = over.getBoundingClientRect();
    zone.insertBefore(RDRAG, e.clientX < r.left + r.width / 2 ? over : over.nextSibling);
  } else if (!over) {
    const add = $('.rc-add', zone);
    if (RDRAG.parentElement !== zone) zone.insertBefore(RDRAG, add);
  }
});
document.addEventListener('dragend', async () => {
  if (!RDRAG) return;
  const el = RDRAG; RDRAG = null; el.classList.remove('dragging');
  const zone = el.parentElement; if (!zone?.dataset) return;
  const r = recItems().find(x => x.id === el.dataset.rc); if (!r) return;
  const anio = zone.dataset.rcZone ? Number(zone.dataset.rcZone) : null;
  if (r.anio !== anio || (r.grupo || '') !== zone.dataset.rcGrupo) { r.anio = anio; r.grupo = zone.dataset.rcGrupo; r.updatedAt = nowIso(); }
  // Nuevo orden: el de la pantalla
  const orden = $$('[data-rc]', $('#view')).map(x => x.dataset.rc);
  recItems().forEach(x => { const i = orden.indexOf(x.id); if (i >= 0 && x.orden !== i + 1) { x.orden = i + 1; } });
  await guardarRecursos(); renderRecursos();
});

/* ============================================================
   Navegación
   ============================================================ */
function go(view) {
  cerrarRango();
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
  else if (v === 'recursos') renderRecursos();
  else if (v === 'reporte') renderReporte();
  hydrateImgs($('#view'));
}

/* ============================================================
   Dashboard
   ============================================================ */
function aniosDisponibles() {
  const set = new Set([ANIO_INICIO, new Date().getFullYear()]);
  S.campanas.forEach(c => anioDe(c) && set.add(anioDe(c)));
  S.eventos.forEach(e => e.fecha_inicio && set.add(Number(e.fecha_inicio.slice(0, 4))));
  return [...set].sort();
}
function filtrar(f, todoElAnio = false) {
  const anios = todoElAnio ? aniosRango(f.rango) : null;
  return S.campanas.filter(c =>
    (todoElAnio ? anios.includes(anioDe(c)) : enRango(c.fecha_lanzamiento, f.rango)) &&
    (f.conc === 'Todos' || c.concesionario === f.conc) &&
    (f.dep === 'Todos' || (c.departamentos || []).includes(f.dep)));
}
const opts = (list, sel, todos = true) =>
  (todos ? `<option ${sel === 'Todos' ? 'selected' : ''}>Todos</option>` : '') +
  list.map(o => { const v = typeof o === 'object' ? o.v : o; const l = typeof o === 'object' ? o.l : o; return `<option value="${esc(v)}" ${String(sel) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('');

function filtrosHtml(f, prefix) {
  return `<div class="filters">
    ${rangoBtn('dash', f.rango)}
    <label>Concesionario<select data-f="${prefix}conc">${opts(S.cat.concesionarios.map(c => c.nombre), f.conc)}</select></label>
    <label>Departamento<select data-f="${prefix}dep">${opts(S.cat.departamentos.map(d => d.codigo).filter(d => d !== 'LAT' || f.conc === 'Todos' || tieneLat(f.conc)), f.dep)}</select></label>
  </div>`;
}


const ICO = {
  camp: '<svg viewBox="0 0 24 24"><path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1z"/><path d="M16 8.5a5 5 0 0 1 0 7"/></svg>',
  usd: '<svg viewBox="0 0 24 24"><path d="M12 3.5v17M16 7.5c-.6-1.3-2-2-4-2-2.4 0-4 1.2-4 3s1.6 2.6 4 3.2 4 1.4 4 3.3-1.7 3-4 3c-2.1 0-3.6-.8-4.2-2.2"/></svg>',
  wallet: '<svg viewBox="0 0 24 24"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17v3"/><rect x="4" y="8" width="16" height="11" rx="3"/><circle cx="16" cy="13.5" r="1"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M5 18.5V7a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 19 7v6a2.5 2.5 0 0 1-2.5 2.5H8.5z"/><path d="M9 9.5h6M9 12.5h4"/></svg>',
  roas: '<svg viewBox="0 0 24 24"><path d="M4 17l5-5 3.5 3.5L20 8"/><path d="M14.5 8H20v5.5"/></svg>',
  tag: '<svg viewBox="0 0 24 24"><path d="M4 11.5V5a1 1 0 0 1 1-1h6.5L20 12.5 12.5 20z"/><circle cx="8.5" cy="8.5" r="1.3"/></svg>',
};
function meter(v, total) {
  if (!total) return '<div class="kpi-sub">Sin presupuesto cargado</div>';
  const p = v / total, on = Math.min(10, Math.round(p * 10));
  return `<div class="meter" style="margin-top:12px" title="${Math.round(p * 100)}% del presupuesto">${Array.from({ length: 10 }, (_, i) => `<i class="${i < on ? (p > 1 ? 'over' : 'on') : ''}"></i>`).join('')}</div>`;
}
/* ---------------- Metas anuales ---------------- */
// Unidades vendidas por Ads (vehículos nuevos o usados) desde enero hasta el mes indicado
function unidadesMeta(conc, anio, hastaMes, categoria) {
  return sum(S.campanas.filter(c => c.concesionario === conc && anioDe(c) === anio && mesDe(c) <= hastaMes),
    c => sum((c.ventas || []).filter(v => v.categoria === categoria && v.vendido_por_ads === 'Si'), v => v.cantidad));
}
const metaDe = (conc, anio) => (S.metas[anio] || {})[conc] || {};
function barraMeta(valor, meta, etiqueta) {
  const pct = meta ? Math.min(100, valor / meta * 100) : 0;
  return `<div class="meta-row"><span class="meta-lbl">${etiqueta}</span>
    <div class="meta-track" role="progressbar" aria-valuemin="0" aria-valuemax="${meta || 0}" aria-valuenow="${valor}"><div class="meta-fill ${meta && valor >= meta ? 'done' : ''}" style="width:${meta ? Math.max(pct, valor ? 3 : 0) : 0}%"></div></div>
    <span class="meta-val">${meta ? `<b>${int(valor)}</b> de ${int(meta)}` : `<b>${int(valor)}</b> · sin meta`}</span></div>`;
}
async function guardarMeta(anio, conc, campo, valor) {
  const n = parseNum(valor);
  if (n != null && (isNaN(n) || n < 0 || !Number.isInteger(n))) { toast('La meta debe ser un número entero, mayor o igual a 0.', 'error'); return false; }
  S.metas[anio] ||= {}; S.metas[anio][conc] ||= {};
  S.metas[anio][conc][campo] = n;
  await kvSet('metas', S.metas); await marcarCambio();
  return true;
}

/* ---------------- Diseño del dashboard (arrastrable, se guarda en este equipo) ---------------- */
const TIPOS_GRAFICA = { combo: 'Combinado', bar: 'Barras', hbar: 'Barras horizontales', line: 'Líneas', area: 'Área', doughnut: 'Dona', table: 'Tabla' };
const METRICAS = { inv: ['Inversión USD', usd], conv: ['Conversaciones', int], cpc: ['Costo por conversación', usd], uni: ['Unidades vendidas', int], ing: ['Ingresos aprox. USD', usd], roas: ['ROAS (por cada $1)', fmtRoas] };
const KPI_IDS = ['camp', 'inv', 'pres', 'conv', 'cpc', 'roas'];
const DASH_DEF = {
  order: ['kpis', 'metas', 'comunicacion', 'calendario', 'ch_inv_conv', 'ch_cpc', 'ch_conc', 'ch_formatos', 'ch_unidades', 'ch_dep', 'resumen', 'indicadores', 'porconc', 'campanas', 'eventos'],
  cols: 2,
  span: { kpis: 3, calendario: 3, porconc: 3, campanas: 3, eventos: 3 }, // 1, 2 o 3 (3 = ancho completo)
  hidden: [], collapsed: {},
  type: {}, metric: {}, kpis: KPI_IDS,
};
const W_TIPO = (id, L) => { const W = WIDGETS[id]; return W.types.includes(L.type[id]) ? L.type[id] : W.types[0]; };
function cargarDiseno() {
  let d = {};
  try { d = JSON.parse(localStorage.getItem('dashLayout') || '{}'); } catch { }
  const L = { ...structuredClone(DASH_DEF), ...d, span: { ...DASH_DEF.span, ...(d.span || {}) }, type: { ...(d.type || {}) }, metric: { ...(d.metric || {}) }, collapsed: { ...(d.collapsed || {}) } };
  // Diseños guardados con la versión anterior (media columna / ancho completo)
  if (d.size && !d.span) for (const [k, v] of Object.entries(d.size)) L.span[k] = v === 'full' ? 3 : 1;
  delete L.size;
  L.cols = [2, 3].includes(Number(L.cols)) ? Number(L.cols) : 2;
  L.hidden = (L.hidden || []).filter(id => DASH_DEF.order.includes(id));
  L.order = [...(L.order || []).filter(id => DASH_DEF.order.includes(id)), ...DASH_DEF.order.filter(id => !(L.order || []).includes(id))];
  L.kpis = [...(L.kpis || []).filter(id => KPI_IDS.includes(id)), ...KPI_IDS.filter(id => !(L.kpis || []).includes(id))];
  return L;
}
function guardarDiseno(L) { try { localStorage.setItem('dashLayout', JSON.stringify(L)); } catch { } }
let DL = null;
let CHARTS = [];

function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
const PALETA = ['#8D9BF5', '#F29DBE', '#8FB7C7', '#6CCB9C', '#F2C230', '#F5A97A', '#B39DF0', '#7FC8E8'];
function colorVar(c) { return c.startsWith('var(') ? cssVar(c.slice(4, -1)) : c; }
function alpha(hex, a) {
  const h = hex.replace('#', ''); if (h.length !== 6) return hex;
  return `rgba(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)}, ${a})`;
}
// series: [{ label, data, color, fmt, y2 }]
function configGrafica(tipo, labels, series, colores, apilado = false) {
  const muted = cssVar('--muted'), line = cssVar('--line'), ink = cssVar('--ink');
  const dona = tipo === 'doughnut';
  const datasets = (dona ? series.slice(0, 1) : series).map((s, i) => {
    const col = colorVar(s.color || PALETA[i % PALETA.length]);
    const esLinea = tipo === 'line' || tipo === 'area' || (tipo === 'combo' && i > 0);
    const d = { label: s.label, data: s.data, yAxisID: (!dona && s.y2 && tipo !== 'hbar') ? 'y2' : 'y', _fmt: s.fmt || int };
    if (dona) return { ...d, backgroundColor: (colores || labels.map((_, j) => PALETA[j % PALETA.length])).map(colorVar), borderColor: cssVar('--surface'), borderWidth: 3, hoverOffset: 6 };
    if (esLinea) return { ...d, type: 'line', borderColor: col, backgroundColor: tipo === 'area' ? alpha(col, .25) : col, fill: tipo === 'area', tension: .35, borderWidth: 2.5, pointRadius: 3.5, pointBackgroundColor: col, spanGaps: true, order: 0 };
    return { ...d, type: 'bar', backgroundColor: colores && series.length === 1 ? colores.map(colorVar) : col, borderRadius: 8, borderSkipped: false, maxBarThickness: 34, order: 1 };
  });
  const usaY2 = !dona && tipo !== 'hbar' && series.some(s => s.y2);
  const eje = (fmt, pos, grid = true) => ({ position: pos, beginAtZero: true, grid: { color: line, display: grid, drawTicks: false }, border: { display: false }, ticks: { color: muted, padding: 8, callback: v => fmt(v), ...(fmt === int ? { precision: 0 } : {}) } });
  return {
    type: dona ? 'doughnut' : 'bar',
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: tipo === 'hbar' ? 'y' : 'x',
      cutout: dona ? '62%' : undefined,
      interaction: { mode: dona ? 'nearest' : 'index', intersect: dona },
      plugins: {
        legend: { display: dona || series.length > 1, position: 'bottom', labels: { color: ink, usePointStyle: true, pointStyle: 'circle', boxWidth: 8, padding: 14 } },
        tooltip: { backgroundColor: '#16181B', titleColor: '#fff', bodyColor: '#fff', padding: 10, cornerRadius: 12, usePointStyle: true,
          callbacks: { label: ctx => ` ${ctx.dataset.label}: ${ctx.raw == null ? '—' : ctx.dataset._fmt(ctx.raw)}` } },
      },
      scales: dona ? {} : tipo === 'hbar'
        ? { x: { ...eje(series[0].fmt || int, 'bottom'), stacked: apilado }, y: { grid: { display: false }, border: { display: false }, ticks: { color: muted }, stacked: apilado } }
        : { x: { grid: { display: false }, border: { display: false }, ticks: { color: muted }, stacked: apilado }, y: { ...eje(series[0].fmt || int, 'left'), stacked: apilado }, ...(usaY2 ? { y2: eje(series.find(s => s.y2).fmt || int, 'right', false) } : {}) },
    },
  };
}
function tablaGrafica(labels, series) {
  return `<div class="table-wrap"><table><thead><tr><th></th>${series.map(s => `<th class="num">${esc(s.label)}</th>`).join('')}</tr></thead>
    <tbody>${labels.map((l, i) => `<tr><td>${esc(l)}</td>${series.map(s => `<td class="num">${s.data[i] == null ? '—' : (s.fmt || int)(s.data[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function datosDashboard() {
  const f = S.f;
  const sel = filtrar(f), anual = filtrar(f, true);
  const inv = sum(sel, c => c.importe_gastado_usd), conv = sum(sel, c => c.conversaciones_obtenidas);
  const pres = sum(sel, c => c.presupuesto_campana_usd);
  const ing = sum(sel, ingresos), ingAds = sum(sel, ingresosAds), ro = roas(ingAds, inv);
  const anios = aniosRango(f.rango), varios = anios.length > 1;
  const meses = anios.flatMap(y => MESES.map((m, i) => {
    const cs = anual.filter(c => anioDe(c) === y && mesDe(c) === i + 1);
    const inv = sum(cs, c => c.importe_gastado_usd), conv = sum(cs, c => c.conversaciones_obtenidas);
    return { m: varios ? `${m} ${y}` : m, corto: varios ? `${m.slice(0, 3)} ${String(y).slice(2)}` : m.slice(0, 3), ini: varios ? `${m[0]}${String(y).slice(2)}` : m[0],
      n: cs.length, inv, conv, cpc: conv ? inv / conv : null, u: sum(cs, unidades), ua: sum(cs, unidadesAds) };
  }));
  const aniosTxt = anios.length > 1 ? `${anios[0]}–${anios[anios.length - 1]}` : String(anios[0]);
  const filas = [
    ['CPU obtenidos', sum(sel, c => c.cpu_obtenidos), 'SER'],
    ['CPU obtenidos por Ads', sum(sel, c => c.cpu_obtenidos_ads), 'SER'],
    ...(sel.some(c => (c.departamentos || []).includes('LAT')) ? [['BPU obtenidos', sum(sel, c => c.bpu_obtenidos), 'LAT'], ['BPU obtenidos por Ads', sum(sel, c => c.bpu_obtenidos_ads), 'LAT']] : []),
    ['Tickets recibidos', sum(sel, c => c.tickets_recibidos), 'REP y ACC'],
    ['Tickets concretados', sum(sel, c => c.tickets_concretados), 'REP y ACC'],
    ['Cambios realizados', sum(sel, c => c.cambios_realizados), 'T100'],
    ['Unidades vendidas', sum(sel, unidades), 'Total de unidades registradas'],
    ['Unidades vendidas por Ads', sum(sel, unidadesAds), 'Unidades con vendido por Ads = Si'],
    ...CATEGORIAS_VENTA.filter(k => !k.veh).map(k => [k.pl, sum(sel, c => cantCategoria(c, k.v)), 'Registrado en ventas de la campaña']).filter(r => r[1] > 0),
    ...(ing > 0 ? [['Ingresos aprox. (USD)', ing, 'Suma de montos de las ventas', usd], ['Ingresos por Ads (USD)', ingAds, 'Ventas con vendido por Ads = Si', usd]] : []),
  ];
  const eventos = S.eventos.filter(e => e.fecha_inicio && enRango(e.fecha_inicio, f.rango) && (f.conc === 'Todos' || e.concesionario === f.conc))
    .sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio));
  // Eventos del mes elegido, para la comunicación con asesores (el departamento no aplica a eventos)
  const evs = f.dep !== 'Todos' ? [] : eventos;
  return { f, sel, anual, inv, conv, pres, ing, ingAds, ro, meses, filas, eventos, evs, aniosTxt };
}
function metricaDe(cs, m) {
  const inv = sum(cs, c => c.importe_gastado_usd), conv = sum(cs, c => c.conversaciones_obtenidas);
  if (m === 'inv') return inv; if (m === 'conv') return conv; if (m === 'cpc') return conv ? inv / conv : null;
  if (m === 'uni') return sum(cs, unidades); if (m === 'ing') return sum(cs, ingresos); if (m === 'roas') return roas(sum(cs, ingresosAds), inv); return 0;
}

function verMas(vista, n) {
  return `<div class="ver-mas"><span class="muted small">${n > 5 ? `Mostrando 5 de ${n}` : `${n} ${n === 1 ? 'registro' : 'registros'}`}</span><button class="btn sm" data-ver-mas="${vista}">Ver más…</button></div>`;
}
// Cada widget devuelve { title, types?, metrics?, html } o { chart: { labels, series, colores } }
const WIDGETS = {
  kpis: { title: 'Indicadores principales', render: D => ({ html: kpisHtml(D) }) },
  calendario: { title: 'Calendario de campañas', render: () => ({ html: '<div id="calendario"></div>' }) },
  comunicacion: { title: 'Comunicación con asesores', types: ['hbar', 'bar', 'doughnut', 'table'],
    render: (D, L) => {
      const items = [...D.sel, ...D.evs];
      if (!items.length) return { empty: 'Sin campañas ni eventos para los filtros elegidos.' };
      const t = conteoInfo(items);
      const cc = S.cat.concesionarios.filter(c => D.f.conc === 'Todos' || c.nombre === D.f.conc);
      const estados = [...ESTADOS_INFO, SIN_INFO];
      const chart = W_TIPO('comunicacion', L) === 'doughnut'
        ? { labels: estados.map(e => e.l), colores: estados.map(e => e.c), series: [{ label: 'Campañas y eventos', data: estados.map(e => t[e.v]) }] }
        : { labels: cc.map(c => c.nombre), apilado: true, series: estados.map(e => ({ label: e.l, color: e.c, data: cc.map(c => items.filter(x => x.concesionario === c.nombre && estInfo(x).v === e.v).length) })) };
      const resp = responsablesInfo(items);
      return {
        sub: 'Campañas y eventos según los filtros',
        antes: `<div class="info-sum"><div class="info-pct"><b>${t.pct != null ? pct(t.pct) : '—'}</b><span>de la información<br>llegó completa</span></div>
          ${ESTADOS_INFO.map(e => `<div class="info-cnt" style="--ic:${e.c}"><i></i><b>${t[e.v]}</b><span>${e.l}</span></div>`).join('')}
          ${t[''] ? `<div class="info-cnt" style="--ic:${SIN_INFO.c}"><i></i><b>${t['']}</b><span>Sin registrar</span></div>` : ''}</div>`,
        chart,
        despues: resp.length ? `<div class="table-wrap" style="margin-top:12px"><table class="info-resp"><thead><tr><th>Responsable</th><th class="num">Completa</th><th class="num">Parcial</th><th class="num">No recibida</th><th class="num">% completa</th></tr></thead>
          <tbody>${resp.map(r => `<tr><td>${esc(r.nombre)}</td><td class="num">${r.completa}</td><td class="num">${r.parcial}</td><td class="num">${r.no ? `<b class="txt-no">${r.no}</b>` : 0}</td><td class="num">${r.pct != null ? pct(r.pct) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '',
      };
    } },
  metas: { title: 'Metas anuales de vehículos', render: D => {
    const anio = anioRef(D.f.rango);
    const cc = S.cat.concesionarios.filter(c => D.f.conc === 'Todos' || c.nombre === D.f.conc);
    return { sub: `Año ${anio} · avance con ventas por Ads desde enero`, html: `<div class="metas-list">${cc.map(c => { const m = metaDe(c.nombre, anio);
      const n = unidadesMeta(c.nombre, anio, 12, 'Vehículo nuevo'), u = unidadesMeta(c.nombre, anio, 12, 'Vehículo usado');
      return `<div class="meta-item"><div class="meta-head"><span class="dot" style="background:${esc(c.color)}"></span><b>${esc(c.nombre)}</b>
        <label class="meta-in">Nuevos<input class="inp" inputmode="numeric" data-meta="${anio}|${esc(c.nombre)}|nuevos" value="${m.nuevos ?? ''}" placeholder="Meta"></label>
        <label class="meta-in">Usados<input class="inp" inputmode="numeric" data-meta="${anio}|${esc(c.nombre)}|usados" value="${m.usados ?? ''}" placeholder="Meta"></label></div>
        <div class="meta-bars">${barraMeta(n, m.nuevos, 'Nuevos')}${barraMeta(u, m.usados, 'Usados')}</div></div>`; }).join('')}</div>` };
  } },
  ch_inv_conv: { title: 'Inversión y conversaciones por mes', types: ['combo', 'bar', 'line', 'area', 'table'],
    render: D => ({ chart: { labels: D.meses.map(r => r.corto), series: [
      { label: 'Inversión USD', data: D.meses.map(r => r.inv), color: 'var(--c-inv)', fmt: usd },
      { label: 'Conversaciones', data: D.meses.map(r => r.conv), color: 'var(--c-conv)', fmt: int, y2: true }] }, sub: `Año ${D.aniosTxt}` }) },
  ch_cpc: { title: 'Costo por conversación por mes', types: ['line', 'area', 'bar', 'table'],
    render: D => ({ chart: { labels: D.meses.map(r => r.corto), series: [{ label: 'Costo por conversación', data: D.meses.map(r => r.cpc), color: '#F5A97A', fmt: usd }] }, sub: 'Mientras más bajo, mejor' }) },
  ch_conc: { title: 'Por concesionario', types: ['doughnut', 'bar', 'hbar', 'table'], metrics: ['inv', 'conv', 'cpc', 'uni', 'ing', 'roas'],
    render: (D, L) => { const m = L.metric.ch_conc || 'inv'; const cc = S.cat.concesionarios.filter(c => D.f.conc === 'Todos' || c.nombre === D.f.conc);
      return { chart: { labels: cc.map(c => c.nombre), colores: cc.map(c => c.color), series: [{ label: METRICAS[m][0], data: cc.map(c => metricaDe(D.sel.filter(x => x.concesionario === c.nombre), m)), fmt: METRICAS[m][1] }] } }; } },
  ch_formatos: { title: 'Rendimiento por formato del anuncio', types: ['combo', 'bar', 'hbar', 'doughnut', 'table'],
    render: D => {
      const g = {};
      for (const c of D.sel) for (const a of c.anuncios || []) { const k = a.formato || 'Sin formato'; (g[k] ||= { inv: 0, conv: 0 }); g[k].inv += Number(a.inversion) || 0; g[k].conv += Number(a.conversaciones) || 0; }
      const labels = Object.keys(g).sort((a, b) => g[b].conv - g[a].conv);
      if (!labels.length) return { empty: 'Carga los formatos del anuncio en las campañas para ver esta gráfica.' };
      return { chart: { labels, series: [
        { label: 'Conversaciones', data: labels.map(l => g[l].conv), color: 'var(--c-conv)', fmt: int },
        { label: 'Costo por conversación', data: labels.map(l => g[l].conv ? g[l].inv / g[l].conv : null), color: '#F5A97A', fmt: usd, y2: true },
        { label: 'Inversión USD', data: labels.map(l => g[l].inv), color: 'var(--c-inv)', fmt: usd, soloTabla: true }] }, sub: 'Suma de los formatos de las campañas filtradas' };
    } },
  ch_unidades: { title: 'Unidades vendidas por mes', types: ['bar', 'line', 'area', 'table'],
    render: D => ({ chart: { labels: D.meses.map(r => r.corto), series: [
      { label: 'Unidades', data: D.meses.map(r => r.u), color: 'var(--c-uni)', fmt: int },
      { label: 'Por Ads', data: D.meses.map(r => r.ua), color: 'var(--c-ads)', fmt: int }] }, sub: `Vehículos · año ${D.aniosTxt}` }) },
  ch_dep: { title: 'Por departamento', types: ['hbar', 'bar', 'doughnut', 'table'], metrics: ['inv', 'conv'],
    render: (D, L) => { const m = L.metric.ch_dep || 'inv'; const t = {};
      for (const c of D.sel) { const ds = c.departamentos || []; for (const d of ds) t[d] = (t[d] || 0) + (Number(m === 'inv' ? c.importe_gastado_usd : c.conversaciones_obtenidas) || 0) / ds.length; }
      const labels = Object.keys(t).sort((a, b) => t[b] - t[a]);
      if (!labels.length) return { empty: 'Sin campañas para los filtros elegidos.' };
      return { chart: { labels, series: [{ label: METRICAS[m][0], data: labels.map(l => Math.round(t[l] * 100) / 100), color: 'var(--c-inv)', fmt: METRICAS[m][1] }] }, sub: 'Si una campaña tiene varios departamentos, se reparte en partes iguales' }; } },
  resumen: { title: 'Resumen mensual', render: D => ({ sub: `Año ${D.aniosTxt}`, html: `<div class="table-wrap"><table>
      <thead><tr><th>Mes</th><th class="num">Campañas</th><th class="num">Inversión USD</th><th class="num">Conversaciones</th><th class="num">Costo/conv.</th></tr></thead>
      <tbody>${D.meses.map(r => `<tr class="${r.n ? '' : 'zero'}"><td>${r.m}</td><td class="num">${r.n}</td><td class="num">${usd(r.inv)}</td><td class="num">${int(r.conv)}</td><td class="num">${r.cpc != null ? usd(r.cpc) : '—'}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td><td class="num">${D.anual.length}</td><td class="num">${usd(sum(D.meses, r => r.inv))}</td><td class="num">${int(sum(D.meses, r => r.conv))}</td><td class="num">${sum(D.meses, r => r.conv) ? usd(sum(D.meses, r => r.inv) / sum(D.meses, r => r.conv)) : '—'}</td></tr></tfoot>
    </table></div>` }) },
  indicadores: { title: 'Indicadores adicionales', render: D => ({ html: `<table><thead><tr><th>Indicador</th><th class="num">Valor</th><th>Descripción</th></tr></thead>
      <tbody>${D.filas.map(r => `<tr><td>${r[0]}</td><td class="num"><b>${(r[3] || int)(r[1])}</b></td><td class="muted small">${r[2]}</td></tr>`).join('')}</tbody></table>` }) },
  porconc: { title: 'Tabla por concesionario', render: D => {
    if (D.f.conc !== 'Todos') return null;
    const rows = S.cat.concesionarios.map(cc => {
      const cs = D.sel.filter(c => c.concesionario === cc.nombre);
      const i = sum(cs, c => c.importe_gastado_usd), v = sum(cs, c => c.conversaciones_obtenidas);
      return `<tr><td><span class="dot" style="background:${esc(cc.color)}"></span>${esc(cc.nombre)}</td><td class="num">${cs.length}</td><td class="num">${usd(i)}</td><td class="num">${int(v)}</td><td class="num">${v ? usd(i / v) : '—'}</td><td class="num">${int(sum(cs, unidades))}</td><td class="num">${int(sum(cs, unidadesAds))}</td><td class="num">${sum(cs, ingresos) ? usd(sum(cs, ingresos)) : '—'}</td><td class="num">${fmtRoas(roas(sum(cs, ingresosAds), i))}</td></tr>`;
    }).join('');
    return { html: `<div class="table-wrap"><table><thead><tr><th>Concesionario</th><th class="num">Campañas</th><th class="num">Inversión USD</th><th class="num">Conversaciones</th><th class="num">Costo/conv.</th><th class="num">Unidades</th><th class="num">Por Ads</th><th class="num">Ingresos</th><th class="num">ROAS</th></tr></thead><tbody>${rows}</tbody></table></div>` };
  } },
  campanas: { title: 'Campañas del período', render: D => {
    const cs = [...D.sel].sort((a, b) => (b.fecha_lanzamiento || '').localeCompare(a.fecha_lanzamiento || ''));
    if (!cs.length) return { html: `<p class="muted">No hay campañas en este rango de fechas${D.f.conc !== 'Todos' ? ' para este concesionario' : ''}.</p>` };
    return { html: `<div class="table-wrap"><table><thead><tr><th>Lanzamiento</th><th>Concesionario</th><th>Campaña</th><th class="num">Inversión</th><th class="num">Conv.</th><th class="num">Costo/conv.</th><th class="num">ROAS</th></tr></thead>
      <tbody>${cs.slice(0, 5).map(c => `<tr><td>${fmtDate(c.fecha_lanzamiento)}</td><td><span class="dot" style="background:${esc(colorConc(c.concesionario))}"></span>${esc(c.concesionario)}</td><td><a href="#" data-open-camp="${c.id}">${esc(c.nombre_campana)}</a></td><td class="num">${usd(c.importe_gastado_usd)}</td><td class="num">${int(c.conversaciones_obtenidas)}</td><td class="num">${costoConv(c) != null ? usd(costoConv(c)) : '—'}</td><td class="num">${fmtRoas(roasCamp(c))}</td></tr>`).join('')}</tbody></table></div>
      ${verMas('campanas', cs.length)}` };
  } },
  eventos: { title: 'Eventos del período', render: D => ({ html: D.eventos.length ? `<div class="table-wrap"><table><thead><tr><th>Evento</th><th>Concesionario</th><th>Inicio</th><th>Fin</th><th class="num">Duración</th><th>Promocionado</th><th>Información</th></tr></thead>
    <tbody>${[...D.eventos].sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio)).slice(0, 5).map(e => `<tr><td><a href="#" data-open-ev="${e.id}">${esc(e.nombre_evento)}</a></td><td>${esc(e.concesionario)}</td><td>${fmtDate(e.fecha_inicio)}</td><td>${fmtDate(e.fecha_fin)}</td><td class="num">${duracion(e.fecha_inicio, e.fecha_fin)} d</td><td>${e.promocionado === 'Si' ? '<span class="ads-yes">Sí</span>' : e.promocionado === 'No' ? 'No' : '—'}</td><td class="nowrap">${infoDot(e)}<span class="small">${estInfo(e).l}</span></td></tr>`).join('')}</tbody></table></div>${verMas('eventos', D.eventos.length)}`
    : `<p class="muted">No hay eventos en este rango de fechas${D.f.conc !== 'Todos' ? ' para este concesionario' : ''}.</p>` }) },
};

function kpisHtml(D) {
  const { f, sel, inv, conv, pres, ing, ingAds, ro } = D;
  const K = {
    camp: `<div class="kpi" data-kpi="camp"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.camp}</span>Campañas</span></div>
      <div><div class="kpi-v">${int(sel.length)}</div><div class="kpi-sub">${f.rango.desde ? esc(f.rango.preset === 'personalizado' ? rangoTxt(f.rango) : presetLbl(f.rango.preset).toLowerCase()) : 'en total'}</div></div></div>`,
    inv: `<div class="kpi k2" data-kpi="inv"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.usd}</span>Inversión</span>${pres ? `<span class="chip">${Math.round(inv / pres * 100)}% usado</span>` : ''}</div>
      <div><div class="kpi-v">${usd(inv)}</div>${meter(inv, pres)}</div></div>`,
    pres: `<div class="kpi k3" data-kpi="pres"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.wallet}</span>Presupuesto</span></div>
      <div><div class="kpi-v">${usd(pres)}</div><div class="kpi-sub">${pres ? 'Disponible: ' + usd(Math.max(0, pres - inv)) : 'USD'}</div></div></div>`,
    conv: `<div class="kpi k4" data-kpi="conv"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.chat}</span>Conversaciones</span></div>
      <div><div class="kpi-v">${int(conv)}</div><div class="kpi-sub">de las campañas</div></div></div>`,
    cpc: `<div class="kpi k5" data-kpi="cpc"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.tag}</span>Costo por conversación</span></div>
      <div><div class="kpi-v">${conv ? usd(inv / conv) : '—'}</div><div class="kpi-sub">Inversión ÷ conversaciones</div></div></div>`,
    roas: `<div class="kpi dark" data-kpi="roas"><div class="kpi-top"><span class="kpi-name"><span class="kpi-ico">${ICO.roas}</span>ROAS</span></div>
      <div><div class="kpi-v">${fmtRoas(ro)}</div><div class="kpi-sub">${ro != null ? `por cada $1 · Ventas por Ads ${usd(ingAds)}` : 'Carga los montos de las ventas por Ads para calcularlo'}</div></div></div>`,
  };
  return `<div class="kpis" data-dnd="kpi">${DL.kpis.map(id => K[id].replace('<div class="kpi', '<div draggable="true" title="Arrastra para reordenar" class="kpi')).join('')}</div>`;
}

const ICO_DRAG = '<svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></svg>';
const ICO_EYE = '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const ICO_EYE_OFF = '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 20 20 4"/></svg>';
const ICO_COL = '<svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg>';
const ICO_EXP = '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
function colsEfectivas() { return innerWidth < 1100 ? 1 : (DL?.cols || 2); }
function spanTxt(n, cols) { return n >= cols ? 'ancho completo' : n === 1 ? (cols === 3 ? 'un tercio' : 'media columna') : 'dos tercios'; }
function spanIco(n, cols) {
  const w = 18 / cols;
  return `<svg viewBox="0 0 24 24" class="span-ico">${Array.from({ length: cols }, (_, i) => `<rect x="${3 + i * w + .8}" y="6" width="${w - 1.6}" height="12" rx="1.5" class="${i < Math.min(n, cols) ? 'on' : ''}"/>`).join('')}</svg>`;
}
function siguienteSpan(id) { const c = DL.cols, n = Math.min(DL.span[id] || 1, c); return n >= c ? 1 : n + 1; }
/* Empaquetado tipo mampostería: cada tarjeta ocupa exactamente su alto, sin huecos */
let RO = null;
function activarMasonry() {
  const g = $('.dash-grid'); if (!g) return;
  if (RO) RO.disconnect();
  const ajustar = el => { const h = el.getBoundingClientRect().height; el.style.gridRowEnd = `span ${Math.max(1, Math.ceil((h + 16) / 4))}`; };
  RO = new ResizeObserver(entries => entries.forEach(e => ajustar(e.target)));
  $$(':scope > .w', g).forEach(el => { ajustar(el); RO.observe(el); });
}
let ultimoCols = null;
addEventListener('resize', () => { if (DRP) renderRangoPop(); });
addEventListener('resize', () => {
  if (S.view !== 'dashboard' || !DL) return;
  const c = colsEfectivas();
  if (c !== ultimoCols) { ultimoCols = c; renderDashboard(); }
});
function renderDashboard() {
  CHARTS.forEach(ch => ch.destroy()); CHARTS = [];
  DL = cargarDiseno();
  const D = datosDashboard();
  const pend = [];
  const cols = colsEfectivas(); ultimoCols = cols;
  const widgets = DL.order.filter(id => !DL.hidden.includes(id)).map(id => {
    const W = WIDGETS[id]; const R = W.render(D, DL);
    if (!R) return '';
    const tipo = W.types ? (W.types.includes(DL.type[id]) ? DL.type[id] : W.types[0]) : null;
    let body = R.html || '';
    if (R.empty) body = `<div class="w-empty">${esc(R.empty)}</div>`;
    else if (R.chart) {
      const vacio = R.chart.series.every(s => s.data.every(v => !v));
      if (tipo === 'table') body = tablaGrafica(R.chart.labels, R.chart.series);
      else if (vacio) body = `<div class="w-empty">Sin datos para los filtros elegidos.</div>`;
      else { body = `<div class="chart-box ${tipo === 'doughnut' ? 'dona' : ''}"><canvas id="cv_${id}" role="img" aria-label="${esc(W.title)}"></canvas></div>`; pend.push([id, tipo, R.chart]); }
    }
    if (R.antes || R.despues) body = (R.antes || '') + body + (R.despues || '');
    const span = Math.min(DL.span[id] || 1, cols);
    const col = !!DL.collapsed[id];
    const sigSpan = siguienteSpan(id);
    const selects = `${W.metrics ? `<select class="w-sel" data-wmetric="${id}" aria-label="Métrica">${W.metrics.map(m => `<option value="${m}" ${(DL.metric[id] || W.metrics[0]) === m ? 'selected' : ''}>${METRICAS[m][0]}</option>`).join('')}</select>` : ''}${W.types ? `<select class="w-sel" data-wtype="${id}" aria-label="Tipo de gráfica">${W.types.map(t => `<option value="${t}" ${tipo === t ? 'selected' : ''}>${TIPOS_GRAFICA[t]}</option>`).join('')}</select>` : ''}`;
    const iconos = `${cols > 1 ? `<button class="w-icon w-span" data-wsize="${id}" title="Ancho: ${spanTxt(span, cols)} · clic para ${spanTxt(sigSpan, cols)}" aria-label="Cambiar ancho a ${spanTxt(sigSpan, cols)}">${spanIco(span, cols)}</button>` : ''}<button class="w-icon" data-wcollapse="${id}" title="${col ? 'Expandir' : 'Colapsar'}" aria-label="${col ? 'Expandir' : 'Colapsar'} ${esc(W.title)}" aria-expanded="${!col}">${col ? ICO_EXP : ICO_COL}</button><button class="w-icon" data-whide="${id}" title="Ocultar" aria-label="Ocultar ${esc(W.title)}">${ICO_EYE_OFF}</button>`;
    return `<section class="w ${col ? 'collapsed' : ''} ${id === 'kpis' ? 'w-kpis' : 'panel'}" data-w="${id}" style="grid-column:span ${span}">
      <div class="w-head"><button class="w-handle" data-handle="${id}" aria-label="Mover ${esc(W.title)} (arrastra o usa las flechas)" title="Arrastra para mover">${ICO_DRAG}</button>
        <div class="w-title"><h2>${esc(W.title)}</h2>${R.sub ? `<span class="w-sub">${esc(R.sub)}</span>` : ''}</div>
        <div class="w-actions">${iconos}</div></div>
      ${selects && !col ? `<div class="w-ctrl">${selects}</div>` : ''}
      <div class="w-body">${body}</div></section>`;
  }).join('');

  $('#view').innerHTML = `
  <div class="page-head">
    <div><h1>Dashboard de <b>campañas</b></h1>
    <p class="lead">Meta Ads · Usa los filtros para consultar otro rango de fechas, concesionario o departamento. Arrastra las tarjetas por <span class="kbd">⠿</span>; en su esquina puedes cambiar el ancho, colapsarlas u ocultarlas.</p></div>
    ${filtrosHtml(S.f, '')}
  </div>
  <div class="dash-bar">
    <div class="dash-cols"><span>Columnas</span><div class="seg">${[2, 3].map(n => `<button type="button" class="${DL.cols === n ? 'on' : ''}" data-dcols="${n}">${n}</button>`).join('')}</div></div>
    ${DL.hidden.length ? `<div class="dash-hidden"><span class="muted small">Ocultos:</span>${DL.hidden.map(id => `<button class="hidden-chip" data-wshow="${id}" title="Mostrar de nuevo">${ICO_EYE} ${esc(WIDGETS[id].title)}</button>`).join('')}</div>` : ''}
  </div>
  <div class="dash-grid" data-dnd="w" style="--cols:${cols}">${widgets}</div>
  <div style="text-align:center;margin-top:18px"><button class="btn sm ghost" data-act="dash-reset">Restablecer el diseño del dashboard</button></div>`;
  renderCalendario();
  if (typeof Chart !== 'undefined' && pend.length) {
    Chart.defaults.font.family = cssVar('--font') || 'sans-serif';
    Chart.defaults.color = cssVar('--muted');
    for (const [id, tipo, ch] of pend) {
      const series = tipo === 'table' ? ch.series : ch.series.filter(s => !s.soloTabla);
      CHARTS.push(new Chart($('#cv_' + id), configGrafica(tipo, ch.labels, series, ch.colores, ch.apilado && (tipo === 'bar' || tipo === 'hbar'))));
    }
  } else pend.forEach(([id]) => { const b = $(`[data-w="${id}"] .w-body`); if (b) b.innerHTML = '<div class="w-empty">No se cargó la librería de gráficas (vendor/chart.umd.min.js).</div>'; });
  activarMasonry();
}

/* Arrastrar y soltar (tarjetas y widgets) */
let DRAG = null;
function ordenDom(cont, attr) { return $$(`:scope > [${attr}]`, cont).map(el => el.getAttribute(attr)); }
function guardarOrden(cont) {
  if (cont.dataset.dnd === 'kpi') DL.kpis = ordenDom(cont, 'data-kpi');
  else DL.order = [...ordenDom(cont, 'data-w'), ...DL.order.filter(id => !$(`[data-w="${id}"]`, cont))];
  guardarDiseno(DL);
}
document.addEventListener('pointerdown', e => {
  const h = e.target.closest?.('.w-handle');
  if (h) h.closest('.w').setAttribute('draggable', 'true');
});
document.addEventListener('dragstart', e => {
  const el = e.target.closest?.('.dash-grid > .w[draggable="true"], .kpis > .kpi[draggable="true"]');
  if (!el) return;
  DRAG = el; el.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  try { e.dataTransfer.setData('text/plain', el.dataset.w || el.dataset.kpi); } catch { }
});
document.addEventListener('dragover', e => {
  if (!DRAG) return;
  const cont = DRAG.parentElement;
  const over = e.target.closest?.(`[data-dnd="${cont.dataset.dnd}"] > *`);
  if (!over || over === DRAG || over.parentElement !== cont) { if (e.target.closest?.(`[data-dnd="${cont.dataset.dnd}"]`)) e.preventDefault(); return; }
  e.preventDefault();
  const r = over.getBoundingClientRect();
  const ancho = r.width < cont.clientWidth * .9;
  const antes = ancho ? (e.clientX < r.left + r.width / 2) : (e.clientY < r.top + r.height / 2);
  cont.insertBefore(DRAG, antes ? over : over.nextSibling);
});
document.addEventListener('dragend', () => {
  if (!DRAG) return;
  const cont = DRAG.parentElement;
  DRAG.classList.remove('dragging');
  if (DRAG.classList.contains('w')) DRAG.removeAttribute('draggable');
  DRAG = null;
  guardarOrden(cont);
});
document.addEventListener('keydown', e => {
  const h = e.target.closest?.('.w-handle');
  if (!h || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const w = h.closest('.w'), cont = w.parentElement;
  if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { if (w.previousElementSibling) cont.insertBefore(w, w.previousElementSibling); }
  else if (w.nextElementSibling) cont.insertBefore(w.nextElementSibling, w);
  guardarOrden(cont);
  h.focus();
});
const duracion = (a, b) => (!a ? 0 : Math.round((parseIso(b || a) - parseIso(a)) / 864e5) + 1);

/* ---------------- Calendario ---------------- */
function syncCal() {
  const r = S.f.rango, hoy = todayIso();
  const ref = parseIso(r.desde && !(hoy >= r.desde && hoy <= r.hasta) ? r.desde : hoy);
  S.cal.anio = ref.getFullYear(); S.cal.mes = ref.getMonth() + 1;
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
    ...campanasCalendario().map(c => ({ kind: 'c', id: c.id, s: c.fecha_lanzamiento, e: c.fecha_cierre && c.fecha_cierre >= c.fecha_lanzamiento ? c.fecha_cierre : c.fecha_lanzamiento, label: etiqueta(c.concesionario, c.nombre_campana), info: c, color: colorConc(c.concesionario), title: `${c.concesionario}: ${c.nombre_campana} (${fmtDate(c.fecha_lanzamiento)} – ${fmtDate(c.fecha_cierre)})` })),
    ...eventosCalendario().map(e => ({ kind: 'e', id: e.id, s: e.fecha_inicio, e: e.fecha_fin && e.fecha_fin >= e.fecha_inicio ? e.fecha_fin : e.fecha_inicio, label: etiqueta(e.concesionario, e.nombre_evento), info: e, title: `Evento de ${e.concesionario}: ${e.nombre_evento}` })),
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
      bars += `<button class="${cls}" style="grid-column:${c0 + 1}/${c1 + 2};grid-row:${lane + 1};${it.color ? '--bc:' + it.color : ''}" data-${it.kind === 'c' ? 'open-camp' : 'open-ev'}="${it.id}" title="${esc(it.title)} · ${estInfo(it.info).largo}">${infoDot(it.info)}${esc(it.label)}</button>`;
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
  delete dr.dataset.dia;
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

function principalHtml(c) {
  if (!(c.principal || []).length) return '';
  const id = c.principal[0];
  return `<button class="hero-img" data-lbset="cp:${c.id}" data-i="0" aria-label="Ampliar imagen principal"><img data-img="${id}" alt="Imagen principal de la campaña"><span class="hero-tag">Imagen principal</span></button>`;
}
function anunciosHtml(c) {
  const ads = c.anuncios || [];
  if (!ads.length) return '';
  const { mejor, barato } = rankingAnuncios(c);
  const cards = ads.map((a, i) => {
    const cls = i === mejor ? 'best' : i === barato ? 'cheap' : '';
    const flag = i === mejor ? '<span class="ad-flag">★ Mejor formato</span>' : i === barato ? '<span class="ad-flag">Menor costo</span>' : '';
    const img = a.imagenes.length
      ? `<button class="ad-img" data-lbset="ca:${c.id}:${i}" data-i="0" aria-label="Ver imágenes de ${esc(nombreAnuncio(a, i))}"><img data-img="${a.imagenes[0]}" alt="">${a.imagenes.length > 1 ? `<span class="ad-count">${a.imagenes.length} imágenes</span>` : ''}</button>`
      : `<div class="ad-img empty-img">Sin imagen</div>`;
    const cpc = costoAnuncio(a);
    return `<div class="ad-card ${cls}">${flag}${img}
      <div class="ad-body"><div class="ad-name">${esc(nombreAnuncio(a, i))}</div><span class="tag outline">${esc(a.formato)}</span>
      <div class="ad-metrics"><div>Conv.<b>${a.conversaciones != null ? int(a.conversaciones) : '—'}</b></div><div>Inversión<b>${a.inversion != null ? usd(a.inversion) : '—'}</b></div><div>Costo/conv.<b>${cpc != null ? usd(cpc) : '—'}</b></div></div></div></div>`;
  }).join('');
  const conDatos = ads.filter(a => a.inversion != null || a.conversaciones != null);
  let tabla = '';
  if (conDatos.length) {
    const ti = sum(ads, a => a.inversion), tc = sum(ads, a => a.conversaciones);
    tabla = `<div class="table-wrap" style="margin-top:14px"><table class="cvc"><thead><tr><th>Formato</th><th class="num">Inversión</th><th class="num">Costo/conv.</th><th class="num">Conversaciones</th></tr></thead><tbody>
      ${ads.map((a, i) => `<tr class="${i === mejor ? 'best-row' : ''}"><td><span class="cvc-name">${a.imagenes.length ? `<img data-img="${a.imagenes[0]}" alt="">` : ''}${esc(nombreAnuncio(a, i))}</span></td><td class="num">${a.inversion != null ? usd(a.inversion) : '—'}</td><td class="num">${costoAnuncio(a) != null ? usd(costoAnuncio(a)) : '—'}</td><td class="num">${a.conversaciones != null ? int(a.conversaciones) : '—'}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>Total</td><td class="num">${usd(ti)}</td><td class="num">${tc ? usd(ti / tc) : '—'}</td><td class="num">${int(tc)}</td></tr></tfoot></table></div>`;
  }
  return `<div class="ads-section"><h4 class="sec-title">Formatos del anuncio <span class="muted">· costo vs. conversión</span></h4>
    <div class="ad-grid">${cards}</div>${tabla}
    ${mejor != null ? '<p class="hint" style="margin:10px 0 0">★ Mejor formato: el que generó más conversaciones. “Menor costo”: el de menor costo por conversación.</p>' : ''}</div>`;
}

function ventasHtml(c) {
  const vs = c.ventas || [];
  if (!vs.length) return '';
  const grupos = CATEGORIAS_VENTA.map(k => ({ k, items: vs.filter(v => v.categoria === k.v) })).filter(g => g.items.length);
  return `<div class="ventas-section"><h4 class="sec-title">Ventas de la campaña</h4>
    <div class="venta-chips">${grupos.map(g => `<span class="venta-chip"><b>${int(sum(g.items, v => v.cantidad))}</b>${esc(g.k.pl)}</span>`).join('')}</div>
    <div class="table-wrap"><table class="ventas-table"><thead><tr><th>Categoría</th><th>Descripción</th><th class="num">Cant.</th><th>Por Ads</th><th>Cliente</th><th class="num">Monto USD</th></tr></thead><tbody>
    ${grupos.flatMap(g => g.items.map(v => `<tr><td><span class="tag">${esc(v.categoria)}</span></td><td>${esc(v.descripcion)}</td><td class="num">${int(v.cantidad)}</td><td>${v.vendido_por_ads === 'Si' ? '<span class="ads-yes">Sí</span>' : 'No'}</td><td>${esc(v.tipo_cliente)}</td><td class="num">${v.monto != null ? usd(v.monto) : '—'}</td></tr>`)).join('')}
    </tbody>${tieneMontos(c) ? `<tfoot><tr><td colspan="5">Total${ingresosAds(c) ? ` · por Ads ${usd(ingresosAds(c))}` : ''}</td><td class="num">${usd(ingresos(c))}</td></tr></tfoot>` : ''}</table></div></div>`;
}
function campCard(c) {
  const deps = c.departamentos || [];
  const kv = [
    ['Inversión', usd(c.importe_gastado_usd)], ['Presupuesto', usd(c.presupuesto_campana_usd)],
    ['Conversaciones', int(c.conversaciones_obtenidas)], ['Costo/conversación', costoConv(c) != null ? usd(costoConv(c)) : '—'],
  ];
  if (enGrupo(deps, 'servicio')) kv.push(['CPU obtenidos', int(c.cpu_obtenidos)], ['CPU por Ads', int(c.cpu_obtenidos_ads)]);
  if (enGrupo(deps, 'lat')) kv.push(['BPU obtenidos', int(c.bpu_obtenidos)], ['BPU por Ads', int(c.bpu_obtenidos_ads)]);
  if (enGrupo(deps, 'repuestos')) kv.push(['Tickets recibidos', int(c.tickets_recibidos)], ['Tickets concretados', int(c.tickets_concretados)]);
  if (enGrupo(deps, 't100')) kv.push(['Cambios realizados', int(c.cambios_realizados)]);
  if ((c.ventas || []).some(esVehiculo)) kv.push(['Unidades vendidas', int(unidades(c))], ['Unidades por Ads', int(unidadesAds(c))]);
  kv.push(['ROAS · por cada $1', fmtRoas(roasCamp(c)), true]);
  if (tieneMontos(c)) kv.push(['Ventas por Ads', usd(ingresosAds(c))], ['Ingresos totales aprox.', usd(ingresos(c))]);
  const notas = [
    ['Categoría de servicios', c.categoria_servicios], ['Categoría de repuestos', c.categoria_repuestos],
    ['Formato del anuncio', c.formato_anuncio], ['Incentivos', c.incentivos], ['Observaciones', c.observaciones], ['Información que faltó', c.info_falta],
  ].filter(n => n[1]);
  return `<article class="camp-card" style="--c:${esc(colorConc(c.concesionario))}">
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:start">
      <div><h3>${esc(c.nombre_campana)}</h3>
      <div class="small muted">${esc(c.concesionario)} · ID ${esc(c.identificador_campana || 'sin ID')} · ${fmtDate(c.fecha_lanzamiento)} – ${fmtDate(c.fecha_cierre)}</div></div>
      <button class="btn sm" data-edit-camp="${c.id}">Editar</button>
    </div>
    <div style="margin-top:8px">${infoBadge(c)} ${deps.map(d => `<span class="tag">${esc(d)}</span>`).join('')} ${(c.formatos || []).map(x => `<span class="tag outline">${esc(x)}</span>`).join('')}</div>
    ${principalHtml(c)}
    <div class="kv">${kv.map(([k, v, hl]) => `<div${hl ? ' class="kv-hl"' : ''}>${k}<b>${v}</b></div>`).join('')}</div>
    ${ventasHtml(c)}
    ${notas.map(([k, v]) => `<p class="note"><span>${k}:</span> ${esc(v)}</p>`).join('')}
    ${(() => { const evs = S.eventos.filter(e => (e.campanas_vinculadas || []).includes(c.id)); return evs.length ? `<p class="note"><span>Promociona el evento:</span> ${evs.map(e => `<a href="#" data-open-ev="${e.id}">${esc(e.nombre_evento)}</a>`).join(', ')}</p>` : ''; })()}
    ${anunciosHtml(c)}
  </article>`;
}
function miniCampana(c) {
  const img = (c.principal || [])[0] || (c.anuncios || []).flatMap(a => a.imagenes)[0];
  return `<button class="ev-camp" data-open-camp="${c.id}">
    <span class="ev-camp-img">${img ? `<img data-img="${img}" alt="">` : '<span class="muted small">Sin imagen</span>'}</span>
    <span class="ev-camp-info"><b>${esc(c.nombre_campana)}</b>
      <span class="small muted"><span class="dot" style="background:${esc(colorConc(c.concesionario))}"></span>${esc(c.concesionario)} · ${fmtDate(c.fecha_lanzamiento)} – ${fmtDate(c.fecha_cierre)}</span>
      <span>${(c.departamentos || []).map(d => `<span class="tag">${esc(d)}</span>`).join('')}${(c.formatos || []).map(x => `<span class="tag outline">${esc(x)}</span>`).join('')}</span>
      <span class="ev-camp-kpis"><span>Inversión <b>${usd(c.importe_gastado_usd)}</b></span><span>Conv. <b>${int(c.conversaciones_obtenidas)}</b></span><span>Costo/conv. <b>${costoConv(c) != null ? usd(costoConv(c)) : '—'}</b></span></span>
    </span></button>`;
}
function evCard(e) {
  const vinc = (e.campanas_vinculadas || []).map(id => S.campanas.find(c => c.id === id)).filter(Boolean);
  return `<article class="camp-card ev">
    <div style="display:flex;justify-content:space-between;gap:10px;align-items:start">
      <div><h3>${esc(e.nombre_evento)}</h3><div class="small muted">Evento · ${esc(e.concesionario)} · ${fmtDate(e.fecha_inicio)} – ${fmtDate(e.fecha_fin)} · ${duracion(e.fecha_inicio, e.fecha_fin)} d</div></div>
      <button class="btn sm" data-edit-ev="${e.id}">Editar</button>
    </div>
    <div style="margin-top:8px">${infoBadge(e)}</div>${e.info_falta ? `<p class="note"><span>Información que faltó:</span> ${esc(e.info_falta)}</p>` : ''}
    ${(e.imagenes || []).length ? `<div class="thumbs" style="margin-top:10px">${e.imagenes.map((id, ii) => `<button class="thumb" data-lbset="ev:${e.id}" data-i="${ii}" aria-label="Ampliar imagen"><img data-img="${id}" alt=""></button>`).join('')}</div>` : ''}
    <div class="promo-box">
      <div class="promo-row"><span class="promo-q">¿Se promocionó?</span>${segHtml('ev-promocionado', e.promocionado, `data-ev="${e.id}"`)}</div>
      ${e.promocionado === 'Si' ? (vinc.length ? `<div class="ev-camps">${vinc.map(miniCampana).join('')}</div>` : '<p class="hint" style="margin:10px 0 0">Vincula la campaña desde “Editar”.</p>') : ''}
      <div class="promo-row" style="margin-top:12px"><span class="promo-q">¿Material POP?</span>${segHtml('ev-material_pop', e.material_pop, `data-ev="${e.id}"`)}</div>
      ${e.notas_promocion ? `<p class="note" style="margin-top:12px"><span>Detalle:</span> ${esc(e.notas_promocion)}</p>` : ''}
    </div>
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
  $('#drawer').dataset.dia = iso;
}
function verCampana(id) {
  const c = S.campanas.find(x => x.id === id); if (!c) return;
  openDrawer(`<div class="drawer-head"><h1 style="font-size:24px">Detalle de campaña</h1><button class="btn ghost" data-close>Cerrar</button></div>${campCard(c)}`);
}
function verEvento(id) {
  const e = S.eventos.find(x => x.id === id); if (!e) return;
  openDrawer(`<div class="drawer-head"><h1 style="font-size:24px">Detalle de evento</h1><button class="btn ghost" data-close>Cerrar</button></div>${evCard(e)}`);
}

let LB = null;
function lbDatos(key) {
  const [k, id, idx] = key.split(':');
  if (k === 'ev') {
    const e = S.eventos.find(x => x.id === id); if (!e) return null;
    return { items: e.imagenes.map((img, ii) => ({ id: img, name: nombreFotoEvento(e, ii) })), titulo: e.nombre_evento,
      pills: [['Evento', e.concesionario], ['Fechas', `${fmtDate(e.fecha_inicio)} – ${fmtDate(e.fecha_fin)}`]] };
  }
  const c = S.campanas.find(x => x.id === id); if (!c) return null;
  if (k === 'cp') {
    return { items: [{ id: c.principal[0], name: nombreFotoCampana(c, 'p') }], titulo: c.nombre_campana,
      pills: [['Imagen principal', c.concesionario], ['Fechas', `${fmtDate(c.fecha_lanzamiento)} – ${fmtDate(c.fecha_cierre)}`], ['Inversión', usd(c.importe_gastado_usd)], ['Conversaciones', int(c.conversaciones_obtenidas)], ['Costo/conv.', costoConv(c) != null ? usd(costoConv(c)) : '—']] };
  }
  const i = Number(idx), a = c.anuncios[i]; if (!a) return null;
  const { mejor, barato } = rankingAnuncios(c);
  return { items: a.imagenes.map((img, ii) => ({ id: img, name: nombreFotoCampana(c, i, ii) })), titulo: `${nombreAnuncio(a, i)} · ${c.nombre_campana}`,
    flag: i === mejor ? '★ Mejor formato' : i === barato ? 'Menor costo' : '', flagCls: i === mejor ? 'best' : 'cheap',
    pills: [['Formato', a.formato], ['Inversión', a.inversion != null ? usd(a.inversion) : '—'], ['Conversaciones', a.conversaciones != null ? int(a.conversaciones) : '—'], ['Costo/conv.', costoAnuncio(a) != null ? usd(costoAnuncio(a)) : '—']] };
}
async function lightbox(key, i = 0) {
  const D = lbDatos(key); if (!D || !D.items.length) return;
  LB = { key, i: Math.max(0, Math.min(i, D.items.length - 1)), n: D.items.length };
  const it = D.items[LB.i];
  const u = await getImgUrl(it.id);
  const lb = $('#lightbox');
  const nav = D.items.length > 1 ? `<button class="lb-nav prev" data-lb-step="-1" aria-label="Imagen anterior">‹</button><button class="lb-nav next" data-lb-step="1" aria-label="Imagen siguiente">›</button>` : '';
  lb.innerHTML = `<div class="lb">
    <div class="lb-stage"><img src="${u}" alt="">${nav}${D.items.length > 1 ? `<span class="lb-count">${LB.i + 1} / ${D.items.length}</span>` : ''}</div>
    <div class="lb-info">
      <div class="lb-title">${D.flag ? `<span class="lb-flag ${D.flagCls}">${esc(D.flag)}</span>` : ''}${esc(D.titulo)}</div>
      <div class="lb-pills">${D.pills.map(([k, v]) => `<span class="lb-pill"><span>${esc(k)}</span>${esc(v)}</span>`).join('')}</div>
      <div class="lb-bar"><code>${esc(it.name)}</code><a class="btn sm" href="${u}" download="${esc(it.name)}">Descargar</a><button class="btn sm" data-lb-close>Cerrar</button></div>
    </div></div>`;
  if (!lb.open) lb.showModal();
}

/* ============================================================
   Lista de campañas
   ============================================================ */
function renderCampanas() {
  const L = S.lista;
  const q = L.q.trim().toLowerCase();
  const rows = S.campanas.filter(c =>
    enRango(c.fecha_lanzamiento, L.rango) &&
    (L.conc === 'Todos' || c.concesionario === L.conc) &&
    (L.dep === 'Todos' || (c.departamentos || []).includes(L.dep)) &&
    (!L.info || L.info === 'Todos' || estInfo(c).v === (L.info === 'sin' ? '' : L.info)) &&
    (!q || `${c.nombre_campana} ${c.identificador_campana} ${c.observaciones || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => (b.fecha_lanzamiento || '').localeCompare(a.fecha_lanzamiento || ''));
  $('#view').innerHTML = `
  <div class="page-head">
    <div><h1>Campañas</h1><p class="lead">${S.campanas.length} ${S.campanas.length === 1 ? 'campaña registrada' : 'campañas registradas'}. El año y el mes de cada campaña se toman de su fecha de lanzamiento.</p></div>
    <button class="btn primary" data-new-camp>Nueva campaña</button>
  </div>
  <div class="filters" style="margin-bottom:14px">
    ${rangoBtn('camp', L.rango)}
    <label>Concesionario<select data-f="l.conc">${opts(S.cat.concesionarios.map(c => c.nombre), L.conc)}</select></label>
    <label>Departamento<select data-f="l.dep">${opts(S.cat.departamentos.map(d => d.codigo), L.dep)}</select></label>
    <label>Información<select data-f="l.info">${opts([...ESTADOS_INFO.map(e => ({ v: e.v, l: e.l })), { v: 'sin', l: 'Sin registrar' }], L.info || 'Todos')}</select></label>
    <label>Buscar<input type="search" data-f="l.q" value="${esc(L.q)}" placeholder="Nombre, ID u observación"></label>
  </div>
  <section class="panel">
  ${rows.length ? `<div class="table-wrap"><table>
    <thead><tr><th>Lanzamiento</th><th>Cierre</th><th>Concesionario</th><th>Campaña</th><th>Información</th><th>Dptos.</th><th class="num">Inversión</th><th class="num">Conv.</th><th class="num">Costo/conv.</th><th class="num">Unid.</th><th class="num">Formatos</th><th class="num">ROAS</th><th></th></tr></thead>
    <tbody>${rows.map(c => `<tr>
      <td>${fmtDate(c.fecha_lanzamiento)}</td><td>${fmtDate(c.fecha_cierre)}</td>
      <td><span class="dot" style="background:${esc(colorConc(c.concesionario))}"></span>${esc(c.concesionario)}</td>
      <td><a href="#" data-open-camp="${c.id}">${esc(c.nombre_campana)}</a><div class="small muted">${esc(c.identificador_campana || 'sin ID')}</div></td>
      <td class="nowrap">${infoDot(c)}<span class="small">${estInfo(c).l}</span>${c.info_responsable ? `<div class="small muted">${esc(c.info_responsable)}</div>` : ''}</td>
      <td>${(c.departamentos || []).map(d => `<span class="tag">${esc(d)}</span>`).join('')}</td>
      <td class="num">${usd(c.importe_gastado_usd)}</td><td class="num">${int(c.conversaciones_obtenidas)}</td>
      <td class="num">${costoConv(c) != null ? usd(costoConv(c)) : '—'}</td><td class="num">${(c.ventas || []).some(esVehiculo) ? int(unidades(c)) : ''}</td>
      <td class="num">${(c.anuncios || []).length || ''}</td>
      <td class="num">${roasCamp(c) != null ? `<b>${fmtRoas(roasCamp(c))}</b>` : '<span class="muted">—</span>'}</td>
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
    ventas: [], principal: [], anuncios: [],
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
  normalizarCampana(F);
  for (const v of F.ventas || []) if (v.monto != null && v.monto !== '' && !v.monto_auto) v.monto_manual = true;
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
    <fieldset data-grupo="servicio"><legend>Servicio (SER)</legend><div class="fgrid">
      ${fld('cpu_obtenidos', 'CPU obtenidos', 'int')}${fld('cpu_obtenidos_ads', 'CPU obtenidos por Ads', 'int')}${fld('categoria_servicios', 'Categoría de servicios', 'text')}
    </div></fieldset>
    <fieldset data-grupo="lat"><legend>Latonería y pintura (LAT)</legend><div class="fgrid">
      ${fld('bpu_obtenidos', 'BPU obtenidos', 'int')}${fld('bpu_obtenidos_ads', 'BPU obtenidos por Ads', 'int')}
    </div></fieldset>
    <fieldset data-grupo="repuestos"><legend>Repuestos y accesorios (REP, ACC)</legend><div class="fgrid">
      ${fld('tickets_recibidos', 'Tickets recibidos', 'int')}${fld('tickets_concretados', 'Tickets concretados', 'int')}
      ${fld('categoria_repuestos', 'Categoría de repuestos', 'text')}
      <label class="f" data-field="formato_anuncio"><span>Formato del anuncio</span><input type="text" data-k="formato_anuncio" data-type="text" list="dlFormatos" value="${esc(F.formato_anuncio)}"></label>
    </div></fieldset>
    <fieldset data-grupo="t100"><legend>T100</legend><div class="fgrid">${fld('cambios_realizados', 'Cambios realizados', 'int')}</div></fieldset>
    <fieldset><legend>Ventas de la campaña</legend>
      <p class="hint" style="margin:0 0 10px">Lo que se vendió gracias a esta campaña: vehículos, repuestos, accesorios, servicios… Escribe la descripción con tus palabras; el sistema te sugiere lo que ya escribiste antes, sin llenar los catálogos. Con el monto aproximado de cada venta, el sistema calcula los ingresos y el ROAS.</p>
      <div id="ventasBox"></div>
    </fieldset>
    ${infoFieldset(F)}
    <fieldset><legend>Otros</legend><div class="fgrid">
      <label class="f wide"><span>Incentivos</span><input type="text" data-k="incentivos" data-type="text" value="${esc(F.incentivos)}"></label>
      <label class="f wide"><span>Observaciones</span><textarea data-k="observaciones" data-type="text">${esc(F.observaciones)}</textarea></label>
    </div></fieldset>
    <fieldset><legend>Imagen principal</legend>
      <p class="hint" style="margin:0 0 10px">La imagen que identifica la campaña. Haz clic en el recuadro y pega con Ctrl+V, suelta una imagen o usa “Elegir archivo”.</p>
      <div id="principalBox"></div>
    </fieldset>
    <fieldset><legend>Formatos del anuncio</legend>
      <p class="hint" style="margin:0 0 10px">Cada variación que corrió dentro de la campaña (un reel, un carrusel, un post…) con sus resultados. El sistema marca automáticamente el mejor formato. Para videos, pega una captura de la portada; en carruseles, pega las imágenes en orden.</p>
      <div id="anunciosBox"></div>
      <div class="btn-row" style="align-items:center;justify-content:space-between"><button class="btn sm" data-add-ad>+ Agregar formato</button><div id="adsSum" class="hint"></div></div>
    </fieldset>
    ${datalistsVentas()}
    <datalist id="dlFormatos">${['Post', 'Reel', 'Carrusel', ...S.cat.formatos].filter((v, i, a) => a.indexOf(v) === i).map(m => `<option value="${esc(m)}">`).join('')}</datalist>
  </div>
  <div class="modal-foot"><span class="hint">${F.fecha_registro ? 'Registrada el ' + new Date(F.fecha_registro).toLocaleString('es') : 'Los campos que no apliquen pueden quedar vacíos.'}</span>
    <div class="btn-row"><button class="btn" data-cancel>Cancelar</button><button class="btn primary" data-save-camp>Guardar campaña</button></div></div>`;
  m.dataset.kind = 'camp';
  actualizarLat(); F.ventas.forEach(sugerirMonto); renderVentas(); renderPrincipal(); renderAnuncios(); actualizarGrupos(); actualizarCosto();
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

// Lo que ya se escribió en campañas anteriores, por categoría
function historialVentas() {
  const hist = {};
  for (const c of S.campanas) for (const v of c.ventas || []) if (v.descripcion) (hist[v.categoria] ||= new Set()).add(v.descripcion);
  return hist;
}
function sugerenciasVenta(cat, hist = historialVentas()) {
  const k = catVenta(cat);
  // Vehículo nuevo: modelos del catálogo + lo escrito. Vehículo usado y demás: solo lo escrito antes (no toca el catálogo).
  return new Set(k.veh && !k.usado ? [...S.cat.modelos, ...(hist[k.v] || [])] : [...(hist[k.v] || [])]);
}
function datalistsVentas() {
  const hist = historialVentas();
  return CATEGORIAS_VENTA.map((k, i) => `<datalist id="dlVenta${i}">${[...sugerenciasVenta(k.v, hist)].sort((a, b) => a.localeCompare(b, 'es')).slice(0, 300).map(m => `<option value="${esc(m)}">`).join('')}</datalist>`).join('');
}
const claveTexto = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// Si lo escrito coincide con algo ya usado (sin importar mayúsculas, acentos o espacios), se usa la forma ya registrada
function canonizarVenta(cat, texto) {
  const k = claveTexto(texto); if (!k) return texto.trim();
  for (const v of sugerenciasVenta(cat)) if (claveTexto(v) === k) return v;
  return texto.trim().replace(/\s+/g, ' ');
}
function concForm() { return $('[data-k="concesionario"]', $('#modal'))?.value || ''; }
function actualizarLat() {
  const ok = !concForm() || tieneLat(concForm());
  const chk = $('[data-chk="departamentos"][value="LAT"]', $('#modal'));
  if (!chk) return;
  if (!ok) chk.checked = false;
  chk.disabled = !ok;
  const lab = chk.closest('.check');
  lab.classList.toggle('disabled', !ok);
  lab.title = ok ? '' : `${concForm()} no tiene latonería y pintura`;
}
function categoriasDisponibles(actual) {
  const lat = !concForm() || tieneLat(concForm());
  return CATEGORIAS_VENTA.filter(k => k.dep !== 'LAT' || lat || k.v === actual);
}
function categoriaPorDefecto() {
  const deps = $$('[data-chk="departamentos"]:checked', $('#modal')).map(x => x.value);
  return (categoriasDisponibles().find(k => deps.includes(k.dep)) || CATEGORIAS_VENTA[0]).v;
}
function montoCelda(v, i) {
  const p = precioSugerido(v), cant = Number(v.cantidad) || 1;
  let hint = '';
  if (p) {
    const sug = Math.round(p.precio * cant * 100) / 100;
    const distinto = v.monto_manual && Number(String(v.monto).replace(',', '.')) !== sug;
    const corto = x => '$' + Math.round(x).toLocaleString('en-US');
    hint = distinto
      ? `<span class="monto-hint manual">Editado · <button type="button" class="linkbtn" data-monto-cat="${i}">usar catálogo (${corto(sug)})</button></span>`
      : `<span class="monto-hint">Catálogo ${p.anio}: ${corto(p.precio)}${cant > 1 ? ' c/u' : ''}</span>`;
  } else if (v.categoria === 'Vehículo nuevo' && v.vendido_por_ads === 'Si' && v.descripcion) {
    hint = `<span class="monto-hint">Sin precio en Catálogos para ${esc(concForm() || 'este concesionario')}</span>`;
  }
  return `<input class="inp" inputmode="decimal" data-vta="${i}" data-vk="monto" value="${esc(v.monto ?? '')}" placeholder="${v.vendido_por_ads === 'Si' ? 'Monto de la venta' : 'Opcional'}">${hint}`;
}
function renderVentas() {
  const box = $('#ventasBox'); if (!box) return;
  box.innerHTML = `${F.ventas.length ? `<div class="table-wrap"><table class="veh-table"><thead><tr><th>Categoría</th><th>Descripción</th><th>Cantidad</th><th>Por Ads</th><th>Cliente</th><th>Monto USD</th><th></th></tr></thead><tbody>
    ${F.ventas.map((v, i) => { const ki = CATEGORIAS_VENTA.findIndex(k => k.v === v.categoria); const k = catVenta(v.categoria); return `<tr>
      <td style="width:170px"><select class="inp" data-vta="${i}" data-vk="categoria">${categoriasDisponibles(v.categoria).map(o => `<option ${v.categoria === o.v ? 'selected' : ''}>${o.v}</option>`).join('')}</select></td>
      <td style="min-width:170px"><input class="inp" list="dlVenta${ki < 0 ? CATEGORIAS_VENTA.length - 1 : ki}" data-vta="${i}" data-vk="descripcion" value="${esc(v.descripcion)}" placeholder="${esc(k.ph)}"></td>
      <td style="width:90px"><input class="inp" inputmode="numeric" data-vta="${i}" data-vk="cantidad" value="${esc(v.cantidad ?? '')}"></td>
      <td style="width:100px"><select class="inp" data-vta="${i}" data-vk="vendido_por_ads">${['No', 'Si'].map(o => `<option ${v.vendido_por_ads === o ? 'selected' : ''}>${o}</option>`).join('')}</select></td>
      <td style="width:120px"><select class="inp" data-vta="${i}" data-vk="tipo_cliente">${S.cat.tipo_cliente.map(o => `<option ${v.tipo_cliente === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></td>
      <td style="width:160px">${montoCelda(v, i)}</td>
      <td style="width:40px"><button class="btn sm ghost" data-rm-vta="${i}" aria-label="Quitar venta">✕</button></td></tr>`; }).join('')}
    </tbody></table></div>` : '<p class="hint" style="margin:0 0 8px">Sin ventas registradas.</p>'}
    <button class="btn sm" data-add-vta>+ Agregar venta</button>`;
}

const dropMsg = (txt) => `<span class="drop-msg">${txt} · <button class="btn sm ghost" data-pick>Elegir archivo</button></span>`;
function renderPrincipal() {
  const box = $('#principalBox'); if (!box) return;
  const p = F.principal;
  box.innerHTML = `<div class="drop drop-hero ${activeDrop === 'principal' ? 'active' : ''}" tabindex="0" data-drop="principal">
    ${p.map(id => `<div class="thumb big"><img data-img="${id}" alt=""><button class="rm" data-rm-img="principal:0" aria-label="Quitar imagen">×</button></div>`).join('')}
    ${dropMsg(p.length ? 'Pegar otra imagen reemplaza la actual' : 'Haz clic aquí y pega (Ctrl+V), o suelta una imagen')}
  </div>${p.length ? `<div class="fname">Se guardará como: ${esc(nombreFotoCampana(previewF(), 'p'))}</div>` : ''}`;
  hydrateImgs(box);
}
function renderAnuncios() {
  const box = $('#anunciosBox'); if (!box) return;
  const opts = S.cat.formatos;
  box.innerHTML = F.anuncios.map((a, i) => `<div class="piece-edit">
    <div class="piece-edit-head"><b>Formato ${i + 1}</b>
      <div class="btn-row">${i > 0 ? `<button class="btn sm ghost" data-mv-ad="${i}" aria-label="Subir formato">↑</button>` : ''}<button class="btn sm danger" data-rm-ad="${i}">Quitar</button></div></div>
    <div class="fgrid ad-fields">
      <label class="f"><span>Tipo de formato</span><select class="inp" data-ad="${i}" data-ak="formato">${opts.map(o => `<option ${a.formato === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}${opts.includes(a.formato) || !a.formato ? '' : `<option selected>${esc(a.formato)}</option>`}</select></label>
      <label class="f"><span>Nombre del anuncio</span><input class="inp" data-ad="${i}" data-ak="nombre" value="${esc(a.nombre)}" placeholder="Ej.: REEL-YARIS CROSS Humor"></label>
      <label class="f"><span>Inversión USD</span><input class="inp" inputmode="decimal" data-ad="${i}" data-ak="inversion" value="${esc(a.inversion ?? '')}"></label>
      <label class="f"><span>Conversaciones</span><input class="inp" inputmode="numeric" data-ad="${i}" data-ak="conversaciones" value="${esc(a.conversaciones ?? '')}"></label>
      <div class="f"><span>Costo por conversación</span><div class="computed" data-ad-cpc="${i}">—</div></div>
    </div>
    <div class="drop ${activeDrop === 'a' + i ? 'active' : ''}" tabindex="0" data-drop="a${i}" style="margin-top:10px">
      ${a.imagenes.map((id, ii) => `<div class="thumb"><img data-img="${id}" alt="">${a.imagenes.length > 1 ? `<span class="ord">${ii + 1}</span>` : ''}<button class="rm" data-rm-img="${i}:${ii}" aria-label="Quitar imagen">×</button></div>`).join('')}
      ${dropMsg(a.imagenes.length ? 'Pega o suelta otra imagen' : 'Haz clic aquí y pega (Ctrl+V), o suelta imágenes')}
    </div>
    ${a.imagenes.length ? `<div class="fname">Se guardará como: ${esc(nombreFotoCampana(previewF(), i, 0))}${a.imagenes.length > 1 ? ` … _${pad(a.imagenes.length)}.jpg` : ''}</div>` : ''}
  </div>`).join('') || '<p class="hint" style="margin:0 0 10px">Aún no hay formatos cargados.</p>';
  hydrateImgs(box);
  actualizarAnunciosCalc();
}
function actualizarAnunciosCalc() {
  F.anuncios.forEach((a, i) => {
    const el = $(`[data-ad-cpc="${i}"]`);
    const inv = parseNum(a.inversion), cv = parseNum(a.conversaciones);
    if (el) el.textContent = (cv > 0 && inv != null && !isNaN(inv)) ? usd(inv / cv) : '—';
  });
  const box = $('#adsSum'); if (!box) return;
  const con = F.anuncios.filter(a => parseNum(a.inversion) != null || parseNum(a.conversaciones) != null);
  if (!con.length) { box.innerHTML = ''; return; }
  const ti = sum(F.anuncios, a => parseNum(a.inversion)), tc = sum(F.anuncios, a => parseNum(a.conversaciones));
  const ci = parseNum($('[data-k="importe_gastado_usd"]', $('#modal'))?.value), cc = parseNum($('[data-k="conversaciones_obtenidas"]', $('#modal'))?.value);
  const difiere = Math.abs((ci || 0) - ti) > 0.005 || (cc || 0) !== tc;
  box.innerHTML = `Suma de formatos: <b>${usd(ti)}</b> · <b>${int(tc)}</b> conversaciones${difiere ? ` <button class="btn sm" data-use-sum>Usar como totales de la campaña</button>` : ' ✓ coincide con los totales'}`;
}
function previewF() {
  const tmp = structuredClone(F);
  leerCampos($('#modal'), tmp);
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
    if (destino === 'feed') { if (RE && RE.feed.length < 6) RE.feed.push(id); }
    else if (destino === 'ev') FE.imagenes.push(id);
    else if (destino === 'principal') F.principal = [id];
    else {
      const a = F.anuncios[Number(destino.slice(1))];
      if (a && a.imagenes.length < MAX_IMGS_FORMATO) a.imagenes.push(id);
    }
  }
  if (destino === 'feed') renderFeedEdit();
  else if (destino === 'ev') renderEvImgs();
  else if (destino === 'principal') renderPrincipal();
  else renderAnuncios();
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
  const ints = ['conversaciones_obtenidas', 'cpu_obtenidos', 'cpu_obtenidos_ads', 'bpu_obtenidos', 'bpu_obtenidos_ads', 'tickets_recibidos', 'tickets_concretados', 'cambios_realizados'];
  const nombres = { presupuesto_campana_usd: 'Presupuesto', importe_gastado_usd: 'Importe gastado', conversaciones_obtenidas: 'Conversaciones', cpu_obtenidos: 'CPU obtenidos', cpu_obtenidos_ads: 'CPU por Ads', bpu_obtenidos: 'BPU obtenidos', bpu_obtenidos_ads: 'BPU por Ads', tickets_recibidos: 'Tickets recibidos', tickets_concretados: 'Tickets concretados', cambios_realizados: 'Cambios realizados' };
  for (const k of money) if (c[k] != null && (isNaN(c[k]) || c[k] < 0)) { err.push(`${nombres[k]} debe ser un monto válido, mayor o igual a 0.`); bad.add(k); }
  for (const k of ints) if (c[k] != null && (isNaN(c[k]) || c[k] < 0 || !Number.isInteger(c[k]))) { err.push(`${nombres[k]} debe ser un número entero, mayor o igual a 0.`); bad.add(k); }
  if (c.bpu_obtenidos_ads != null && c.bpu_obtenidos != null && c.bpu_obtenidos_ads > c.bpu_obtenidos) { err.push('Los BPU por Ads no pueden ser más que los BPU obtenidos.'); bad.add('bpu_obtenidos_ads'); }
  if (c.cpu_obtenidos_ads != null && c.cpu_obtenidos != null && c.cpu_obtenidos_ads > c.cpu_obtenidos) { err.push('Los CPU por Ads no pueden ser más que los CPU obtenidos.'); bad.add('cpu_obtenidos_ads'); }
  if (c.tickets_concretados != null && c.tickets_recibidos != null && c.tickets_concretados > c.tickets_recibidos) { err.push('Los tickets concretados no pueden ser más que los recibidos.'); bad.add('tickets_concretados'); }
  if (c.importe_gastado_usd != null && c.presupuesto_campana_usd != null && c.importe_gastado_usd > c.presupuesto_campana_usd * 1.1) warn.push('El importe gastado supera el presupuesto en más de 10%.');
  const sinAnio = (c.ventas || []).filter(v => catVenta(v.categoria).usado && v.descripcion && !/\b(19|20)\d{2}\b/.test(v.descripcion));
  if (sinAnio.length) warn.push(`Estos vehículos usados no tienen año en la descripción (se recomienda “Modelo + año”): ${sinAnio.map(v => v.descripcion).join(', ')}.`);
  c.anuncios.forEach((a, i) => {
    if (a.inversion != null && (isNaN(a.inversion) || a.inversion < 0)) err.push(`Formato ${i + 1}: la inversión debe ser un monto válido, mayor o igual a 0.`);
    if (a.conversaciones != null && (isNaN(a.conversaciones) || a.conversaciones < 0 || !Number.isInteger(a.conversaciones))) err.push(`Formato ${i + 1}: las conversaciones deben ser un número entero, mayor o igual a 0.`);
  });
  if (c.concesionario && !tieneLat(c.concesionario) && c.ventas.some(v => catVenta(v.categoria).dep === 'LAT')) err.push(`${c.concesionario} no tiene latonería y pintura: quita esas ventas o cambia el concesionario.`);
  c.ventas.forEach((v, i) => {
    if (v.monto != null && (isNaN(v.monto) || v.monto < 0)) err.push(`Venta ${i + 1} (${v.categoria}): el monto debe ser un valor válido, mayor o igual a 0.`);
    if (!v.descripcion) err.push(`Venta ${i + 1} (${v.categoria}): escribe la descripción.`);
    const u = v.cantidad;
    if (u == null || isNaN(u) || u < 1 || !Number.isInteger(u)) err.push(`Venta ${i + 1} (${v.categoria}): la cantidad debe ser un número entero mayor que 0.`);
  });
  return { err, warn, bad };
}

async function guardarCampana() {
  const m = $('#modal');
  const c = structuredClone(F);
  leerCampos(m, c);
  if (!tieneLat(c.concesionario)) c.departamentos = c.departamentos.filter(d => d !== 'LAT');
  // Ventas: leer y descartar filas vacías
  c.ventas = F.ventas.map(v => ({ ...v, descripcion: canonizarVenta(v.categoria, v.descripcion || ''), cantidad: parseNum(v.cantidad), monto: parseNum(v.monto), monto_manual: !!v.monto_manual }))
    .filter(v => v.descripcion || v.cantidad != null);
  // Limpiar secciones que no aplican a los departamentos marcados
  if (!enGrupo(c.departamentos, 'servicio')) { c.cpu_obtenidos = null; c.cpu_obtenidos_ads = null; c.categoria_servicios = ''; }
  if (!enGrupo(c.departamentos, 'lat')) { c.bpu_obtenidos = null; c.bpu_obtenidos_ads = null; }
  if (!enGrupo(c.departamentos, 'repuestos')) { c.tickets_recibidos = null; c.tickets_concretados = null; c.categoria_repuestos = ''; c.formato_anuncio = ''; }
  if (!enGrupo(c.departamentos, 't100')) c.cambios_realizados = null;
  { const r = await leerResponsable(); if (r === null) return; c.info_responsable = r; }
  if (c.info_estado === 'completa' || !c.info_estado) c.info_falta = '';
  c.anuncios = F.anuncios.map(a => ({ ...a, nombre: (a.nombre || '').trim(), inversion: parseNum(a.inversion), conversaciones: parseNum(a.conversaciones) }))
    .filter(a => a.imagenes.length || a.nombre || a.inversion != null || a.conversaciones != null);
  c.principal = F.principal.slice(0, 1);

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
  F = null; FE = null; RE = null; activeDrop = null;
  const m = $('#modal');
  if (m.open) m.close();
}

async function eliminarCampana(id) {
  const c = S.campanas.find(x => x.id === id); if (!c) return;
  if (!confirm(`¿Eliminar la campaña “${c.nombre_campana}” de ${c.concesionario}?\n\nTambién se eliminarán sus vehículos y fotos. Esta acción no se puede deshacer.`)) return;
  await borrarImagenes(idsImagenesCampana(c));
  await DB.del('campanas', id);
  S.campanas = S.campanas.filter(x => x.id !== id);
  for (const e of S.eventos) if ((e.campanas_vinculadas || []).includes(id)) { e.campanas_vinculadas = e.campanas_vinculadas.filter(x => x !== id); e.updatedAt = nowIso(); await DB.put('eventos', e); }
  await marcarCambio();
  closeDrawer(); render();
  toast('Campaña eliminada');
}

/* ============================================================
   Eventos
   ============================================================ */
function renderEventos() {
  const L = S.listaEv, q = (L.q || '').trim().toLowerCase();
  const evs = S.eventos.filter(e => enRango(e.fecha_inicio, L.rango) && (L.conc === 'Todos' || e.concesionario === L.conc) &&
    (L.info === 'Todos' || estInfo(e).v === (L.info === 'sin' ? '' : L.info)) &&
    (!q || `${e.nombre_evento} ${e.info_responsable || ''} ${e.notas_promocion || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => (b.fecha_inicio || '').localeCompare(a.fecha_inicio || ''));
  $('#view').innerHTML = `
  <div class="page-head"><div><h1>Eventos</h1><p class="lead">Los eventos se registran sin métricas de resultados y aparecen en el calendario del dashboard.</p></div>
  <button class="btn primary" data-new-ev>Nuevo evento</button></div>
  <div class="filters" style="margin-bottom:14px">
    ${rangoBtn('ev', L.rango)}
    <label>Concesionario<select data-f="e.conc">${opts(S.cat.concesionarios.map(c => c.nombre), L.conc)}</select></label>
    <label>Información<select data-f="e.info">${opts([...ESTADOS_INFO.map(e => ({ v: e.v, l: e.l })), { v: 'sin', l: 'Sin registrar' }], L.info)}</select></label>
    <label>Buscar<input type="search" data-f="e.q" value="${esc(L.q || '')}" placeholder="Nombre, responsable o promoción"></label>
  </div>
  <section class="panel">
  ${evs.length ? `<div class="table-wrap"><table><thead><tr><th>Evento</th><th>Concesionario</th><th>Inicio</th><th>Fin</th><th class="num">Duración</th><th>Información</th><th class="num">Fotos</th><th></th></tr></thead>
  <tbody>${evs.map(e => `<tr><td><a href="#" data-open-ev="${e.id}">${esc(e.nombre_evento)}</a></td><td><span class="dot" style="background:${esc(colorConc(e.concesionario))}"></span>${esc(e.concesionario)}</td>
  <td>${fmtDate(e.fecha_inicio)}</td><td>${fmtDate(e.fecha_fin)}</td><td class="num">${duracion(e.fecha_inicio, e.fecha_fin)} d</td><td class="nowrap">${infoDot(e)}<span class="small">${estInfo(e).l}</span></td><td class="num">${(e.imagenes || []).length || ''}</td>
  <td><div class="row-actions"><button class="btn sm" data-edit-ev="${e.id}">Editar</button><button class="btn sm danger" data-del-ev="${e.id}">Eliminar</button></div></td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">${S.eventos.length ? 'Ningún evento coincide con los filtros.' : 'Aún no hay eventos registrados.<br><button class="btn primary" data-new-ev>Nuevo evento</button>'}</div>`}
  </section>`;
}

async function leerResponsable() {
  const m = $('#modal'), sel = $('[data-resp-sel]', m);
  if (!sel) return '';
  if (sel.value !== '__nuevo') return sel.value;
  const r = { nombre: ($('[data-resp-nom]', m).value || '').trim().replace(/\s+/g, ' '), detalle: ($('[data-resp-det]', m).value || '').trim().replace(/\s+/g, ' ') };
  if (!r.nombre) { toast('Escribe el nombre del nuevo responsable, o elige uno de la lista.', 'error'); $('[data-resp-nom]', m).focus(); return null; }
  const txt = respTxt(r);
  const igual = (S.cat.responsables || []).find(x => claveTexto(respTxt(x)) === claveTexto(txt));
  if (igual) return respTxt(igual);
  const parecidos = (S.cat.responsables || []).filter(x => claveTexto(x.nombre) === claveTexto(r.nombre));
  if (parecidos.length && !confirm(`Ya existe ${parecidos.map(x => `“${respTxt(x)}”`).join(', ')}.\n\n¿Es otra persona y quieres crear “${txt}”?`)) return null;
  S.cat.responsables.push(r);
  await kvSet('catalogos', S.cat);
  return txt;
}
function infoFieldset(o) {
  return `<fieldset><legend>Información del asesor</legend>
    <p class="hint" style="margin:0 0 10px">¿El asesor o gerente envió la información de resultados de ${o.nombre_evento !== undefined ? 'este evento' : 'esta campaña'}? Haz clic de nuevo en la opción marcada para dejarla sin registrar.</p>
    <div class="info-seg" role="group" aria-label="Estado de la información">${ESTADOS_INFO.map(e => `<button type="button" class="${o.info_estado === e.v ? 'on' : ''}" style="--ic:${e.c}" data-infoest="${e.v}" aria-pressed="${o.info_estado === e.v}"><i></i>${e.l}</button>`).join('')}</div>
    <div class="fgrid" style="margin-top:12px">
      <label class="f"><span>Responsable (asesor o gerente)</span><select class="inp" data-resp-sel><option value="">Sin responsable</option>${[...new Set([...historialResponsables(), ...(o.info_responsable ? [o.info_responsable] : [])])].map(n => `<option ${o.info_responsable === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="__nuevo">+ Agregar responsable nuevo…</option></select></label>
      <div class="f resp-nuevo" hidden><span>Nuevo responsable</span><div class="resp-nuevo-g"><input class="inp" data-resp-nom placeholder="Nombre"><input class="inp" data-resp-det placeholder="Cargo o área (opcional), ej.: RRSS · TA"></div><span class="hint" data-resp-hint>Se agregará al catálogo de responsables.</span></div>
      <label class="f wide" data-info-falta ${o.info_estado === 'parcial' || o.info_estado === 'no' ? '' : 'hidden'}><span>¿Qué faltó?</span><textarea data-k="info_falta" data-type="text" placeholder="Ej.: no enviaron las ventas de repuestos ni los tickets">${esc(o.info_falta || '')}</textarea></label>
    </div>
  </fieldset>`;
}
function abrirFormEvento(id, fecha) {
  closeDrawer();
  const base = id ? S.eventos.find(e => e.id === id) : { id: uid(), concesionario: S.f.conc !== 'Todos' ? S.f.conc : '', nombre_evento: '', fecha_inicio: fecha || '', fecha_fin: fecha || '', imagenes: [] };
  FE = structuredClone(base); FE.imagenes = FE.imagenes || []; FE.campanas_vinculadas = FE.campanas_vinculadas || [];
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
    ${infoFieldset(FE)}
    <fieldset><legend>Promoción del evento</legend><div id="evPromo"></div></fieldset>
    <fieldset><legend>Fotos del evento</legend><div id="evImgs"></div></fieldset>
  </div>
  <div class="modal-foot"><span></span><div class="btn-row"><button class="btn" data-cancel>Cancelar</button><button class="btn primary" data-save-ev>Guardar evento</button></div></div>`;
  renderEvImgs(); renderEvPromo();
  m.showModal();
}
const segHtml = (key, val, extra = '') => `<div class="seg" role="group">${['Si', 'No'].map(o => `<button type="button" class="${val === o ? 'on' : ''}" data-seg="${key}" data-val="${o}" ${extra}>${o === 'Si' ? 'Sí' : 'No'}</button>`).join('')}</div>`;
function campanasParaEvento(conc, fecha) {
  const ref = fecha ? parseIso(fecha) : new Date();
  return S.campanas.filter(c => !conc || c.concesionario === conc)
    .map(c => ({ c, d: c.fecha_lanzamiento ? Math.abs(parseIso(c.fecha_lanzamiento) - ref) : 9e15 }))
    .sort((a, b) => a.d - b.d).map(x => x.c);
}
function renderEvPromo() {
  const box = $('#evPromo'); if (!box) return;
  const conc = $('[data-k="concesionario"]', $('#modal'))?.value || FE.concesionario;
  const ini = $('[data-k="fecha_inicio"]', $('#modal'))?.value || FE.fecha_inicio;
  const vinc = FE.campanas_vinculadas.map(id => S.campanas.find(c => c.id === id)).filter(Boolean);
  const disp = campanasParaEvento(conc, ini).filter(c => !FE.campanas_vinculadas.includes(c.id));
  box.innerHTML = `
    <div class="promo-row"><span class="promo-q">¿Se promocionó?</span>${segHtml('promocionado', FE.promocionado)}</div>
    ${FE.promocionado === 'Si' ? `<div class="f" style="margin-top:12px"><span>Campañas vinculadas</span>
      <div class="link-list">${vinc.map(c => `<span class="link-chip"><span class="dot" style="background:${esc(colorConc(c.concesionario))};margin:0"></span>${esc(c.nombre_campana)} <span class="muted">${fmtDate(c.fecha_lanzamiento)}</span><button type="button" data-unlink="${c.id}" aria-label="Quitar vínculo">×</button></span>`).join('') || '<span class="hint">Ninguna campaña vinculada todavía.</span>'}</div>
      ${disp.length ? `<select class="inp" data-link-camp style="max-width:520px;margin-top:6px"><option value="">+ Vincular una campaña${conc ? ' de ' + esc(conc) : ''}…</option>${disp.slice(0, 80).map(c => `<option value="${c.id}">${fmtDate(c.fecha_lanzamiento)} · ${esc(c.nombre_campana)}</option>`).join('')}</select>` : '<span class="hint">No hay más campañas para vincular.</span>'}
    </div>` : ''}
    <div class="promo-row" style="margin-top:14px"><span class="promo-q">¿Se hizo material POP?</span>${segHtml('material_pop', FE.material_pop)}</div>
    <label class="f wide" style="margin-top:14px"><span>Detalle de la promoción</span><textarea data-k="notas_promocion" data-type="text" placeholder="Ej.: Se promocionó en historias; se imprimieron 2 pendones y volantes">${esc(FE.notas_promocion || '')}</textarea></label>`;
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
  if (e.promocionado !== 'Si') e.campanas_vinculadas = [];
  { const r = await leerResponsable(); if (r === null) return; e.info_responsable = r; }
  if (e.info_estado === 'completa' || !e.info_estado) e.info_falta = '';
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
    const fotos = [...(c.principal || []).map(id => [id, nombreFotoCampana(c, 'p')]),
      ...(c.anuncios || []).flatMap((a, ai) => a.imagenes.map((id, ii) => [id, nombreFotoCampana(c, ai, ii)]))];
    for (const [id, nombre] of fotos) {
      const blob = await getImgBlob(id); if (!blob) continue;
      const path = unico(carpetaFotos(c.fecha_lanzamiento, c.concesionario) + nombre);
      zip.file(path, blob); mapa[id] = path;
    }
  }
  for (const e of S.eventos) {
    for (const [ii, id] of (e.imagenes || []).entries()) {
      const blob = await getImgBlob(id); if (!blob) continue;
      const path = unico(carpetaFotos(e.fecha_inicio, e.concesionario, 'eventos/') + nombreFotoEvento(e, ii));
      zip.file(path, blob); mapa[id] = path;
    }
  }
  for (const [pk, porConc] of Object.entries(S.reportes)) {
    for (const [conc, r] of Object.entries(porConc)) {
      for (const [ii, id] of (r.feed || []).entries()) {
        const blob = await getImgBlob(id); if (!blob) continue;
        const path = unico(`fotos/reportes/${pk}/${safeFolder(conc)}/` + nombreFotoFeed(pk, conc, ii));
        zip.file(path, blob); mapa[id] = path;
      }
    }
  }
  const datos = { app: 'campanas-mercadeo', version: 1, exportado: nowIso(), campanas: S.campanas, eventos: S.eventos, catalogos: S.cat, info: S.info, metas: S.metas, reportes: S.reportes, recursos: S.recursos, imagenes: mapa };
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
  const camps = (datos.campanas || []).map(normalizarCampana), evs = datos.eventos || [];

  if (modo === 'reemplazar') {
    if (!confirm(`Se borrarán todos los datos actuales de este navegador y se cargarán los del respaldo (${camps.length} campañas, ${evs.length} eventos).\n\n¿Continuar?`)) return;
    for (const s of ['campanas', 'eventos', 'imagenes']) await DB.clear(s);
    imgCache.forEach(u => URL.revokeObjectURL(u)); imgCache.clear();
    for (const c of camps) { await DB.put('campanas', c); for (const id of idsImagenesCampana(c)) await leerImg(id); }
    for (const e of evs) { await DB.put('eventos', e); for (const id of idsImagenesEvento(e)) await leerImg(id); }
    if (datos.catalogos) await kvSet('catalogos', datos.catalogos);
    if (datos.info) await kvSet('info', datos.info);
    await kvSet('metas', datos.metas || {});
    await kvSet('reportes', datos.reportes || {});
    await kvSet('recursos', datos.recursos || { items: [], anios: [], borrados: {} });
    for (const porConc of Object.values(datos.reportes || {})) for (const r of Object.values(porConc)) for (const id of r.feed || []) await leerImg(id);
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
    c.responsables ||= [];
    c.precios ||= {};
    for (const [a, mods] of Object.entries(d.precios || {})) for (const [m, cs] of Object.entries(mods || {})) for (const [cn, v] of Object.entries(cs || {})) { const r = ((c.precios[a] ||= {})[m] ||= {}); if (r[cn] == null) r[cn] = v; }
    for (const x of d.responsables || []) if (!c.responsables.some(y => respTxt(y) === respTxt(x))) c.responsables.push(x);
    await kvSet('catalogos', c);
  }
  if (datos.info) {
    const i = S.info, d = datos.info;
    for (const k of ['concesionarios', 'departamentos', 'indicadores', 'formatos']) for (const [kk, v] of Object.entries(d[k] || {})) if (!i[k][kk] && v) i[k][kk] = v;
    for (const k of ['notas_archivos', 'notas_generales']) if (!i[k] && d[k]) i[k] = d[k];
    await kvSet('info', i);
  }
  // Metas: se completan las que falten
  for (const [anio, porConc] of Object.entries(datos.metas || {})) for (const [conc, m] of Object.entries(porConc)) {
    S.metas[anio] ||= {};
    if (!S.metas[anio][conc]) { S.metas[anio][conc] = m; res.nuevas++; }
  }
  await kvSet('metas', S.metas);
  // Recursos: gana la versión más reciente de cada tarjeta; las borradas no vuelven
  if (datos.recursos) {
    const R = S.recursos, X = datos.recursos;
    R.borrados = { ...(X.borrados || {}), ...(R.borrados || {}) };
    for (const a of X.anios || []) if (!R.anios.includes(a)) R.anios.push(a);
    for (const r of X.items || []) {
      if (R.borrados[r.id]) continue;
      const i = R.items.findIndex(y => y.id === r.id);
      if (i < 0) R.items.push(r); else if ((r.updatedAt || '') > (R.items[i].updatedAt || '')) R.items[i] = r;
    }
    R.items = R.items.filter(r => !R.borrados[r.id]);
    await kvSet('recursos', R);
  }
  // Textos del reporte: gana la versión más reciente
  for (const [pk, porConc] of Object.entries(datos.reportes || {})) for (const [conc, r] of Object.entries(porConc)) {
    S.reportes[pk] ||= {};
    const l = S.reportes[pk][conc];
    if (!l || (r.updatedAt || '') > (l.updatedAt || '')) {
      if (l) await borrarImagenes((l.feed || []).filter(id => !(r.feed || []).includes(id)));
      S.reportes[pk][conc] = r; for (const id of r.feed || []) if (!(await DB.get('imagenes', id))) await leerImg(id);
      res[l ? 'actualizadas' : 'nuevas']++;
    }
  }
  await kvSet('reportes', S.reportes);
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
    conversaciones_obtenidas: c.conversaciones_obtenidas, costo_por_conversacion_usd: costoConv(c) != null ? Math.round(costoConv(c) * 10000) / 10000 : null, importe_gastado_usd: c.importe_gastado_usd, presupuesto_campana_usd: c.presupuesto_campana_usd,
    cpu_obtenidos: c.cpu_obtenidos, cpu_obtenidos_ads: c.cpu_obtenidos_ads, bpu_obtenidos: c.bpu_obtenidos ?? null, bpu_obtenidos_ads: c.bpu_obtenidos_ads ?? null, tickets_recibidos: c.tickets_recibidos, tickets_concretados: c.tickets_concretados, cambios_realizados: c.cambios_realizados,
    categoria_repuestos: c.categoria_repuestos, formato_anuncio: c.formato_anuncio, categoria_servicios: c.categoria_servicios, incentivos: c.incentivos, observaciones: c.observaciones,
    unidades_vendidas: unidades(c), unidades_por_ads: unidadesAds(c), ingresos_usd: tieneMontos(c) ? ingresos(c) : null, ingresos_por_ads_usd: tieneMontosAds(c) ? ingresosAds(c) : null, roas: roasCamp(c) != null ? Math.round(roasCamp(c) * 100) / 100 : null,
    resumen_ventas: resumenVentas(c),
    informacion_asesor: estInfo(c).l, responsable_informacion: c.info_responsable || '', informacion_faltante: c.info_falta || '',
    formatos_anuncio: (c.anuncios || []).map((a, i) => `${nombreAnuncio(a, i)} [${a.formato}]`).join(' ; '),
    mejor_formato: (() => { const r = rankingAnuncios(c); return r.mejor != null ? nombreAnuncio(c.anuncios[r.mejor], r.mejor) : ''; })(),
  }));
  const hVeh = camps.flatMap(c => (c.ventas || []).map(v => ({ venta_id: v.id, registro_id: c.id, concesionario: c.concesionario, nombre_campana: c.nombre_campana, fecha_lanzamiento: c.fecha_lanzamiento, categoria: v.categoria, descripcion: v.descripcion, cantidad: v.cantidad, monto_usd: v.monto ?? null, vendido_por_ads: v.vendido_por_ads, tipo_cliente: v.tipo_cliente })));
  const hAds = camps.flatMap(c => { const r = rankingAnuncios(c); return (c.anuncios || []).map((a, i) => ({ formato_id: a.id, registro_id: c.id, concesionario: c.concesionario, nombre_campana: c.nombre_campana, fecha_lanzamiento: c.fecha_lanzamiento, nombre_anuncio: nombreAnuncio(a, i), tipo_formato: a.formato, inversion_usd: a.inversion, conversaciones: a.conversaciones, costo_por_conversacion_usd: costoAnuncio(a) != null ? Math.round(costoAnuncio(a) * 10000) / 10000 : null, mejor_formato: r.mejor === i ? 'Si' : 'No', menor_costo: r.barato === i ? 'Si' : 'No', imagenes: a.imagenes.length })); });
  const hEv = [...S.eventos].sort((a, b) => (a.fecha_inicio || '').localeCompare(b.fecha_inicio || '')).map(e => ({ evento_id: e.id, fecha_registro: e.fecha_registro ? new Date(e.fecha_registro).toLocaleString('es') : '', concesionario: e.concesionario, nombre_evento: e.nombre_evento, fecha_inicio: e.fecha_inicio, fecha_fin: e.fecha_fin, anio_inicio: e.fecha_inicio ? Number(e.fecha_inicio.slice(0, 4)) : '', mes_inicio: e.fecha_inicio ? Number(e.fecha_inicio.slice(5, 7)) : '', promocionado: e.promocionado || '', informacion_asesor: estInfo(e).l, responsable_informacion: e.info_responsable || '', informacion_faltante: e.info_falta || '', campanas_vinculadas: (e.campanas_vinculadas || []).map(id => S.campanas.find(c => c.id === id)?.nombre_campana).filter(Boolean).join(' ; '), material_pop: e.material_pop || '', detalle_promocion: e.notas_promocion || '' }));
  const hCat = [
    ...S.cat.concesionarios.map(c => ({ catalogo: 'concesionarios', valor: c.nombre, abreviatura: c.abrev, final_id_meta: c.sufijo })),
    ...S.cat.departamentos.map(d => ({ catalogo: 'departamentos', valor: d.codigo, abreviatura: '', final_id_meta: '', nombre: d.nombre })),
    ...S.cat.formatos.map(v => ({ catalogo: 'formatos', valor: v })),
    ...['Si', 'No'].map(v => ({ catalogo: 'vendido_por_ads', valor: v })),
    ...S.cat.tipo_cliente.map(v => ({ catalogo: 'tipo_cliente', valor: v })),
    ...(S.cat.responsables || []).map(r => ({ catalogo: 'responsables', valor: respTxt(r), nombre: r.nombre, abreviatura: r.detalle || '' })),
  ];
  const wb = XLSX.utils.book_new();
  const add = (rows, name, empty) => XLSX.utils.book_append_sheet(wb, rows.length ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([empty]), name);
  const hMetas = Object.entries(S.metas).flatMap(([anio, pc]) => Object.entries(pc).map(([conc, m]) => ({ anio: Number(anio), concesionario: conc, meta_nuevos: m.nuevos ?? null, meta_usados: m.usados ?? null, nuevos_por_ads: unidadesMeta(conc, Number(anio), 12, 'Vehículo nuevo'), usados_por_ads: unidadesMeta(conc, Number(anio), 12, 'Vehículo usado') })));
  add(hCamp, 'Campañas', ['registro_id']); add(hVeh, 'Ventas', ['venta_id']); add(hAds, 'Formatos', ['formato_id']); add(hEv, 'Eventos', ['evento_id']); add(hMetas, 'Metas', ['anio', 'concesionario']); add(hCat, 'Catálogos', ['catalogo', 'valor']);
  add(Object.entries(S.cat.precios || {}).flatMap(([a, mods]) => Object.entries(mods).flatMap(([m, cs]) => Object.entries(cs).map(([cn, v]) => ({ anio: Number(a), modelo: m, concesionario: cn, precio_usd: v })))), 'Precios', ['anio', 'modelo', 'concesionario', 'precio_usd']);
  add([...S.recursos.items].sort((a, b) => (a.anio || 0) - (b.anio || 0) || (a.orden ?? 0) - (b.orden ?? 0)).map(r => ({ seccion: r.anio ? `Recursos de ${r.anio}` : 'Siempre a mano', grupo: r.grupo || '', titulo: r.titulo, subtitulo: r.subtitulo || '', enlace: r.url || '' })), 'Recursos', ['seccion', 'titulo', 'enlace']);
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
      <p class="small muted">Solo los datos (sin fotos), con las hojas Campañas, Ventas, Formatos, Eventos y Catálogos. Útil para compartir reportes; no sirve para restaurar.</p>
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
  PE = null;
  const c = S.cat;
  $('#view').innerHTML = `
  <div class="page-head"><div><h1>Catálogos</h1><p class="lead">Las listas de opciones de los formularios. Si cambias el nombre de un concesionario o el código de un departamento, se actualiza en todos los registros.</p></div>
  <button class="btn primary" data-act="guardar-cat">Guardar catálogos</button></div>
  <div id="catErrors"></div>
  <div class="stack">
  <section class="panel"><h2>Concesionarios</h2>
    <div class="table-wrap"><table id="tConc"><thead><tr><th>Nombre</th><th>Abreviatura</th><th>Final del ID de Meta</th><th>Color en el calendario</th><th>Latonería y pintura</th><th></th></tr></thead>
    <tbody>${c.concesionarios.map(x => concRow(x)).join('')}</tbody></table></div>
    <button class="btn sm" data-act="add-conc" style="margin-top:8px">+ Agregar concesionario</button>
  </section>
  <section class="panel"><h2>Departamentos</h2>
    <div class="table-wrap"><table id="tDep"><thead><tr><th>Código</th><th>Nombre</th><th></th></tr></thead>
    <tbody>${c.departamentos.map(x => depRow(x)).join('')}</tbody></table></div>
    <button class="btn sm" data-act="add-dep" style="margin-top:8px">+ Agregar departamento</button>
    <p class="hint">Las secciones especiales del formulario se activan con los códigos VEN y VEU (vehículos), SER y LAT (CPU), REP y ACC (tickets) y T100 (cambios).</p>
  </section>
  <section class="panel" id="secResp"><h2>Responsables de la información</h2>
    <p class="hint" style="margin-top:-6px">Asesores y gerentes que envían los resultados. Si cambias un nombre, se actualiza en todas las campañas y eventos. Para unir duplicados, elige en “Fusionar con” el nombre correcto y guarda.</p>
    ${dupHtml()}
    <div class="table-wrap"><table id="tResp"><thead><tr><th>Nombre</th><th>Cargo o área</th><th class="num">Usos</th><th>Fusionar con</th><th></th></tr></thead>
    <tbody>${[...(c.responsables || [])].sort((a, b) => respTxt(a).localeCompare(respTxt(b), 'es')).map(respRow).join('')}</tbody></table></div>
    <button class="btn sm" data-act="add-resp" style="margin-top:8px">+ Agregar responsable</button>
  </section>
  <section class="panel" id="secPrecios">${preciosHtml()}</section>
  <div class="grid-3">
    <section class="panel"><h2>Formatos</h2><label class="f"><span>Uno por línea</span><textarea id="catFormatos" rows="6">${esc(c.formatos.join('\n'))}</textarea></label></section>
    <section class="panel"><h2>Tipos de cliente</h2><label class="f"><span>Uno por línea</span><textarea id="catClientes" rows="6">${esc(c.tipo_cliente.join('\n'))}</textarea></label></section>
    <section class="panel"><h2>Modelos de vehículo</h2><label class="f"><span>Sugerencias al registrar ventas, uno por línea</span><textarea id="catModelos" rows="6">${esc(c.modelos.join('\n'))}</textarea></label></section>
  </div></div>`;
}
function respOpts(sel, propio) {
  return `<option value="">—</option>${historialResponsables().filter(n => n !== propio).map(n => `<option ${n === sel ? 'selected' : ''}>${esc(n)}</option>`).join('')}`;
}
const respRow = (x = { nombre: '', detalle: '' }) => { const o = x.nombre ? respTxt(x) : '';
  return `<tr data-orig="${esc(o)}"><td><input class="inp" data-r="nombre" value="${esc(x.nombre)}" placeholder="Nombre"></td><td style="width:220px"><input class="inp" data-r="detalle" value="${esc(x.detalle || '')}" placeholder="Ej.: RRSS · TA"></td>
    <td class="num" style="width:70px">${o ? usosResp(o) : 0}</td><td style="width:260px">${o ? `<select class="inp" data-r="fusion">${respOpts('', o)}</select>` : '<span class="muted small">—</span>'}</td>
    <td style="width:50px"><button class="btn sm ghost" data-act="rm-row" aria-label="Quitar">✕</button></td></tr>`; };
function dupHtml() {
  const g = posiblesDuplicados();
  if (!g.length) return '';
  return `<div class="dup-box"><b>Posibles duplicados</b> · mismo nombre con distinto cargo o escritura. Revisa si son la misma persona:
    <ul>${g.map(x => { const dest = [...x].sort((a, b) => (b.detalle ? 1 : 0) - (a.detalle ? 1 : 0) || usosResp(respTxt(b)) - usosResp(respTxt(a)))[0];
      return `<li>${x.map(r => `<span class="tag">${esc(respTxt(r))} · ${usosResp(respTxt(r))}</span>`).join(' ')} <button class="btn sm" data-unificar="${esc(JSON.stringify(x.map(respTxt)))}" data-dest="${esc(respTxt(dest))}">Unificar en “${esc(respTxt(dest))}”</button></li>`; }).join('')}</ul>
    <p class="hint" style="margin:6px 0 0">“Unificar” solo prepara la fusión en la tabla; se aplica al presionar <b>Guardar catálogos</b>.</p></div>`;
}
let PE = null; // copia de trabajo de los precios mientras se edita Catálogos
function preciosAnios() {
  const set = new Set([...Object.keys(PE.p).map(Number), Math.max(ANIO_INICIO, new Date().getFullYear()), PE.anio]);
  return [...set].sort((a, b) => b - a);
}
function preciosHtml() {
  if (!PE) PE = { p: structuredClone(S.cat.precios || {}), anio: Math.max(ANIO_INICIO, new Date().getFullYear()), q: '' };
  const a = PE.anio, concs = S.cat.concesionarios, P = PE.p[a] || {};
  const modelos = [...new Set([...S.cat.modelos, ...Object.keys(P)])].sort((x, y) => x.localeCompare(y, 'es'));
  const q = claveTexto(PE.q || '');
  const vis = modelos.filter(m => !q || claveTexto(m).includes(q));
  const anterior = Object.keys(PE.p).map(Number).filter(x => x < a && Object.keys(PE.p[x] || {}).length).sort((x, y) => y - x)[0];
  const llenos = Object.values(P).reduce((n, r) => n + Object.values(r || {}).filter(v => v !== '' && v != null).length, 0);
  return `<div class="rc-head" style="margin-bottom:10px"><div><h2>Precios de vehículos nuevos (USD)</h2>
      <p class="hint" style="margin:4px 0 0">Se usan para completar el monto de las ventas por Ads y calcular el ROAS. Si un año no tiene precio, se usa el del año anterior más reciente. Al registrar una venta siempre puedes cambiar el monto a mano.</p></div>
    <div class="btn-row"><div class="rc-anios" role="tablist" aria-label="Año de precios">${preciosAnios().map(x => `<button type="button" class="${x === a ? 'on' : ''}" data-pr-anio="${x}">${x}</button>`).join('')}<button type="button" data-pr-nuevo>+ Año</button></div>
      ${anterior ? `<button type="button" class="btn sm" data-pr-copiar="${anterior}">Copiar precios de ${anterior}</button>` : ''}</div></div>
    <div class="pr-bar"><input type="search" class="inp" data-pr-q value="${esc(PE.q || '')}" placeholder="Buscar modelo…" aria-label="Buscar modelo"><span class="muted small" id="prCount">${llenos} ${llenos === 1 ? 'precio cargado' : 'precios cargados'} en ${a}</span></div>
    <div class="table-wrap pr-wrap"><table class="pr-table"><thead><tr><th>Modelo</th>${concs.map(c => `<th class="num"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.nombre)}</th>`).join('')}</tr></thead>
    <tbody>${vis.map(m => `<tr><td>${esc(m)}</td>${concs.map(c => `<td><input class="inp num" inputmode="decimal" data-pr-m="${esc(m)}" data-pr-c="${esc(c.nombre)}" value="${esc(P[m]?.[c.nombre] ?? '')}" placeholder="—" aria-label="${esc(m)} en ${esc(c.nombre)}"></td>`).join('')}</tr>`).join('') || `<tr><td colspan="${concs.length + 1}" class="muted">Ningún modelo coincide.</td></tr>`}</tbody></table></div>
    <p class="hint" style="margin:8px 0 0">Los modelos salen de la lista “Modelos de vehículo”. Los cambios de precios se guardan con <b>Guardar catálogos</b>.</p>`;
}
function limpiarPrecios(p) {
  const out = {};
  for (const [a, mods] of Object.entries(p)) for (const [m, cs] of Object.entries(mods || {})) for (const [c, v] of Object.entries(cs || {})) {
    const n = parseNum(v);
    if (n != null && !isNaN(n) && n > 0) ((out[a] ||= {})[m] ||= {})[c] = n;
  }
  return out;
}
function renderPrecios() { const el = $('#secPrecios'); if (el) el.innerHTML = preciosHtml(); }
const concRow = x => `<tr data-orig="${esc(x.nombre || '')}"><td><input class="inp" data-c="nombre" value="${esc(x.nombre || '')}"></td><td style="width:120px"><input class="inp" data-c="abrev" value="${esc(x.abrev || '')}"></td><td style="width:160px"><input class="inp" data-c="sufijo" inputmode="numeric" value="${esc(x.sufijo || '')}"></td><td style="width:150px"><input type="color" data-c="color" value="${esc(x.color || '#5A6672')}"></td><td style="width:150px"><label class="check"><input type="checkbox" data-c="latoneria" ${x.latoneria ? 'checked' : ''}>Tiene</label></td><td style="width:50px"><button class="btn sm ghost" data-act="rm-row" aria-label="Quitar">✕</button></td></tr>`;
const depRow = x => `<tr data-orig="${esc(x.codigo || '')}"><td style="width:140px"><input class="inp" data-c="codigo" value="${esc(x.codigo || '')}"></td><td><input class="inp" data-c="nombre" value="${esc(x.nombre || '')}"></td><td style="width:50px"><button class="btn sm ghost" data-act="rm-row" aria-label="Quitar">✕</button></td></tr>`;

async function guardarCatalogos() {
  const err = [];
  const lines = id => $(id).value.split('\n').map(s => s.trim()).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
  const concs = $$('#tConc tbody tr').map(tr => ({ orig: tr.dataset.orig, nombre: $('[data-c="nombre"]', tr).value.trim(), abrev: $('[data-c="abrev"]', tr).value.trim().toUpperCase(), sufijo: $('[data-c="sufijo"]', tr).value.trim(), color: $('[data-c="color"]', tr).value, latoneria: $('[data-c="latoneria"]', tr).checked }));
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
  const usadosCli = new Set(S.campanas.flatMap(c => (c.ventas || []).map(v => v.tipo_cliente)));
  for (const f of usadosCli) if (!clientes.includes(f)) err.push(`No se puede quitar el tipo de cliente “${f}”: tiene ventas registradas.`);
  if (PE) for (const [a, mods] of Object.entries(PE.p)) for (const [m, cs] of Object.entries(mods || {})) for (const [c, v] of Object.entries(cs || {})) {
    if (v === '' || v == null) continue;
    const n = parseNum(v);
    if (n == null || isNaN(n) || n < 0) err.push(`Precio de ${m} en ${c} (${a}): escribe un número válido, por ejemplo 45000.`);
  }
  // Responsables: renombres, fusiones y eliminaciones
  const resps = $$('#tResp tbody tr').map(tr => ({ orig: tr.dataset.orig, nombre: $('[data-r="nombre"]', tr).value.trim().replace(/\s+/g, ' '), detalle: $('[data-r="detalle"]', tr).value.trim().replace(/\s+/g, ' '), fusion: $('[data-r="fusion"]', tr)?.value || '' }));
  const mapaResp = {};
  for (const r of resps) if (!r.fusion && !r.nombre && r.orig) err.push(`El responsable “${r.orig}” necesita un nombre (o elige con quién fusionarlo).`);
  for (const r of resps) if (r.fusion) { const dst = resps.find(x => x.orig === r.fusion); if (!dst) err.push(`No se encontró “${r.fusion}” para fusionar.`); else if (dst.fusion) err.push(`“${r.orig}” se fusiona con “${r.fusion}”, que también se va a fusionar. Elige el nombre final directamente.`); }
  const quitados = (S.cat.responsables || []).map(respTxt).filter(n => !resps.some(r => r.orig === n));
  const usosQuitados = sum(quitados, usosResp);
  if (err.length) { $('#catErrors').innerHTML = `<ul class="err-list">${err.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`; window.scrollTo(0, 0); return; }
  if (usosQuitados && !confirm(`Quitaste ${quitados.length} ${quitados.length === 1 ? 'responsable' : 'responsables'} con ${usosQuitados} ${usosQuitados === 1 ? 'registro' : 'registros'}. Esos registros quedarán “Sin responsable”.\n\n¿Continuar?`)) return;
  for (const r of resps) if (r.orig) mapaResp[r.orig] = r.fusion ? respTxt(resps.find(x => x.orig === r.fusion)) : respTxt(r);
  for (const n of quitados) mapaResp[n] = '';
  const nuevosResp = [];
  for (const r of resps) if (!r.fusion && r.nombre && !nuevosResp.some(x => respTxt(x) === respTxt(r))) nuevosResp.push({ nombre: r.nombre, detalle: r.detalle });
  let cambiosResp = 0;
  for (const [store, lista] of [['campanas', S.campanas], ['eventos', S.eventos]]) for (const x of lista) {
    const n = x.info_responsable || '';
    if (n && n in mapaResp && mapaResp[n] !== n) { x.info_responsable = mapaResp[n]; x.updatedAt = nowIso(); await DB.put(store, x); cambiosResp++; }
  }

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
  S.cat = { concesionarios: concs.map(({ orig, ...x }) => x), departamentos: deps.map(({ orig, ...x }) => x), formatos, tipo_cliente: clientes, modelos, responsables: nuevosResp, precios: limpiarPrecios(PE ? PE.p : (S.cat.precios || {})) };
  await kvSet('catalogos', S.cat);
  await marcarCambio();
  renderCatalogos();
  toast(cambiosResp ? `Catálogos guardados · ${cambiosResp} ${cambiosResp === 1 ? 'registro actualizado' : 'registros actualizados'} con el responsable corregido` : 'Catálogos guardados');
}

/* ============================================================
   Info
   ============================================================ */
function renderInfo() {
  const ed = S.infoEdit, I = S.info;
  const txt = (val, path, rows = 2) => ed
    ? `<textarea class="inp" rows="${rows}" data-info="${path}" placeholder="Por completar">${esc(val || '')}</textarea>`
    : (val ? esc(val).replace(/\n/g, '<br>') : '<span class="blank">Por completar</span>');
  const ej = S.campanas.find(c => c.anuncios?.some(a => a.imagenes.length)) || null;
  const ejI = ej ? ej.anuncios.findIndex(a => a.imagenes.length) : 0;
  const ejemplo = ej ? nombreFotoCampana(ej, ejI, 0) : 'TP_2027-01_VEN_VEN-ENE-PRADO-AGYA_120238849228270095_CARRUSEL-02_03.jpg';
  $('#view').innerHTML = `
  <div class="page-head"><div><h1>Info</h1><p class="lead">Referencia para quien use el sistema: cómo se nombran las fotos, qué significa cada abreviatura y cómo se calculan los indicadores.</p></div>
  ${ed ? '<div class="btn-row"><button class="btn" data-act="info-cancel">Cancelar</button><button class="btn primary" data-act="info-save">Guardar información</button></div>' : '<button class="btn" data-act="info-edit">Editar información</button>'}</div>
  <div class="stack">
  <section class="panel info-section"><h2>Cómo se nombran las fotos</h2>
    <div class="prose">
    <p>Dentro del sistema cada foto tiene un identificador interno único. Al exportar un respaldo o descargar una foto, el sistema le pone un nombre legible armado con los datos de la campaña, para que se pueda ubicar desde la carpeta sin abrir el sistema.</p>
    </div>
    <h3>Fotos de campañas</h3>
    <div class="code-line">CONCESIONARIO_AÑO-MES_DEPARTAMENTOS_NOMBRE-DE-LA-CAMPAÑA_ID-META_PIEZA.jpg</div>
    <div class="parts">
      <code>CONCESIONARIO</code><span>Abreviatura del concesionario (ver tabla de concesionarios abajo).</span>
      <code>AÑO-MES</code><span>Año y mes de la fecha de lanzamiento de la campaña.</span>
      <code>DEPARTAMENTOS</code><span>Códigos de los departamentos marcados, unidos con guion (por ejemplo REP-SER).</span>
      <code>NOMBRE</code><span>Nombre de la campaña en mayúsculas, sin acentos ni espacios, recortado a 40 caracteres.</span>
      <code>ID-META</code><span>Identificador de la campaña en Meta. Si no se cargó, dice SIN-ID.</span>
      <code>PIEZA</code><span>PRINCIPAL para la imagen principal. Para los formatos del anuncio: el tipo de formato y su número dentro de la campaña (REEL-01, CARRUSEL-02, POST-ESTATICO-03), seguido del número de imagen (01, 02, 03…; en un carrusel, el orden de las tarjetas).</span>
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
    <div class="table-wrap"><table><thead><tr><th>Abreviatura</th><th>Concesionario</th><th>Final del ID de Meta</th><th>Latonería y pintura</th><th>Notas</th></tr></thead>
    <tbody>${S.cat.concesionarios.map(c => `<tr><td><span class="dot" style="background:${esc(c.color)}"></span><b>${esc(c.abrev)}</b></td><td>${esc(c.nombre)}</td><td>${esc(c.sufijo) || '<span class="blank">—</span>'}</td><td>${c.latoneria ? 'Sí' : 'No'}</td><td>${txt(I.concesionarios[c.nombre], 'concesionarios.' + c.nombre)}</td></tr>`).join('')}</tbody></table></div>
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
    <h3 style="margin-top:14px">Imágenes de una campaña</h3>
    <div class="table-wrap"><table><thead><tr><th>Pieza</th><th>En el nombre del archivo</th><th>Qué se sube</th></tr></thead><tbody>
      <tr><td>Imagen principal</td><td><code>PRINCIPAL</code></td><td>Una imagen que identifica la campaña.</td></tr>
      <tr><td>Formato del anuncio</td><td><code>REEL-01_01</code>, <code>CARRUSEL-02_03</code>…</td><td>Cada variación que corrió en la campaña, con su inversión y conversaciones. Para videos, una captura de la portada; en carruseles, las imágenes en orden.</td></tr>
    </tbody></table></div>
    <h3 style="margin-top:14px">Mejor formato</h3>
    <p class="prose">Cuando una campaña tiene dos o más formatos con conversaciones, el sistema marca con <b>★ Mejor formato</b> el que generó más conversaciones (si empatan, el de menor costo), y con <b>Menor costo</b> el de menor costo por conversación, si es otro.</p>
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
   Evaluación de métricas (reporte en slides)
   ============================================================ */
const SLIDE_W = 1280, SLIDE_H = 720;
const pct = x => (x == null || !isFinite(x)) ? '—' : Math.round(x * 100) + '%';
const fmtNum = x => Number(x).toLocaleString('en-US', { maximumFractionDigits: 1 });
const listaY = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1];

function repFiltros() {
  if (!S.rep) {
    let g = {};
    try { g = JSON.parse(localStorage.getItem('repFiltros') || '{}'); } catch { }
    const hoy = new Date();
    const anio = Number(g.anio) || new Date().getFullYear();
    const mes = hoy.getFullYear() === anio ? hoy.getMonth() + 1 : 1;
    S.rep = { anio, desde: Number(g.desde) || mes, hasta: Number(g.hasta) || mes, conc: g.conc || 'Todos', dep: g.dep || 'Todos', modo: g.modo === 'resumen' ? 'resumen' : 'detalle', page: 0 };
  }
  return S.rep;
}
function guardarRepFiltros() {
  try { const { anio, desde, hasta, conc, dep, modo } = S.rep; localStorage.setItem('repFiltros', JSON.stringify({ anio, desde, hasta, conc, dep, modo })); } catch { }
}
const periodoKey = R => `${R.anio}-${pad(R.desde)}_${R.anio}-${pad(R.hasta)}`;
function periodoTxt(R) {
  if (R.desde === 1 && R.hasta === 12) return `Año ${R.anio}`;
  if (R.desde === R.hasta) return `${MESES[R.desde - 1]} ${R.anio}`;
  return `${MESES[R.desde - 1]} – ${MESES[R.hasta - 1]} ${R.anio}`;
}
// El período anterior de la misma duración (para comparar)
function periodoAnterior(R) {
  const len = R.hasta - R.desde + 1;
  let d = R.desde - len, h = R.desde - 1, a = R.anio;
  if (d < 1) { d += 12; h += 12; a -= 1; }
  return { anio: a, desde: d, hasta: h, conc: R.conc, dep: R.dep };
}
function campanasPeriodo(R, conc) {
  return S.campanas.filter(c => anioDe(c) === R.anio && mesDe(c) >= R.desde && mesDe(c) <= R.hasta &&
    (!conc || c.concesionario === conc) && (R.dep === 'Todos' || (c.departamentos || []).includes(R.dep)))
    .sort((a, b) => (a.fecha_lanzamiento || '').localeCompare(b.fecha_lanzamiento || ''));
}
function eventosPeriodo(R, conc) {
  if (R.dep !== 'Todos') return [];
  return S.eventos.filter(e => e.fecha_inicio && Number(e.fecha_inicio.slice(0, 4)) === R.anio && Number(e.fecha_inicio.slice(5, 7)) >= R.desde && Number(e.fecha_inicio.slice(5, 7)) <= R.hasta && (!conc || e.concesionario === conc))
    .sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio));
}
const itemsInfo = (R, conc) => [...campanasPeriodo(R, conc), ...eventosPeriodo(R, conc)];
function franjaInfo(items) {
  if (!items.length) return '';
  const t = conteoInfo(items);
  return `<div class="sl-info"><span class="sl-info-h">Información de asesores</span>${ESTADOS_INFO.map(e => `<span class="sl-info-c" style="--ic:${e.c}"><i></i><b>${t[e.v]}</b> ${e.l.toLowerCase()}</span>`).join('')}${t[''] ? `<span class="sl-info-c" style="--ic:${SIN_INFO.c}"><i></i><b>${t['']}</b> sin registrar</span>` : ''}</div>`;
}
const concesReporte = R => S.cat.concesionarios.filter(c => R.conc === 'Todos' || c.nombre === R.conc);

function statsConc(R, conc) {
  const cs = campanasPeriodo(R, conc);
  const ventas = cs.flatMap(c => c.ventas || []);
  const cat = (...k) => ventas.filter(v => k.includes(v.categoria));
  const cant = l => sum(l, v => v.cantidad), ads = l => l.filter(v => v.vendido_por_ads === 'Si');
  const s = {
    cs, n: cs.length,
    inv: sum(cs, c => c.importe_gastado_usd), pres: sum(cs, c => c.presupuesto_campana_usd), conv: sum(cs, c => c.conversaciones_obtenidas),
    nuevos: cant(cat('Vehículo nuevo')), nuevosAds: cant(ads(cat('Vehículo nuevo'))), ingNuevos: sum(cat('Vehículo nuevo'), v => v.monto), montoNuevos: cat('Vehículo nuevo').some(v => v.monto != null),
    usados: cant(cat('Vehículo usado')), usadosAds: cant(ads(cat('Vehículo usado'))), ingUsados: sum(cat('Vehículo usado'), v => v.monto), montoUsados: cat('Vehículo usado').some(v => v.monto != null),
    rep: cant(cat('Repuesto', 'Accesorio')), ingRep: sum(cat('Repuesto', 'Accesorio'), v => v.monto),
    tkR: sum(cs, c => c.tickets_recibidos), tkC: sum(cs, c => c.tickets_concretados),
    cpu: sum(cs, c => c.cpu_obtenidos), cpuAds: sum(cs, c => c.cpu_obtenidos_ads),
    bpu: sum(cs, c => c.bpu_obtenidos), bpuAds: sum(cs, c => c.bpu_obtenidos_ads),
    ser: cant(cat('Servicio')), lat: cant(cat('Latonería y pintura')),
    ing: sum(ventas, v => v.monto), hayMontos: ventas.some(v => v.monto != null), ingAds: sum(ads(ventas), v => v.monto),
  };
  s.cpc = s.conv ? s.inv / s.conv : null;
  s.roas = roas(s.ingAds, s.inv);
  return s;
}

function slidesReporte(R) {
  const L = [{ tipo: 'portada', titulo: 'Portada' }];
  if (R.modo === 'resumen') {
    // Resumen: solo datos sumados, sin el desglose de cada campaña
    const cc = concesReporte(R);
    if (cc.length > 1) L.push({ tipo: 'grupo', titulo: 'Resumen por concesionario' });
    for (const c of cc) {
      L.push({ tipo: 'ventas', conc: c.nombre, titulo: `${c.nombre} · Ventas del período` });
      L.push({ tipo: 'balance', conc: c.nombre, titulo: `${c.nombre} · Balance de campañas` });
      L.push({ tipo: 'recom', conc: c.nombre, titulo: `${c.nombre} · Recomendaciones` });
    }
    return L;
  }
  for (const cc of concesReporte(R)) {
    L.push({ tipo: 'ventas', conc: cc.nombre, titulo: `${cc.nombre} · Ventas del período` });
    for (const c of campanasPeriodo(R, cc.nombre)) L.push({ tipo: 'cvc', conc: cc.nombre, camp: c.id, titulo: `${cc.nombre} · ${c.nombre_campana}` });
    if (itemsInfo(R, cc.nombre).length) L.push({ tipo: 'info', conc: cc.nombre, titulo: `${cc.nombre} · Comunicación con asesores` });
    L.push({ tipo: 'recom', conc: cc.nombre, titulo: `${cc.nombre} · Recomendaciones` });
  }
  return L;
}

/* ---------- Texto libre con viñetas y **negritas** ---------- */
function fmtTexto(t) {
  const lineas = String(t || '').split('\n');
  let out = '', lista = false;
  const inline = l => esc(l).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  for (const raw of lineas) {
    const l = raw.trim();
    const m = l.match(/^([-•*]|\d+[.)])\s+(.*)$/);
    if (m) { if (!lista) { out += '<ul>'; lista = true; } out += `<li>${inline(m[2])}</li>`; continue; }
    if (lista) { out += '</ul>'; lista = false; }
    if (l) out += `<p>${inline(l)}</p>`;
  }
  if (lista) out += '</ul>';
  return out;
}

/* ---------- Slides ---------- */
function slideMarco(contenido, { acc = 'var(--ink)', titulo = '', sub = '', i, N, R, extraCls = '', headExtra = '' }) {
  return `<div class="slide ${extraCls}" style="--acc:${acc}">
    ${titulo ? `<header class="sl-head"><div><h2 class="sl-title">${titulo}</h2>${sub ? `<p class="sl-sub">${sub}</p>` : ''}</div>${headExtra}</header>` : ''}
    <div class="sl-body fit-box"><div class="fit">${contenido}</div></div>
    <footer class="sl-foot"><span>Evaluación de campañas · ${esc(periodoTxt(R))}${R.dep !== 'Todos' ? ' · ' + esc(R.dep) : ''}</span><span>${i + 1} / ${N}</span></footer>
  </div>`;
}

function slidePortada(R, i, N) {
  const cc = concesReporte(R);
  const tot = cc.map(c => statsConc(R, c.nombre));
  const inv = sum(tot, s => s.inv), conv = sum(tot, s => s.conv), ing = sum(tot, s => s.ingAds), n = sum(tot, s => s.n);
  const cards = cc.map((c, k) => { const s = tot[k];
    return `<div class="pt-conc" style="--acc:${esc(c.color)}">
      <div class="pt-conc-h"><span class="pt-ab">${esc(c.abrev || '')}</span><b>${esc(c.nombre)}</b></div>
      ${s.n ? `<ul>${s.cs.slice(0, 5).map(x => `<li>${esc(x.nombre_campana)}</li>`).join('')}${s.n > 5 ? `<li class="muted">y ${s.n - 5} más</li>` : ''}</ul>` : '<p class="muted">Sin campañas en el período</p>'}
      <div class="pt-mini"><span>${usd(s.inv)}</span><span>${int(s.conv)} conv.</span></div></div>`; }).join('');
  const body = `<div class="pt">
    <div class="pt-hero"><p class="pt-kicker">${R.modo === 'resumen' ? (R.desde === 1 && R.hasta === 12 ? 'Resumen anual de campañas' : 'Resumen de campañas') : 'Evaluación de campañas'}</p><h1 class="pt-title">${esc(periodoTxt(R))}</h1>
      <p class="pt-meta">${R.conc === 'Todos' ? 'Todos los concesionarios' : esc(R.conc)}${R.dep !== 'Todos' ? ' · Departamento ' + esc(R.dep) : ''} · Meta Ads</p></div>
    <div class="pt-totals">
      <div><span>Campañas</span><b>${int(n)}</b></div><div><span>Inversión</span><b>${usd(inv)}</b></div>
      <div><span>Conversaciones</span><b>${int(conv)}</b></div><div><span>Costo por conversación</span><b>${conv ? usd(inv / conv) : '—'}</b></div>
      <div class="dark"><span>ROAS</span><b>${fmtRoas(roas(ing, inv))}</b></div></div>
    <div class="pt-concs" style="--n:${Math.min(cc.length, 4)}">${cards}</div></div>`;
  return slideMarco(body, { i, N, R, extraCls: 'sl-portada' });
}

// Resumen: comparación de todos los concesionarios
function slideGrupo(R, i, N) {
  const cc = concesReporte(R), st = cc.map(c => statsConc(R, c.nombre));
  const ev = c => eventosPeriodo(R, c).length;
  const fila = (nombre, color, s, e, tot) => `<tr class="${tot ? 'sl-tot' : ''}"><td>${color ? `<span class="dot" style="background:${esc(color)}"></span>` : ''}${esc(nombre)}</td>
    <td class="num">${int(s.n)}</td><td class="num">${int(e)}</td><td class="num">${usd(s.inv)}</td><td class="num">${int(s.conv)}</td><td class="num">${s.conv ? usd(s.inv / s.conv) : '—'}</td>
    <td class="num">${int(s.nuevos + s.usados)}</td><td class="num">${int(s.nuevosAds + s.usadosAds)}</td><td class="num">${s.ingAds ? usd(s.ingAds) : '—'}</td><td class="num"><b>${fmtRoas(roas(s.ingAds, s.inv))}</b></td></tr>`;
  const T = { n: sum(st, x => x.n), inv: sum(st, x => x.inv), conv: sum(st, x => x.conv), nuevos: sum(st, x => x.nuevos), usados: sum(st, x => x.usados), nuevosAds: sum(st, x => x.nuevosAds), usadosAds: sum(st, x => x.usadosAds), ingAds: sum(st, x => x.ingAds) };
  const body = `<table class="sl-table sl-grupo"><thead><tr><th>Concesionario</th><th class="num">Campañas</th><th class="num">Eventos</th><th class="num">Inversión</th><th class="num">Conv.</th><th class="num">Costo/conv.</th><th class="num">Vehículos</th><th class="num">Por Ads</th><th class="num">Ventas Ads</th><th class="num">ROAS</th></tr></thead>
    <tbody>${cc.map((c, k) => fila(c.nombre, c.color, st[k], ev(c.nombre))).join('')}${fila('Total del grupo', '', T, sum(cc, c => ev(c.nombre)), true)}</tbody></table>`;
  return slideMarco(body, { titulo: 'Resumen <b>por concesionario</b>', sub: `Datos sumados de todas las campañas · ${esc(periodoTxt(R))}`, i, N, R });
}
// Resumen: balance de campañas de un concesionario (sin desglose campaña por campaña)
function slideBalance(R, conc, i, N) {
  const ci = concInfo(conc), s = statsConc(R, conc), evs = eventosPeriodo(R, conc);
  const ads = s.cs.flatMap(c => c.anuncios || []);
  const fm = {};
  for (const a of ads) { const k = a.formato || 'Sin formato'; (fm[k] ||= { n: 0, inv: 0, conv: 0 }); fm[k].n++; fm[k].inv += Number(a.inversion) || 0; fm[k].conv += Number(a.conversaciones) || 0; }
  const fms = Object.entries(fm).sort((a, b) => b[1].conv - a[1].conv);
  const top = [...s.cs].sort((a, b) => (b.conversaciones_obtenidas || 0) - (a.conversaciones_obtenidas || 0)).slice(0, 3);
  const mesesAct = new Set(s.cs.map(mesDe)).size;
  const info = conteoInfo(itemsInfo(R, conc)), totInfo = info.completa + info.parcial + info.no;
  const kpi = (l, v, cls = '') => `<div class="${cls}"><span>${l}</span><b>${v}</b></div>`;
  const body = `<div class="pt-totals bl-kpis">
      ${kpi('Campañas', int(s.n))}${kpi('Eventos', int(evs.length))}${kpi('Inversión', usd(s.inv))}${kpi('Conversaciones', int(s.conv))}${kpi('Costo por conversación', s.cpc != null ? usd(s.cpc) : '—')}${kpi('ROAS', fmtRoas(s.roas), 'dark')}</div>
    <div class="bl-cols">
      <div class="bl-box"><h3>Campañas con más conversaciones</h3>
        ${top.length ? top.map((c, k) => { const img = (c.principal || [])[0] || (c.anuncios || []).flatMap(a => a.imagenes)[0];
          return `<div class="bl-top"><span class="bl-rank">${k + 1}</span>${img ? `<img data-img="${img}" alt="">` : '<span class="bl-noimg"></span>'}<div><b>${esc(c.nombre_campana)}</b><small>${int(c.conversaciones_obtenidas)} conv. · ${costoConv(c) != null ? usd(costoConv(c)) : '—'} c/u · ${usd(c.importe_gastado_usd)}</small></div></div>`; }).join('') : '<p class="muted">Sin campañas en el período.</p>'}
      </div>
      <div class="bl-box"><h3>Rendimiento por formato</h3>
        ${fms.length ? `<table class="bl-fm"><thead><tr><th>Formato</th><th class="num">Piezas</th><th class="num">Conv.</th><th class="num">Costo/conv.</th></tr></thead><tbody>
          ${fms.slice(0, 6).map(([k, v], j) => `<tr class="${j === 0 ? 'best-row' : ''}"><td>${j === 0 ? '★ ' : ''}${esc(k)}</td><td class="num">${int(v.n)}</td><td class="num">${int(v.conv)}</td><td class="num">${v.conv ? usd(v.inv / v.conv) : '—'}</td></tr>`).join('')}</tbody></table>`
          : '<p class="muted">Sin formatos del anuncio cargados.</p>'}
        <div class="bl-notas">
          <p>Campañas activas en <b>${mesesAct}</b> ${mesesAct === 1 ? 'mes' : 'meses'} del período · presupuesto usado <b>${s.pres ? Math.round(s.inv / s.pres * 100) + '%' : '—'}</b></p>
          ${totInfo ? `<p>Información de asesores completa en <b>${Math.round(info.completa / totInfo * 100)}%</b> de campañas y eventos</p>` : ''}
          ${evs.length ? `<p>Eventos promocionados: <b>${evs.filter(e => e.promocionado === 'Si').length} de ${evs.length}</b></p>` : ''}
        </div>
      </div>
    </div>`;
  return slideMarco(body, { acc: ci.color, titulo: `${esc(conc)}: <b>Balance de campañas</b>`, sub: `Datos sumados · ${esc(periodoTxt(R))}`, i, N, R });
}

function slideVentas(R, conc, i, N) {
  const ci = concInfo(conc), s = statsConc(R, conc), lat = tieneLat(conc);
  const m = metaDe(conc, R.anio);
  const nMeta = unidadesMeta(conc, R.anio, R.hasta, 'Vehículo nuevo'), uMeta = unidadesMeta(conc, R.anio, R.hasta, 'Vehículo usado');
  const card = (num, unidad, titulo, sub = '', cls = '') => `<div class="vc ${cls}"><div class="vc-top"><span class="vc-num">${int(num)}</span><span class="vc-unit">${unidad}</span></div><div class="vc-title">${titulo}</div>${sub ? `<div class="vc-sub">${sub}</div>` : ''}</div>`;
  const repNum = s.rep || s.tkC;
  const serNum = s.cpu || s.ser, latNum = s.bpu || s.lat;
  const cards = `
    ${card(s.nuevos, 'unidades', 'Vehículos nuevos', `Ingresos aprox.: ${s.montoNuevos ? usd(s.ingNuevos) : '—'}${s.nuevosAds ? `<br>Por Ads: ${int(s.nuevosAds)}` : ''}`)}
    ${card(s.usados, 'unidades', 'Vehículos usados', `Ingresos aprox.: ${s.montoUsados ? usd(s.ingUsados) : '—'}${s.usadosAds ? `<br>Por Ads: ${int(s.usadosAds)}` : ''}`)}
    ${card(repNum, s.rep || !s.tkC ? 'ventas' : 'tickets', 'Repuestos', s.tkR ? `Tickets: ${int(s.tkC)} de ${int(s.tkR)} concretados` : '')}
    <div class="vc-pair ${lat ? 'two' : ''}">
      ${card(serNum, s.cpu || !s.ser ? 'CPU’s' : 'ventas', 'Servicios', s.cpuAds ? `Por Ads: ${int(s.cpuAds)}` : '', 'sm')}
      ${lat ? card(latNum, s.bpu || !s.lat ? 'BPU’s' : 'ventas', 'Latonería', s.bpuAds ? `Por Ads: ${int(s.bpuAds)}` : '', 'sm') : ''}
    </div>
    <div class="vc dark vc-roas"><div class="vc-kicker">ROAS del período</div><div class="vc-roasv">${fmtRoas(s.roas)}</div>
      <div class="vc-sub">${s.roas != null ? 'Generados por cada $1 invertido' : 'Carga montos en las ventas para calcularlo'}</div>
      <div class="vc-lines"><p>Inversión total: <b>${usd(s.inv)}</b></p><p>Ingresos totales: <b>${s.hayMontos ? usd(s.ing) : '—'}</b></p><p>Conversaciones: <b>${int(s.conv)}</b> · Costo/conv.: <b>${s.cpc != null ? usd(s.cpc) : '—'}</b></p></div></div>`;
  const body = `<div class="sl-ventas">${cards}</div>
    <div class="sl-metas"><div class="sl-metas-h">Avance contra la meta anual · vendidos por Ads, enero – ${MESES[R.hasta - 1].toLowerCase()}</div>
      <div class="sl-metas-g">${barraMeta(nMeta, m.nuevos, 'Nuevos')}${barraMeta(uMeta, m.usados, 'Usados')}</div></div>`;
  return slideMarco(body, { acc: ci.color, titulo: `${esc(conc)}: <b>Ventas del período</b>`, sub: `Ventas atribuidas a campañas digitales · ${esc(periodoTxt(R))}`, i, N, R, headExtra: franjaInfo(itemsInfo(R, conc)) });
}

function slideCvc(R, conc, campId, i, N) {
  const c = S.campanas.find(x => x.id === campId), ci = concInfo(conc);
  const deps = (c.departamentos || []).join('-') || 'Campaña';
  const ads = c.anuncios || [];
  const { mejor, barato } = rankingAnuncios(c);
  let body;
  if (!ads.length) {
    const img = (c.principal || [])[0];
    body = `<div class="cvc-empty">${img ? `<div class="cvc-hero"><img data-img="${img}" alt=""></div>` : ''}
      <div class="cvc-kpis">
        <div><span>Inversión</span><b>${usd(c.importe_gastado_usd)}</b></div><div><span>Conversaciones</span><b>${int(c.conversaciones_obtenidas)}</b></div>
        <div><span>Costo por conversación</span><b>${costoConv(c) != null ? usd(costoConv(c)) : '—'}</b></div><div><span>Presupuesto</span><b>${usd(c.presupuesto_campana_usd)}</b></div>
        <p class="hint">Esta campaña no tiene formatos del anuncio cargados. Agrégalos en la campaña para ver la comparación de costo vs. conversión.</p></div></div>`;
  } else {
    const cards = ads.map((a, k) => {
      const cls = k === mejor ? 'best' : k === barato ? 'cheap' : '';
      const flag = k === mejor ? '<span class="ad-flag">★ Mejor formato</span>' : k === barato ? '<span class="ad-flag">Menor costo</span>' : '';
      return `<div class="ad-card ${cls}">${flag}${a.imagenes.length ? `<div class="ad-img"><img data-img="${a.imagenes[0]}" alt="">${a.imagenes.length > 1 ? `<span class="ad-count">${a.imagenes.length} imágenes</span>` : ''}</div>` : '<div class="ad-img empty-img">Sin imagen</div>'}
        <div class="ad-body"><div class="ad-name">${esc(nombreAnuncio(a, k))}</div><span class="tag outline">${esc(a.formato)}</span></div></div>`;
    }).join('');
    const ti = sum(ads, a => a.inversion), tc = sum(ads, a => a.conversaciones);
    const tabla = `<table class="cvc sl-table"><thead><tr><th>Formato</th><th class="num">Inversión</th><th class="num">Costo/conv.</th><th class="num">Conversaciones</th></tr></thead><tbody>
      ${ads.map((a, k) => `<tr class="${k === mejor ? 'best-row' : ''}"><td><span class="cvc-name">${a.imagenes.length ? `<img data-img="${a.imagenes[0]}" alt="">` : '<span class="cvc-noimg"></span>'}<span>${k === mejor ? '★ ' : ''}${esc(nombreAnuncio(a, k))}<small>${esc(a.formato)}</small></span></span></td>
        <td class="num">${a.inversion != null ? usd(a.inversion) : '—'}</td><td class="num">${costoAnuncio(a) != null ? usd(costoAnuncio(a)) : '—'}</td><td class="num">${a.conversaciones != null ? int(a.conversaciones) : '—'}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>Total</td><td class="num">${usd(ti)}</td><td class="num">${tc ? usd(ti / tc) : '—'}</td><td class="num">${int(tc)}</td></tr></tfoot></table>`;
    body = `<div class="cvc-cards" style="--n:${Math.min(ads.length, 5)}">${cards}</div>${tabla}`;
  }
  const vs = c.ventas || [];
  if (vs.length) {
    const grupos = CATEGORIAS_VENTA.map(k => ({ k, items: vs.filter(v => v.categoria === k.v) })).filter(g => g.items.length);
    body += `<div class="cvc-ventas"><span class="muted">Ventas de la campaña:</span>${grupos.map(g => `<span class="venta-chip"><b>${int(sum(g.items, v => v.cantidad))}</b>${esc(g.k.pl)}</span>`).join('')}
      <span class="muted small">${esc(vs.map(v => v.descripcion).filter(Boolean).slice(0, 6).join(' · '))}</span></div>`;
  }
  return slideMarco(body, { acc: ci.color, titulo: `${esc(deps)}: <b>Costo vs. conversión</b>`, sub: `${esc(c.nombre_campana)} · ${esc(conc)} · ${fmtDate(c.fecha_lanzamiento)} – ${fmtDate(c.fecha_cierre)}`, i, N, R });
}

function slideRecom(R, conc, i, N) {
  const ci = concInfo(conc), r = (S.reportes[periodoKey(R)] || {})[conc] || {};
  const vacio = '<p class="q-empty">Sin texto todavía. Usa “Editar recomendaciones”.</p>';
  const q = (ico, titulo, html) => `<section class="q"><h3 class="q-h"><span class="q-ico">${ico}</span>${titulo}</h3><div class="q-body fit-box"><div class="fit q-text">${html}</div></div></section>`;
  const feed = (r.feed || []);
  const feedHtml = feed.length ? `<div class="q-feed n${Math.min(feed.length, 4)}">${feed.slice(0, 6).map(id => `<img data-img="${id}" alt="Captura del feed">`).join('')}</div>` : '<p class="q-empty">Sin captura del feed.</p>';
  const body = `<div class="sl-recom" data-rep-edit="${esc(conc)}" title="Clic para editar">
    ${q('✦', 'Resumen ejecutivo', r.resumen ? fmtTexto(r.resumen) : vacio)}
    ${q('➜', 'Recomendaciones de contenido', r.contenido ? fmtTexto(r.contenido) : vacio)}
    <section class="q q-feed-box"><h3 class="q-h"><span class="q-ico">▦</span>Feed</h3><div class="q-body">${feedHtml}</div></section>
    ${q('✎', 'Recomendaciones de diseño', r.diseno ? fmtTexto(r.diseno) : vacio)}
  </div>`;
  return slideMarco(body, { acc: ci.color, titulo: `${esc(conc)}: <b>Recomendaciones</b>`, sub: esc(periodoTxt(R)), i, N, R });
}

function slideInfo(R, conc, i, N) {
  const ci = concInfo(conc), items = itemsInfo(R, conc), t = conteoInfo(items), resp = responsablesInfo(items);
  const estados = [...ESTADOS_INFO, ...(t[''] ? [SIN_INFO] : [])];
  const barra = `<div class="si-bar">${estados.filter(e => t[e.v]).map(e => `<span style="flex:${t[e.v]};background:${e.c}" title="${e.l}: ${t[e.v]}"></span>`).join('')}</div>`;
  const body = `<div class="si">
    <div class="si-left">
      <div class="si-pct"><b>${t.pct != null ? pct(t.pct) : '—'}</b><span>de la información llegó completa<br>${t.registrados} de ${items.length} con estado registrado</span></div>
      ${barra}
      <div class="si-cards">${estados.map(e => `<div class="si-card" style="--ic:${e.c}"><b>${t[e.v]}</b><span>${e.l}</span></div>`).join('')}</div>
      ${resp.length ? `<table class="sl-table si-resp"><thead><tr><th>Responsable</th><th class="num">Completa</th><th class="num">Parcial</th><th class="num">No recibida</th></tr></thead>
        <tbody>${resp.map(r => `<tr><td>${esc(r.nombre)}</td><td class="num">${r.completa}</td><td class="num">${r.parcial}</td><td class="num">${r.no}</td></tr>`).join('')}</tbody></table>` : ''}
    </div>
    <div class="si-right"><h3 class="si-h">Detalle</h3>
      <ul class="si-list">${items.map(x => { const e = estInfo(x); return `<li style="--ic:${e.c}"><i></i><div><b>${esc(tituloItem(x))}</b><span class="muted"> · ${x.nombre_evento !== undefined ? 'Evento' : esc((x.departamentos || []).join(', '))}${x.info_responsable ? ' · ' + esc(x.info_responsable) : ''}</span>
        <div class="si-est">${e.largo}${x.info_falta ? `: ${esc(x.info_falta)}` : ''}</div></div></li>`; }).join('')}</ul>
    </div></div>`;
  return slideMarco(body, { acc: ci.color, titulo: `${esc(conc)}: <b>Comunicación con asesores</b>`, sub: `Información de resultados recibida de asesores y gerentes · ${esc(periodoTxt(R))}`, i, N, R });
}
function htmlSlide(sl, i, N, R) {
  if (sl.tipo === 'portada') return slidePortada(R, i, N);
  if (sl.tipo === 'ventas') return slideVentas(R, sl.conc, i, N);
  if (sl.tipo === 'cvc') return slideCvc(R, sl.conc, sl.camp, i, N);
  if (sl.tipo === 'info') return slideInfo(R, sl.conc, i, N);
  if (sl.tipo === 'grupo') return slideGrupo(R, i, N);
  if (sl.tipo === 'balance') return slideBalance(R, sl.conc, i, N);
  return slideRecom(R, sl.conc, i, N);
}

/* ---------- Escalado y ajuste de contenido ---------- */
function escalarSlide(vp) {
  const sl = vp?.querySelector('.slide'); if (!sl) return;
  const cw = vp.clientWidth, ch = vp.clientHeight;
  const s = Math.min(cw / SLIDE_W, ch / SLIDE_H);
  sl.style.transform = `translate(${(cw - SLIDE_W * s) / 2}px, ${(ch - SLIDE_H * s) / 2}px) scale(${s})`;
}
// Si el contenido no cabe, se reduce proporcionalmente para que nunca se corte
function ajustarSlide(sl) {
  for (const el of $$('.fit', sl)) {
    el.style.transform = ''; el.style.width = '';
    const box = el.parentElement, avail = box.clientHeight;
    if (!avail) continue;
    // offsetHeight no incluye la escala: se recalcula con el ancho ampliado hasta que el contenido cabe
    let s = 1;
    box.classList.remove('cortado');
    for (let k = 0; k < 6 && el.offsetHeight * s > avail + 1; k++) {
      s = Math.max(.6, avail / el.offsetHeight);
      el.style.width = `${100 / s}%`;
      el.style.transform = `scale(${s})`;
    }
    // Si ni reducido cabe, se marca para que se note que falta texto
    if (el.offsetHeight * s > avail + 1) box.classList.add('cortado');
  }
}
async function esperarImgs(root) {
  await hydrateImgs(root);
  await Promise.all($$('img', root).map(im => im.complete ? null : new Promise(r => { im.onload = im.onerror = r; })));
}

/* ---------- Vista ---------- */
let RO_REP = null;
function renderReporte() {
  const R = repFiltros();
  const L = slidesReporte(R);
  R.page = Math.max(0, Math.min(R.page, L.length - 1));
  const meses = MESES.map((m, i) => ({ v: i + 1, l: m }));
  $('#view').innerHTML = `
  <div class="page-head">
    <div><h1>Evaluación de <b>métricas</b></h1>
    <p class="lead">Slides generados con los datos cargados. Elige el período (un mes, varios o el año completo) y preséntalos a pantalla completa.</p></div>
    <div class="filters">
      <label>Año<select data-rf="anio">${opts(aniosDisponibles(), R.anio, false)}</select></label>
      <label>Desde<select data-rf="desde">${opts(meses, R.desde, false)}</select></label>
      <label>Hasta<select data-rf="hasta">${opts(meses, R.hasta, false)}</select></label>
      <label>Concesionario<select data-rf="conc">${opts(S.cat.concesionarios.map(c => c.nombre), R.conc)}</select></label>
      <label>Departamento<select data-rf="dep">${opts(S.cat.departamentos.map(d => d.codigo), R.dep)}</select></label>
    </div>
  </div>
  <div class="rep-bar">
    <div class="btn-row"><select class="w-sel" data-rep-rapido aria-label="Período rápido"><option value="">Período rápido…</option>${['mes', 'mes_ant', 'trim', 'trim_ant', 'anio', 'anio_ant'].map(p => `<option value="${p}">${presetLbl(p)}</option>`).join('')}</select><div class="rc-anios rep-modos" role="group" aria-label="Tipo de reporte">
      <button class="${R.modo !== 'resumen' && R.desde === 1 && R.hasta === 12 ? 'on' : ''}" data-act="rep-anio" title="Todas las campañas del año, una por una">Año completo</button>
      <button class="${R.modo === 'resumen' ? 'on' : ''}" data-act="rep-resumen" title="Solo los totales del año, sin el desglose de cada campaña">Resumen anual</button>
      <button class="${R.modo !== 'resumen' && R.desde === R.hasta ? 'on' : ''}" data-act="rep-mes">Último mes</button></div></div>
    <div class="btn-row"><button class="btn sm" data-act="rep-copy" title="Copia un resumen de los datos para pegarlo en una conversación con Claude">Copiar datos del reporte</button><button class="btn sm" data-act="rep-print">Imprimir / PDF</button></div>
  </div>
  <div class="rep-stage" id="repStage">
    <div class="rep-viewport" id="repVp"></div>
    <div class="rep-nav" id="repNav"></div>
  </div>`;
  if (RO_REP) RO_REP.disconnect();
  RO_REP = new ResizeObserver(() => escalarSlide($('#repVp')));
  RO_REP.observe($('#repVp'));
  renderSlideActual();
}
async function renderSlideActual() {
  const R = repFiltros(), L = slidesReporte(R), vp = $('#repVp'); if (!vp) return;
  R.page = Math.max(0, Math.min(R.page, L.length - 1));
  const sl = L[R.page];
  vp.innerHTML = htmlSlide(sl, R.page, L.length, R);
  $('#repNav').innerHTML = `
    <button class="btn icon" data-rep-step="-1" aria-label="Slide anterior" ${R.page === 0 ? 'disabled' : ''}>‹</button>
    <span class="rep-page">Página <b>${R.page + 1}</b> de ${L.length}</span>
    <button class="btn icon" data-rep-step="1" aria-label="Slide siguiente" ${R.page === L.length - 1 ? 'disabled' : ''}>›</button>
    <select class="w-sel rep-goto" data-rep-goto aria-label="Ir al slide">${L.map((x, k) => `<option value="${k}" ${k === R.page ? 'selected' : ''}>${k + 1}. ${esc(x.titulo)}</option>`).join('')}</select>
    <span class="rep-spacer"></span>
    ${sl.tipo === 'recom' ? `<button class="btn sm primary" data-rep-edit="${esc(sl.conc)}">Editar recomendaciones</button>` : ''}
    <button class="btn sm" data-act="rep-full">${document.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa'}</button>`;
  escalarSlide(vp);
  const el = $('.slide', vp);
  await esperarImgs(el);
  ajustarSlide(el);
}
function irSlide(n) {
  const R = repFiltros(), N = slidesReporte(R).length;
  R.page = Math.max(0, Math.min(n, N - 1));
  renderSlideActual();
}
function pantallaCompleta() {
  const st = $('#repStage'); if (!st) return;
  if (document.fullscreenElement) document.exitFullscreen?.();
  else st.requestFullscreen?.().catch(() => toast('Este navegador no permitió la pantalla completa.', 'error'));
}
document.addEventListener('fullscreenchange', () => { if (S.view === 'reporte') renderSlideActual(); });

async function imprimirReporte() {
  const R = repFiltros(), L = slidesReporte(R);
  $('#printDeck')?.remove();
  const deck = document.createElement('div');
  deck.id = 'printDeck';
  deck.innerHTML = L.map((sl, i) => htmlSlide(sl, i, L.length, R)).join('');
  document.body.appendChild(deck);
  toast('Preparando el PDF…');
  await esperarImgs(deck);
  $$('.slide', deck).forEach(ajustarSlide);
  const limpiar = () => { deck.remove(); removeEventListener('afterprint', limpiar); };
  addEventListener('afterprint', limpiar);
  window.print();
}

/* ---------- Edición de recomendaciones (por concesionario y período) ---------- */
let RE = null;
const SECCIONES_REP = [['resumen', 'Resumen ejecutivo'], ['contenido', 'Recomendaciones de contenido'], ['diseno', 'Recomendaciones de diseño']];
function nombreFotoFeed(pk, conc, ii) { return `FEED_${abrevDe(conc)}_${pk}_${pad(ii + 1)}.jpg`; }
function abrirEditorReporte(conc) {
  const R = repFiltros(), pk = periodoKey(R), cur = (S.reportes[pk] || {})[conc] || {};
  RE = { pk, conc, resumen: cur.resumen || '', contenido: cur.contenido || '', diseno: cur.diseno || '', feed: [...(cur.feed || [])], sug: sugerencias(R, conc) };
  origImgs = [...RE.feed]; activeDrop = null;
  const m = $('#modal');
  m.dataset.kind = 'rep';
  m.innerHTML = `
  <div class="modal-head"><h2 style="margin:0">Recomendaciones · ${esc(conc)} · ${esc(periodoTxt(R))}</h2><button class="btn ghost" data-cancel>Cancelar</button></div>
  <div class="modal-body">
    <p class="hint" style="margin:0 0 12px">Escribe con tus palabras. Las líneas que empiezan con “-” o “•” se muestran como viñetas y el texto entre **dobles asteriscos** sale en negrita. Las sugerencias automáticas se calculan con los datos del período: insértalas y edítalas a tu gusto.</p>
    ${SECCIONES_REP.slice(0, 2).map(([k, t]) => seccionEditor(k, t)).join('')}
    <fieldset><legend>Feed</legend><p class="hint" style="margin:0 0 10px">Pega aquí la captura del feed (Ctrl+V), suéltala o usa “Elegir archivo”. Puedes agregar hasta 6.</p><div id="feedBox"></div></fieldset>
    ${seccionEditor(...SECCIONES_REP[2])}
  </div>
  <div class="modal-foot"><button class="btn sm" data-act="rep-copy-conc" data-conc="${esc(conc)}">Copiar datos de ${esc(conc)}</button>
    <div class="btn-row"><button class="btn" data-cancel>Cancelar</button><button class="btn primary" data-save-rep>Guardar</button></div></div>`;
  renderFeedEdit();
  m.showModal();
  m.scrollTop = 0;
}
function seccionEditor(k, titulo) {
  const lista = RE.sug[k] || [];
  return `<fieldset><legend>${titulo}</legend>
    <textarea class="inp rep-ta" rows="7" data-re="${k}">${esc(RE[k])}</textarea>
    <div class="rep-count" data-count="${k}">${contadorTxt(RE[k])}</div>
    ${lista.length ? `<div class="sug"><div class="sug-h"><span>Sugerencias automáticas</span><button class="btn sm ghost" data-sug-all="${k}">Insertar todas</button></div>
      <ul>${lista.map((t, i) => `<li><span>${esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</span><button class="btn sm" data-sug="${k}|${i}">Insertar</button></li>`).join('')}</ul></div>` : ''}
  </fieldset>`;
}
const MAX_CUADRANTE = 650;
function contadorTxt(t) {
  const n = String(t || '').trim().length;
  return n > MAX_CUADRANTE ? `<span class="warn-txt">${n} caracteres · recomendado hasta ${MAX_CUADRANTE}: el texto se verá reducido en el slide</span>` : `${n} / ${MAX_CUADRANTE} caracteres recomendados`;
}
function insertarSugerencia(k, texto) {
  const ta = $(`[data-re="${k}"]`, $('#modal')); if (!ta) return;
  const linea = k === 'resumen' ? texto : '• ' + texto;
  ta.value = ta.value.trim() ? ta.value.replace(/\s+$/, '') + '\n' + linea : linea;
  ta.scrollTop = ta.scrollHeight;
  const c = $(`[data-count="${k}"]`, $('#modal')); if (c) c.innerHTML = contadorTxt(ta.value);
}
function renderFeedEdit() {
  const box = $('#feedBox'); if (!box) return;
  box.innerHTML = `<div class="drop ${activeDrop === 'feed' ? 'active' : ''}" tabindex="0" data-drop="feed">
    ${RE.feed.map((id, i) => `<div class="thumb big"><img data-img="${id}" alt=""><button class="rm" data-rm-feed="${i}" aria-label="Quitar captura">×</button></div>`).join('')}
    <span class="drop-msg">${RE.feed.length ? 'Pega o suelta otra captura' : 'Haz clic aquí y pega la captura (Ctrl+V)'} · <button class="btn sm ghost" data-pick>Elegir archivo</button></span></div>`;
  hydrateImgs(box);
}
async function guardarReporte() {
  const m = $('#modal');
  const r = { feed: RE.feed.slice(0, 6), updatedAt: nowIso() };
  for (const [k] of SECCIONES_REP) r[k] = ($(`[data-re="${k}"]`, m)?.value || '').trim();
  for (const id of r.feed) if (pendingImgs.has(id)) await DB.put('imagenes', { id, blob: pendingImgs.get(id), creada: nowIso() });
  await borrarImagenes(origImgs.filter(id => !r.feed.includes(id)));
  pendingImgs.clear();
  S.reportes[RE.pk] ||= {};
  S.reportes[RE.pk][RE.conc] = r;
  await kvSet('reportes', S.reportes);
  await marcarCambio();
  cerrarModal(false);
  renderSlideActual();
  toast('Recomendaciones guardadas');
}

/* ---------- Sugerencias automáticas (reglas sobre los datos del período) ---------- */
function agruparFormatos(cs) {
  const g = {};
  for (const c of cs) {
    const r = rankingAnuncios(c);
    (c.anuncios || []).forEach((a, k) => {
      const f = a.formato || 'Sin formato';
      g[f] ||= { inv: 0, conv: 0, piezas: 0, gana: 0, sinImg: 0 };
      g[f].inv += Number(a.inversion) || 0; g[f].conv += Number(a.conversaciones) || 0; g[f].piezas++;
      if (r.mejor === k) g[f].gana++;
      if (!a.imagenes.length) g[f].sinImg++;
    });
  }
  return g;
}
function sugerencias(R, conc) {
  const s = statsConc(R, conc), P = periodoAnterior(R), p = statsConc(P, conc);
  const per = periodoTxt(R), perP = periodoTxt(P);
  const out = { resumen: [], contenido: [], diseno: [] };
  if (!s.n) {
    out.resumen.push(`Durante ${per} no hubo campañas activas de ${conc}${R.dep !== 'Todos' ? ' en ' + R.dep : ''}.`);
    return out;
  }
  // ----- Resumen ejecutivo
  out.resumen.push(`Durante ${per}, ${conc} tuvo ${s.n} ${s.n === 1 ? 'campaña activa' : 'campañas activas'} con una inversión de ${usd(s.inv)}, que generaron ${int(s.conv)} conversaciones a un costo promedio de ${s.cpc != null ? usd(s.cpc) : '—'} por conversación.`);
  if (s.n > 1) {
    const best = [...s.cs].sort((a, b) => (b.conversaciones_obtenidas || 0) - (a.conversaciones_obtenidas || 0))[0];
    if (best.conversaciones_obtenidas && s.conv) out.resumen.push(`La campaña “${best.nombre_campana}” fue la de mayor captación: ${int(best.conversaciones_obtenidas)} conversaciones (${pct(best.conversaciones_obtenidas / s.conv)} del total) a ${usd(costoConv(best))} cada una.`);
  }
  for (const c of s.cs) {
    const r = rankingAnuncios(c);
    if (r.mejor != null) { const a = c.anuncios[r.mejor]; out.resumen.push(`En “${c.nombre_campana}”, el anuncio ${nombreAnuncio(a, r.mejor)} (${a.formato}) fue el de mejor rendimiento, con ${int(a.conversaciones)} conversaciones a ${costoAnuncio(a) != null ? usd(costoAnuncio(a)) : '—'} cada una.`); }
  }
  if (p.n && s.cpc != null && p.cpc) {
    const d = (s.cpc - p.cpc) / p.cpc;
    if (Math.abs(d) >= .1) out.resumen.push(`El costo por conversación ${d < 0 ? 'bajó' : 'subió'} ${pct(Math.abs(d))} frente a ${perP} (de ${usd(p.cpc)} a ${usd(s.cpc)}).`);
  }
  if (p.n && p.conv) {
    const d = (s.conv - p.conv) / p.conv;
    if (Math.abs(d) >= .15) out.resumen.push(`Las conversaciones ${d > 0 ? 'aumentaron' : 'disminuyeron'} ${pct(Math.abs(d))} respecto a ${perP} (${int(p.conv)} → ${int(s.conv)}).`);
  }
  const vend = [];
  if (s.nuevos) vend.push(`${int(s.nuevos)} ${s.nuevos === 1 ? 'vehículo nuevo' : 'vehículos nuevos'}`);
  if (s.usados) vend.push(`${int(s.usados)} ${s.usados === 1 ? 'vehículo usado' : 'vehículos usados'}`);
  if (s.rep) vend.push(`${int(s.rep)} ventas de repuestos y accesorios`);
  if (vend.length) out.resumen.push(`Se registraron ${listaY(vend)} atribuidas a las campañas${s.hayMontos ? `, con ingresos aproximados de ${usd(s.ing)} (ROAS de ${fmtRoas(s.roas)} por cada $1 invertido)` : ''}.`);
  else if (s.conv) out.resumen.push(`No se registraron ventas atribuidas a las campañas, a pesar de las ${int(s.conv)} conversaciones generadas: conviene revisar el seguimiento comercial de esos leads.`);
  if (s.tkR) out.resumen.push(`En repuestos se recibieron ${int(s.tkR)} tickets y se concretaron ${int(s.tkC)} (${pct(s.tkC / s.tkR)} de cierre).`);
  const convRep = sum(s.cs.filter(c => (c.departamentos || []).some(d => d === 'REP' || d === 'ACC')), c => c.conversaciones_obtenidas);
  if (convRep >= 50 && !s.rep && !s.tkC) out.resumen.push(`Las campañas de repuestos generaron ${int(convRep)} conversaciones, pero no hay ventas ni tickets concretados registrados: es prioridad revisar los tiempos de respuesta y el cierre.`);
  if (s.cpu) out.resumen.push(`Se obtuvieron ${int(s.cpu)} CPU de servicio${s.cpuAds ? `, ${int(s.cpuAds)} de ellos por Ads` : ''}.`);
  if (s.bpu) out.resumen.push(`Latonería y pintura obtuvo ${int(s.bpu)} BPU${s.bpuAds ? `, ${int(s.bpuAds)} por Ads` : ''}.`);
  {
    const items = itemsInfo(R, conc), t = conteoInfo(items);
    if (t.no || t.parcial) {
      const malos = items.filter(x => ['no', 'parcial'].includes(estInfo(x).v));
      const nombres = [...new Set(malos.map(x => x.info_responsable).filter(Boolean))];
      const partes = [];
      if (t.no) partes.push(`la información de ${t.no} de ${items.length} ${items.length === 1 ? 'campaña o evento' : 'campañas y eventos'} no se recibió`);
      if (t.parcial) partes.push(`${t.parcial} ${t.parcial === 1 ? 'llegó incompleta' : 'llegaron incompletas'}`);
      out.resumen.push(`**Comunicación:** ${partes.join(' y ')}${nombres.length ? ` (responsables: ${listaY(nombres)})` : ''}; los resultados de ventas de este período pueden estar subestimados.`);
    } else if (t.registrados && t.completa === t.registrados) out.resumen.push(`**Comunicación:** se recibió la información completa de ${t.completa === 1 ? 'la única campaña o evento registrado' : `las ${t.completa} campañas y eventos registrados`}.`);
    if (t['']) out.resumen.push(`${t['']} ${t[''] === 1 ? 'campaña o evento no tiene' : 'campañas o eventos no tienen'} registrado si se recibió la información del asesor.`);
  }
  if (s.pres && s.inv / s.pres < .8) out.resumen.push(`Se ejecutó el ${pct(s.inv / s.pres)} del presupuesto asignado (${usd(s.inv)} de ${usd(s.pres)}).`);
  const m = metaDe(conc, R.anio);
  for (const [k, cat, lbl] of [['nuevos', 'Vehículo nuevo', 'nuevos'], ['usados', 'Vehículo usado', 'usados']]) {
    if (!m[k]) continue;
    const v = unidadesMeta(conc, R.anio, R.hasta, cat), resta = 12 - R.hasta, falta = m[k] - v;
    out.resumen.push(falta <= 0 ? `La meta anual de vehículos ${lbl} ya se cumplió: ${int(v)} de ${int(m[k])} vendidos por Ads.`
      : `Avance de la meta anual de ${lbl}: ${int(v)} de ${int(m[k])} vendidos por Ads (${pct(v / m[k])})${resta ? `; hacen falta ${fmtNum(falta / resta)} por mes en los ${resta} meses restantes` : ''}.`);
  }

  // ----- Contenido (por tipo de formato)
  const g = agruparFormatos(s.cs);
  const fs = Object.entries(g).filter(([, x]) => x.conv > 0);
  const totConv = sum(Object.values(g), x => x.conv), totInv = sum(Object.values(g), x => x.inv);
  const campsConFormatos = s.cs.filter(c => rankingAnuncios(c).mejor != null).length;
  if (fs.length) {
    const [bf, bx] = [...fs].sort((a, b) => b[1].conv - a[1].conv)[0];
    out.contenido.push(`**${bf}:** concentró ${pct(bx.conv / totConv)} de las conversaciones (${int(bx.conv)}) a ${usd(bx.inv / bx.conv)} cada una${bx.gana > 1 && campsConFormatos ? ` y fue el mejor formato en ${bx.gana} de ${campsConFormatos} campañas` : ''}. Priorizarlo en las próximas campañas.`);
    const baratos = fs.filter(([, x]) => x.conv >= 5).sort((a, b) => a[1].inv / a[1].conv - b[1].inv / b[1].conv);
    if (baratos.length && baratos[0][0] !== bf) out.contenido.push(`**${baratos[0][0]}:** tuvo el menor costo por conversación (${usd(baratos[0][1].inv / baratos[0][1].conv)}); sirve para ampliar el alcance con poco presupuesto.`);
    const prom = totConv ? totInv / totConv : null;
    for (const [f, x] of fs) if (prom && x.inv >= 5 && x.inv / x.conv > prom * 2) out.contenido.push(`**${f}:** costó ${fmtNum((x.inv / x.conv) / prom)} veces más por conversación que el promedio (${usd(x.inv / x.conv)} frente a ${usd(prom)}). Revisar el creativo o reducir su inversión.`);
  }
  const sinConv = s.cs.flatMap(c => (c.anuncios || []).map((a, k) => ({ a, k }))).filter(({ a }) => (Number(a.inversion) || 0) > 0 && !(Number(a.conversaciones) > 0));
  if (sinConv.length) out.contenido.push(`Los anuncios ${listaY(sinConv.slice(0, 4).map(({ a, k }) => `“${nombreAnuncio(a, k)}”`))} no generaron conversaciones pese a una inversión de ${usd(sum(sinConv, x => x.a.inversion))}: pausarlos o replantear el mensaje.`);
  const usados = new Set(Object.keys(g));
  const noProbados = S.cat.formatos.filter(f => !usados.has(f));
  if (usados.size && noProbados.length) out.contenido.push(noProbados.length === 1 ? `No se probó el formato ${noProbados[0]}; incluirlo en la próxima campaña para comparar resultados.` : `No se probaron los formatos ${listaY(noProbados)}; incluir al menos uno en la próxima campaña para comparar resultados.`);
  if (!usados.size) out.contenido.push('Carga los formatos del anuncio en cada campaña, con su inversión y conversaciones, para recibir sugerencias de contenido.');

  // ----- Diseño
  const piezas = s.cs.flatMap(c => c.anuncios || []);
  const semanas = Math.max(1, (new Date(R.anio, R.hasta, 0) - new Date(R.anio, R.desde - 1, 1)) / 864e5 / 7);
  if (piezas.length) {
    out.diseno.push(`**Cantidad de piezas:** ${piezas.length} piezas pagadas en ${s.n} ${s.n === 1 ? 'campaña' : 'campañas'}, cerca de ${fmtNum(piezas.length / semanas)} por semana.`);
    const [mf, mx] = Object.entries(g).sort((a, b) => b[1].piezas - a[1].piezas)[0];
    if (piezas.length >= 3 && mx.piezas / piezas.length >= .6) out.diseno.push(`**Variedad de formatos:** el ${pct(mx.piezas / piezas.length)} de las piezas fueron ${mf}; equilibrar el feed con otros formatos.`);
    const ganador = s.cs.map(c => ({ c, r: rankingAnuncios(c) })).filter(x => x.r.mejor != null)
      .map(x => ({ a: x.c.anuncios[x.r.mejor], k: x.r.mejor })).sort((a, b) => (b.a.conversaciones || 0) - (a.a.conversaciones || 0))[0];
    if (ganador) out.diseno.push(`**Referencia visual:** tomar el estilo de “${nombreAnuncio(ganador.a, ganador.k)}” (${ganador.a.formato}), el anuncio con más conversaciones del período, como base para las próximas piezas.`);
    const sinImg = sum(Object.values(g), x => x.sinImg);
    if (sinImg) out.diseno.push(`${sinImg} ${sinImg === 1 ? 'pieza no tiene' : 'piezas no tienen'} captura cargada; agrégalas para comparar visualmente qué funcionó.`);
  }
  const sinPrincipal = s.cs.filter(c => !(c.principal || []).length).length;
  if (sinPrincipal) out.diseno.push(`${sinPrincipal} ${sinPrincipal === 1 ? 'campaña no tiene' : 'campañas no tienen'} imagen principal.`);
  return out;
}

/* ---------- Datos en texto, para pegarlos en una conversación con Claude ---------- */
function textoDatos(R, solo) {
  const L = [`EVALUACIÓN DE CAMPAÑAS META ADS · ${periodoTxt(R)}${R.dep !== 'Todos' ? ' · Departamento ' + R.dep : ''}`, ''];
  for (const cc of concesReporte(R).filter(c => !solo || c.nombre === solo)) {
    const s = statsConc(R, cc.nombre), P = periodoAnterior(R), p = statsConc(P, cc.nombre), m = metaDe(cc.nombre, R.anio);
    L.push(`== ${cc.nombre}${tieneLat(cc.nombre) ? ' (tiene latonería y pintura)' : ''} ==`);
    L.push(`Campañas: ${s.n} | Inversión: ${usd(s.inv)} | Presupuesto: ${usd(s.pres)} | Conversaciones: ${int(s.conv)} | Costo/conv.: ${s.cpc != null ? usd(s.cpc) : '—'} | Ingresos aprox.: ${s.hayMontos ? usd(s.ing) : '—'} | ROAS: ${fmtRoas(s.roas)}`);
    L.push(`Ventas: nuevos ${s.nuevos} (${s.nuevosAds} por Ads) · usados ${s.usados} (${s.usadosAds} por Ads) · repuestos/accesorios ${s.rep} · tickets REP ${s.tkC} de ${s.tkR} · CPU ${s.cpu} (${s.cpuAds} por Ads)${tieneLat(cc.nombre) ? ` · BPU ${s.bpu} (${s.bpuAds} por Ads)` : ''}`);
    if (m.nuevos || m.usados) L.push(`Meta anual (vendidos por Ads, enero–${MESES[R.hasta - 1].toLowerCase()}): nuevos ${unidadesMeta(cc.nombre, R.anio, R.hasta, 'Vehículo nuevo')} de ${m.nuevos ?? '—'} · usados ${unidadesMeta(cc.nombre, R.anio, R.hasta, 'Vehículo usado')} de ${m.usados ?? '—'}`);
    { const t = conteoInfo(itemsInfo(R, cc.nombre)); if (t.total) L.push(`Información de asesores (campañas y eventos): ${t.completa} completa · ${t.parcial} parcial · ${t.no} no recibida · ${t['']} sin registrar`); }
    for (const e of eventosPeriodo(R, cc.nombre)) L.push(`- Evento “${e.nombre_evento}” ${fmtDate(e.fecha_inicio)}–${fmtDate(e.fecha_fin)}: promocionado ${e.promocionado || '—'}, material POP ${e.material_pop || '—'}; información: ${estInfo(e).largo}${e.info_responsable ? ` (${e.info_responsable})` : ''}${e.info_falta ? ` — faltó: ${e.info_falta}` : ''}`);
    if (p.n) L.push(`Período anterior (${periodoTxt(P)}): ${p.n} campañas · inversión ${usd(p.inv)} · ${int(p.conv)} conversaciones · costo/conv. ${p.cpc != null ? usd(p.cpc) : '—'}`);
    for (const c of s.cs) {
      const r = rankingAnuncios(c);
      L.push(`- Campaña “${c.nombre_campana}” [${(c.departamentos || []).join(', ')}] ${fmtDate(c.fecha_lanzamiento)}–${fmtDate(c.fecha_cierre)}: inversión ${usd(c.importe_gastado_usd)}, ${int(c.conversaciones_obtenidas)} conversaciones, costo/conv. ${costoConv(c) != null ? usd(costoConv(c)) : '—'}; formatos de campaña: ${(c.formatos || []).join(', ') || '—'}`);
      (c.anuncios || []).forEach((a, k) => L.push(`    · ${nombreAnuncio(a, k)} [${a.formato}]: inversión ${a.inversion != null ? usd(a.inversion) : '—'}, ${a.conversaciones != null ? int(a.conversaciones) : '—'} conv., costo/conv. ${costoAnuncio(a) != null ? usd(costoAnuncio(a)) : '—'}${k === r.mejor ? ' ★ mejor formato' : k === r.barato ? ' (menor costo)' : ''}`));
      if ((c.ventas || []).length) L.push(`    Ventas: ${c.ventas.map(v => `${v.cantidad} × ${v.descripcion} (${v.categoria}${v.monto != null ? ', ' + usd(v.monto) : ''}${v.vendido_por_ads === 'Si' ? ', por Ads' : ''})`).join('; ')}`);
      L.push(`    Información del asesor: ${estInfo(c).largo}${c.info_responsable ? ` (${c.info_responsable})` : ''}${c.info_falta ? ` — faltó: ${c.info_falta}` : ''}`);
      if (c.observaciones) L.push(`    Observaciones: ${c.observaciones}`);
      if (c.incentivos) L.push(`    Incentivos: ${c.incentivos}`);
    }
    L.push('');
  }
  L.push('Con estos datos, redacta para cada concesionario: un resumen ejecutivo, recomendaciones de contenido y recomendaciones de diseño, en el estilo de nuestra evaluación de métricas.');
  return L.join('\n');
}
async function copiarTexto(t) {
  try { await navigator.clipboard.writeText(t); }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { }
    ta.remove();
  }
  toast('Datos copiados. Pégalos en una conversación con Claude para redactar el análisis.');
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
const destinoDeDrop = el => el.dataset.drop;

document.addEventListener('click', async e => {
  if (DRP && !e.target.closest('#drpPop, [data-drp]')) cerrarRango();
  const t = e.target.closest('button, a, [data-drop], [data-rep-edit]');
  if (!t) return;
  const d = t.dataset;

  if (d.themeSet) return cambiarTema(d.themeSet);
  if (d.drp) { if (DRP && DRP.key === d.drp) return cerrarRango(); return abrirRango(d.drp, t); }
  if (d.drpPreset !== undefined) return;
  if (d.drpDay) {
    if (!DRP.picking) { DRP.desde = d.drpDay; DRP.hasta = d.drpDay; DRP.picking = true; }
    else { if (d.drpDay < DRP.desde) { DRP.hasta = DRP.desde; DRP.desde = d.drpDay; } else DRP.hasta = d.drpDay; DRP.picking = false; }
    DRP.preset = 'personalizado'; return renderRangoPop();
  }
  if (d.drpMes) { DRP.m += Number(d.drpMes); if (DRP.m < 0) { DRP.m = 11; DRP.y--; } if (DRP.m > 11) { DRP.m = 0; DRP.y++; } return renderRangoPop(); }
  if (d.drpCancel !== undefined) return cerrarRango();
  if (d.drpOk !== undefined) return aplicarRango();
  if (d.view) return go(d.view);
  if (d.unificar) {
    const nombres = JSON.parse(d.unificar);
    for (const n of nombres) if (n !== d.dest) { const tr = $$('#tResp tbody tr').find(x => x.dataset.orig === n); const selF = tr && $('[data-r="fusion"]', tr); if (selF) selF.value = d.dest; tr?.classList.add('fusion-on'); }
    toast('Listo. Revisa la tabla y presiona “Guardar catálogos” para aplicarlo.');
    return;
  }
  if (d.infoest !== undefined) {
    const o = F || FE; if (!o) return;
    o.info_estado = t.classList.contains('on') ? '' : d.infoest;
    $$('[data-infoest]', $('#modal')).forEach(b => { b.classList.toggle('on', b.dataset.infoest === o.info_estado); b.setAttribute('aria-pressed', b.dataset.infoest === o.info_estado); });
    const fl = $('[data-info-falta]', $('#modal')); if (fl) fl.hidden = !(o.info_estado === 'parcial' || o.info_estado === 'no');
    return;
  }
  if (d.repStep) return irSlide(repFiltros().page + Number(d.repStep));
  if (d.repEdit) return abrirEditorReporte(d.repEdit);
  if (d.saveRep !== undefined) return guardarReporte();
  if (d.sug) { const [k, i] = d.sug.split('|'); insertarSugerencia(k, RE.sug[k][Number(i)]); t.disabled = true; t.textContent = 'Insertada'; return; }
  if (d.sugAll) { RE.sug[d.sugAll].forEach(x => insertarSugerencia(d.sugAll, x)); $$(`[data-sug^="${d.sugAll}|"]`).forEach(b => { b.disabled = true; b.textContent = 'Insertada'; }); return; }
  if (d.rmFeed !== undefined) { e.stopPropagation(); RE.feed.splice(Number(d.rmFeed), 1); return renderFeedEdit(); }
  if (t.matches('a[data-open-camp], button[data-open-camp]')) { e.preventDefault(); return verCampana(d.openCamp); }
  if (t.matches('a[data-open-ev], button[data-open-ev]')) { e.preventDefault(); return verEvento(d.openEv); }
  if (d.day) return abrirDia(d.day);
  if (d.cal) {
    if (d.cal === 'hoy') { const n = new Date(); S.cal.anio = n.getFullYear(); S.cal.mes = n.getMonth() + 1; }
    else { let m = S.cal.mes + Number(d.cal), y = S.cal.anio; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } S.cal.mes = m; S.cal.anio = y; }
    renderCalendario();
    return;
  }
  if (d.close !== undefined) return closeDrawer();
  if (d.lbset) return lightbox(d.lbset, Number(d.i) || 0);
  if (d.wsize) { const L = cargarDiseno(); const c = L.cols, n = Math.min(L.span[d.wsize] || 1, c); L.span[d.wsize] = n >= c ? 1 : n + 1; guardarDiseno(L); return renderDashboard(); }
  if (d.wcollapse) { const L = cargarDiseno(); L.collapsed[d.wcollapse] = !L.collapsed[d.wcollapse]; guardarDiseno(L); return renderDashboard(); }
  if (d.whide) { const L = cargarDiseno(); if (!L.hidden.includes(d.whide)) L.hidden.push(d.whide); guardarDiseno(L); toast(`“${WIDGETS[d.whide].title}” oculto. Puedes mostrarlo de nuevo arriba del dashboard.`); return renderDashboard(); }
  if (d.wshow) { const L = cargarDiseno(); L.hidden = L.hidden.filter(x => x !== d.wshow); guardarDiseno(L); return renderDashboard(); }
  if (d.dcols) { const L = cargarDiseno(); L.cols = Number(d.dcols); guardarDiseno(L); return renderDashboard(); }
  if (d.handle) return;
  if (d.lbStep) return lightbox(LB.key, (LB.i + Number(d.lbStep) + LB.n) % LB.n);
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
  if (d.prAnio) { PE.anio = Number(d.prAnio); return renderPrecios(); }
  if (d.prNuevo !== undefined) {
    const sig = Math.max(...preciosAnios()) + 1, v = prompt('¿Para qué año son los precios nuevos?', String(sig));
    if (v === null) return;
    const a = Number(String(v).trim());
    if (!Number.isInteger(a) || a < 2000 || a > 2100) { toast('Escribe un año válido, por ejemplo ' + sig + '.', 'error'); return; }
    PE.p[a] ||= {}; PE.anio = a; return renderPrecios();
  }
  if (d.prCopiar) {
    const de = Number(d.prCopiar), actual = PE.p[PE.anio] || {};
    const hay = Object.values(actual).some(r => Object.values(r || {}).some(x => x !== '' && x != null));
    if (hay && !confirm(`${PE.anio} ya tiene precios. ¿Completar solo los que faltan con los de ${de}?`)) return;
    PE.p[PE.anio] ||= {};
    for (const [m, cs] of Object.entries(PE.p[de] || {})) for (const [c, x] of Object.entries(cs || {})) { const r = (PE.p[PE.anio][m] ||= {}); if (r[c] === '' || r[c] == null) r[c] = x; }
    renderPrecios(); return toast(`Precios de ${de} copiados a ${PE.anio}. Ajusta los que cambiaron y guarda.`);
  }
  if (d.verMas) {
    // Abre la pestaña con el mismo rango de fechas y concesionario del dashboard
    if (d.verMas === 'campanas') { Object.assign(S.lista, { rango: structuredClone(S.f.rango), conc: S.f.conc, dep: S.f.dep, info: 'Todos', q: '' }); }
    else { Object.assign(S.listaEv, { rango: structuredClone(S.f.rango), conc: S.f.conc, info: 'Todos', q: '' }); }
    guardarRangos(); return go(d.verMas);
  }
  if (d.montoCat !== undefined) { const v = F.ventas[Number(d.montoCat)]; v.monto_manual = false; sugerirMonto(v); return renderVentas(); }
  if (d.rcNew !== undefined) return abrirFormRecurso(null, d.rcNew ? Number(d.rcNew) : null);
  if (d.rcEdit) return abrirFormRecurso(d.rcEdit);
  if (d.rcDup) return duplicarRecurso(d.rcDup);
  if (d.rcDel) return eliminarRecurso(d.rcDel);
  if (d.rcSave !== undefined) return guardarFormRecurso();
  if (d.rcCopy) { const r = recItems().find(x => x.id === d.rcCopy); await copiarTexto(r.url); return toast('Enlace copiado'); }
  if (d.rcAnio) { S.recAnio = Number(d.rcAnio); return renderRecursos(); }
  if (d.rcNuevoAnio !== undefined) return nuevoAnioRecursos();
  if (d.rcCopiar !== undefined) return abrirCopiarAnio();
  if (d.rcCopiarOk !== undefined) return copiarAnio();
  if (d.rfColor) { RF.color = d.rfColor; $$('[data-rf-color]', $('#modal')).forEach(b => { const on = b.dataset.rfColor === d.rfColor; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }); return; }
  if (d.seg) {
    const val = t.classList.contains('on') ? '' : d.val;
    if (d.seg.startsWith('ev-')) {
      const ev = S.eventos.find(x => x.id === d.ev); if (!ev) return;
      ev[d.seg.slice(3)] = val; ev.updatedAt = nowIso();
      await DB.put('eventos', ev); await marcarCambio();
      const scroll = $('#drawer').scrollTop;
      if ($('#drawer').dataset.dia) abrirDia($('#drawer').dataset.dia); else verEvento(ev.id);
      $('#drawer').scrollTop = scroll;
      if (S.view === 'eventos') renderEventos();
      return;
    }
    if (FE) { FE.notas_promocion = $('[data-k="notas_promocion"]', $('#modal'))?.value ?? FE.notas_promocion; FE[d.seg] = val; renderEvPromo(); }
    return;
  }
  if (d.unlink) { FE.notas_promocion = $('[data-k="notas_promocion"]', $('#modal'))?.value ?? FE.notas_promocion; FE.campanas_vinculadas = FE.campanas_vinculadas.filter(x => x !== d.unlink); return renderEvPromo(); }
  if (d.addVta !== undefined) { F.ventas.push({ id: uid(), categoria: categoriaPorDefecto(), descripcion: '', cantidad: 1, vendido_por_ads: 'No', tipo_cliente: S.cat.tipo_cliente[0] || '' }); renderVentas(); $$('[data-vk="descripcion"]', $('#ventasBox')).pop()?.focus(); return; }
  if (d.rmVta) { F.ventas.splice(Number(d.rmVta), 1); return renderVentas(); }
  if (d.addAd !== undefined) {
    F.anuncios.push({ id: uid(), nombre: '', formato: S.cat.formatos[0] || 'Post estático', imagenes: [], inversion: null, conversaciones: null });
    activeDrop = 'a' + (F.anuncios.length - 1); renderAnuncios();
    $(`[data-ad="${F.anuncios.length - 1}"][data-ak="formato"]`)?.focus();
    return;
  }
  if (d.rmAd) {
    const a = F.anuncios[Number(d.rmAd)];
    if ((a.imagenes.length || a.inversion != null || a.conversaciones != null) && !confirm('¿Quitar este formato con sus imágenes y datos?')) return;
    F.anuncios.splice(Number(d.rmAd), 1); activeDrop = null; return renderAnuncios();
  }
  if (d.mvAd) { const i = Number(d.mvAd); [F.anuncios[i - 1], F.anuncios[i]] = [F.anuncios[i], F.anuncios[i - 1]]; return renderAnuncios(); }
  if (d.useSum !== undefined) {
    $('[data-k="importe_gastado_usd"]', $('#modal')).value = String(Math.round(sum(F.anuncios, a => parseNum(a.inversion)) * 100) / 100);
    $('[data-k="conversaciones_obtenidas"]', $('#modal')).value = String(sum(F.anuncios, a => parseNum(a.conversaciones)));
    actualizarCosto(); actualizarAnunciosCalc(); return;
  }
  if (d.rmImg) {
    e.stopPropagation();
    const [w, ii] = d.rmImg.split(':');
    if (w === 'principal') { F.principal = []; return renderPrincipal(); }
    F.anuncios[Number(w)].imagenes.splice(Number(ii), 1); return renderAnuncios();
  }
  if (d.rmEvimg) { e.stopPropagation(); FE.imagenes.splice(Number(d.rmEvimg), 1); return renderEvImgs(); }
  if (d.pick !== undefined) { e.stopPropagation(); return elegirArchivos(destinoDeDrop(t.closest('[data-drop]'))); }
  if (d.drop !== undefined) { activeDrop = d.drop; $$('.drop').forEach(x => x.classList.toggle('active', x === t)); t.focus(); return; }

  // Acciones generales
  const a = d.act;
  if (!a) return;
  if (a === 'guardar-carpeta') return guardarEnCarpeta();
  if (a === 'rep-full') return pantallaCompleta();
  if (a === 'rep-print') return imprimirReporte();
  if (a === 'rep-copy') return copiarTexto(textoDatos(repFiltros()));
  if (a === 'rep-copy-conc') return copiarTexto(textoDatos(repFiltros(), d.conc));
  if (a === 'rep-anio') { const R = repFiltros(); R.desde = 1; R.hasta = 12; R.modo = 'detalle'; R.page = 0; guardarRepFiltros(); return renderReporte(); }
  if (a === 'rep-resumen') { const R = repFiltros(); R.desde = 1; R.hasta = 12; R.modo = 'resumen'; R.page = 0; guardarRepFiltros(); return renderReporte(); }
  if (a === 'rep-mes') {
    const R = repFiltros(), hoy = new Date();
    // Último mes con campañas del año (o el mes actual si es el año en curso)
    const ms = S.campanas.filter(c => anioDe(c) === R.anio).map(mesDe).filter(Boolean);
    R.desde = R.hasta = hoy.getFullYear() === R.anio ? hoy.getMonth() + 1 : (ms.length ? Math.max(...ms) : 12);
    R.modo = 'detalle'; R.page = 0; guardarRepFiltros(); return renderReporte();
  }
  if (a === 'dash-reset') { if (confirm('¿Volver al diseño original del dashboard? Se mostrarán los widgets ocultos y se restaurarán el orden, los anchos y las gráficas.')) { try { localStorage.removeItem('dashLayout'); } catch { } renderDashboard(); } return; }
  if (a === 'respaldar-ya') return (soportaCarpeta() ? guardarEnCarpeta() : descargarRespaldo());
  if (a === 'elegir-carpeta') return elegirCarpeta();
  if (a === 'descargar') return descargarRespaldo();
  if (a === 'excel') return exportarExcel();
  if (a === 'importar-fusionar') return pedirZip('fusionar');
  if (a === 'importar-reemplazar') return pedirZip('reemplazar');
  if (a === 'guardar-cat') return guardarCatalogos();
  if (a === 'add-conc') { $('#tConc tbody').insertAdjacentHTML('beforeend', concRow({ nombre: '', abrev: '', sufijo: '', color: '#5A6672', latoneria: false })); return; }
  if (a === 'add-dep') { $('#tDep tbody').insertAdjacentHTML('beforeend', depRow({ codigo: '', nombre: '' })); return; }
  if (a === 'rm-row') { t.closest('tr').remove(); return; }
  if (a === 'add-resp') { $('#tResp tbody').insertAdjacentHTML('afterbegin', respRow()); $('#tResp tbody tr [data-r="nombre"]').focus(); return; }
  if (a === 'info-edit') { S.infoEdit = true; return renderInfo(); }
  if (a === 'info-cancel') { S.infoEdit = false; return renderInfo(); }
  if (a === 'info-save') return guardarInfo();
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.drpPreset) {
    DRP.preset = t.dataset.drpPreset; DRP.picking = false;
    const r = rangoPreset(DRP.preset);
    if (DRP.preset !== 'personalizado') { DRP.desde = r.desde; DRP.hasta = r.hasta; }
    if (DRP.desde) { const b = parseIso(DRP.desde); DRP.y = b.getFullYear(); DRP.m = b.getMonth(); }
    return renderRangoPop();
  }
  if (t.dataset.drpIn) {
    DRP[t.dataset.drpIn] = t.value; DRP.preset = 'personalizado';
    if (DRP.desde && DRP.hasta && DRP.hasta < DRP.desde) { if (t.dataset.drpIn === 'desde') DRP.hasta = DRP.desde; else DRP.desde = DRP.hasta; }
    DRP.picking = false;
    if (DRP.desde) { const b = parseIso(DRP.desde); DRP.y = b.getFullYear(); DRP.m = b.getMonth(); }
    return renderRangoPop();
  }
  if (t.dataset.rf) {
    const R = repFiltros(), k = t.dataset.rf;
    if (k === 'desde' || k === 'hasta') R.modo = 'detalle';
    R[k] = ['anio', 'desde', 'hasta'].includes(k) ? Number(t.value) : t.value;
    if (k === 'desde' && R.hasta < R.desde) R.hasta = R.desde;
    if (k === 'hasta' && R.desde > R.hasta) R.desde = R.hasta;
    R.page = 0; guardarRepFiltros(); return renderReporte();
  }
  if (t.dataset.repGoto !== undefined) return irSlide(Number(t.value));
  if (t.dataset.repRapido !== undefined && t.value) {
    if (S.rep) S.rep.modo = 'detalle';
    const r = rangoPreset(t.value), R = repFiltros();
    R.anio = Number(r.desde.slice(0, 4)); R.desde = Number(r.desde.slice(5, 7)); R.hasta = Number(r.hasta.slice(5, 7)); R.page = 0;
    guardarRepFiltros(); return renderReporte();
  }
  if (t.dataset.meta) {
    const [anio, conc, campo] = t.dataset.meta.split('|');
    guardarMeta(Number(anio), conc, campo, t.value).then(ok => {
      if (!ok) return;
      const item = t.closest('.meta-item'), m = metaDe(conc, Number(anio));
      item.querySelector('.meta-bars').innerHTML = barraMeta(unidadesMeta(conc, Number(anio), 12, 'Vehículo nuevo'), m.nuevos, 'Nuevos') + barraMeta(unidadesMeta(conc, Number(anio), 12, 'Vehículo usado'), m.usados, 'Usados');
    });
    return;
  }
  if (t.dataset.wtype || t.dataset.wmetric) {
    const L = cargarDiseno();
    if (t.dataset.wtype) L.type[t.dataset.wtype] = t.value; else L.metric[t.dataset.wmetric] = t.value;
    guardarDiseno(L); return renderDashboard();
  }
  if (t.dataset.f) {
    const k = t.dataset.f;
    if (k.startsWith('l.')) { S.lista[k.slice(2)] = t.value; return renderCampanas(); }
    if (k.startsWith('e.')) { S.listaEv[k.slice(2)] = t.value; return renderEventos(); }
    S.f[k] = t.value;
    if (k === 'conc' && S.f.dep === 'LAT' && S.f.conc !== 'Todos' && !tieneLat(S.f.conc)) S.f.dep = 'Todos';
    return renderDashboard();
  }
  if (t.dataset.chk === 'departamentos') return actualizarGrupos();
  if (F && $('#modal').open && (t.dataset.k === 'concesionario' || t.dataset.k === 'fecha_lanzamiento')) { F.ventas.forEach(sugerirMonto); renderVentas(); }
  if (t.dataset.rcOrigen !== undefined) { const m = $('#modal'); $('[data-rc-picks]', m).innerHTML = m._recLista(Number(t.value)); return; }
  if (t.dataset.respSel !== undefined) { const nv = $('.resp-nuevo', $('#modal')); nv.hidden = t.value !== '__nuevo'; if (!nv.hidden) $('[data-resp-nom]', nv).focus(); return; }
  if (t.dataset.linkCamp !== undefined && t.value) { FE.notas_promocion = $('[data-k="notas_promocion"]', $('#modal'))?.value ?? FE.notas_promocion; FE.campanas_vinculadas.push(t.value); return renderEvPromo(); }
  if (FE && t.closest('#modal') && (t.dataset.k === 'concesionario' || t.dataset.k === 'fecha_inicio')) { FE.notas_promocion = $('[data-k="notas_promocion"]', $('#modal'))?.value ?? FE.notas_promocion; renderEvPromo(); }
  if (t.dataset.ad !== undefined) { F.anuncios[Number(t.dataset.ad)][t.dataset.ak] = t.value; if (t.dataset.ak === 'formato') return renderAnuncios(); }
  if (t.dataset.vta !== undefined) {
    const v = F.ventas[Number(t.dataset.vta)];
    if (t.dataset.vk === 'descripcion') { t.value = canonizarVenta(v.categoria, t.value); }
    v[t.dataset.vk] = t.value;
    if (t.dataset.vk === 'monto') { v.monto_manual = t.value.trim() !== ''; v.monto_auto = false; if (!v.monto_manual) sugerirMonto(v); return renderVentas(); }
    sugerirMonto(v);
    if (['categoria', 'descripcion', 'cantidad', 'vendido_por_ads'].includes(t.dataset.vk)) return renderVentas();
  }
  if (F && t.closest('#modal') && ['concesionario', 'fecha_lanzamiento', 'nombre_campana', 'identificador_campana'].includes(t.dataset.k)) { if (t.dataset.k === 'concesionario') { actualizarLat(); actualizarGrupos(); renderVentas(); } renderPrincipal(); renderAnuncios(); }
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.f === 'e.q') {
    S.listaEv.q = t.value; const pos = t.selectionStart;
    renderEventos();
    const n = $('[data-f="e.q"]'); n.focus(); n.setSelectionRange(pos, pos);
    return;
  }
  if (t.dataset.f === 'l.q') {
    S.lista.q = t.value; const pos = t.selectionStart;
    renderCampanas();
    const n = $('[data-f="l.q"]'); n.focus(); n.setSelectionRange(pos, pos);
    return;
  }
  if (t.dataset.prM !== undefined) { const r = ((PE.p[PE.anio] ||= {})[t.dataset.prM] ||= {}); r[t.dataset.prC] = t.value.trim();
    const n = Object.values(PE.p[PE.anio]).reduce((x, q) => x + Object.values(q || {}).filter(v => v !== '' && v != null).length, 0);
    const el = $('#prCount'); if (el) el.textContent = `${n} ${n === 1 ? 'precio cargado' : 'precios cargados'} en ${PE.anio} · sin guardar`; return; }
  if (t.dataset.prQ !== undefined) { PE.q = t.value; const pos = t.selectionStart; renderPrecios(); const n = $('[data-pr-q]'); n.focus(); n.setSelectionRange(pos, pos); return; }
  if (t.dataset.rcQ !== undefined) { S.recQ = t.value; const pos = t.selectionStart; renderRecursos(); const n = $('[data-rc-q]'); n.focus(); n.setSelectionRange(pos, pos); return; }
  if (t.dataset.rcf === 'url') { const u = normUrl(t.value); $('[data-rf-tipo]', $('#modal')).textContent = u === null ? 'Debe ser una dirección web (https://…).' : u ? tipoLink(u).l : 'Puedes dejarlo vacío y agregarlo después.'; }
  if (t.dataset.respNom !== undefined) {
    const k = claveTexto(t.value), h = $('[data-resp-hint]', $('#modal'));
    const par = k ? (S.cat.responsables || []).filter(x => claveTexto(x.nombre).includes(k) || k.includes(claveTexto(x.nombre))) : [];
    h.innerHTML = par.length ? `<span class="warn-txt">Parecido a: ${par.slice(0, 4).map(x => esc(respTxt(x))).join(', ')}. Si es la misma persona, elígela en la lista.</span>` : 'Se agregará al catálogo de responsables.';
  }
  if (t.dataset.re) { const c = $(`[data-count="${t.dataset.re}"]`, $('#modal')); if (c) c.innerHTML = contadorTxt(t.value); }
  if (t.dataset.vta !== undefined && t.dataset.vk !== 'categoria') F.ventas[Number(t.dataset.vta)][t.dataset.vk] = t.value;
  if (t.dataset.k === 'importe_gastado_usd' || t.dataset.k === 'conversaciones_obtenidas') { actualizarCosto(); if (F) actualizarAnunciosCalc(); }
  if (t.dataset.ad !== undefined && t.dataset.ak !== 'formato') { F.anuncios[Number(t.dataset.ad)][t.dataset.ak] = t.value; actualizarAnunciosCalc(); }
});

document.addEventListener('focusin', e => {
  const z = e.target.closest?.('[data-drop]');
  if (z) { activeDrop = z.dataset.drop; $$('.drop').forEach(x => x.classList.toggle('active', x === z)); }
});

document.addEventListener('paste', e => {
  if (!$('#modal').open) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
  if (!files.length) return;
  if (activeDrop == null) {
    if (!e.target.matches('input, textarea')) toast('Haz clic en el recuadro de la imagen principal o de un formato antes de pegar.');
    return;
  }
  e.preventDefault();
  agregarImagenes(files, activeDrop);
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
  if ($('#lightbox').open && LB && LB.n > 1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { lightbox(LB.key, (LB.i + (e.key === 'ArrowRight' ? 1 : -1) + LB.n) % LB.n); return; }
  if (e.key === 'Escape' && DRP) { cerrarRango(); return; }
  if (e.key === 'Enter' && e.target.dataset?.rcf && e.target.tagName === 'INPUT' && $('#modal').dataset.kind === 'rec') { e.preventDefault(); guardarFormRecurso(); return; }
  if (e.key === 'Escape' && !$('#drawer').hidden && !$('#modal').open && !$('#lightbox').open) closeDrawer();
  if (S.view === 'reporte' && !$('#modal').open && !$('#lightbox').open && !e.target.closest?.('input, textarea, select') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const R = repFiltros();
    if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); irSlide(R.page + 1); }
    else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); irSlide(R.page - 1); }
    else if (e.key === 'Home') { e.preventDefault(); irSlide(0); }
    else if (e.key === 'End') { e.preventDefault(); irSlide(1e9); }
    else if (e.key === 'f' || e.key === 'F') pantallaCompleta();
  }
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
  cargarRangos();
  try { dirHandle = await kvGet('dirHandle', null); } catch { dirHandle = null; }
  renderThemeToggle();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', renderThemeToggle);
  renderBackupStatus();
  go('dashboard');
})();
