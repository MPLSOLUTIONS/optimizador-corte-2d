/* =====================================================
   OPTIMIZADOR DE CORTE 2D — app.js
   Interfaz y dibujo. El cálculo está en solver.js y corre
   en un Web Worker para no bloquear la página.
   ===================================================== */

'use strict';

// ── COLORES ───────────────────────────────────────
const PIECE_COLORS = [ // todos legibles con texto blanco
  '#1f5f99','#b8500f','#2f7d3b','#7a3f98','#b3263a','#0f7a78',
  '#8a6200','#4650b5','#56691a','#a8326f','#6b4a35','#46606e',
  '#0b4f6c','#8c2f0d','#1d5a45','#5b2a6e'
];

// ── ESTADO ────────────────────────────────────────
const state = {
  pieces: [],
  solution: null,
  currentPattern: 0,
  edited: false,
  zoom: 1.0,
  job: null,
};

// ── DOM ───────────────────────────────────────────
const $ = id => document.getElementById(id);
const statusBar      = $('statusBar');
const pieceList      = $('pieceList');
const btnHeuristic   = $('btnHeuristic');
const btnOptimal     = $('btnOptimal');
const emptyState     = $('emptyState');
const resultsSection = $('resultsSection');
const canvasWrap     = $('canvasWrap');

// ── HELPERS ───────────────────────────────────────
function setStatus(msg, type = '') {
  statusBar.textContent = msg;
  statusBar.className = 'status-bar' + (type ? ' ' + type : '');
}
function setBusy(busy) {
  btnHeuristic.disabled = busy;
  btnOptimal.disabled = busy;
  $('btnStop').classList.toggle('hidden', !busy);
}
function nextColor() {
  const used = new Set(state.pieces.map(p => p.color));
  return PIECE_COLORS.find(c => !used.has(c)) || PIECE_COLORS[state.pieces.length % PIECE_COLORS.length];
}

function escapeHtml(t) {
  return String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
}

// ── LISTA DE PIEZAS ───────────────────────────────
function pieceError(w, h) { // '' si la pieza es válida
  if (!(w > 0) || !(h > 0)) return 'Ingresa dimensiones válidas.';
  const W = parseFloat($('sheetW').value), H = parseFloat($('sheetH').value);
  const fits = (w <= W && h <= H) || ($('allowRotation').checked && h <= W && w <= H);
  return fits ? '' : 'La pieza no cabe en la lámina.';
}

function renderPieceList() {
  pieceList.innerHTML = '';
  state.pieces.forEach((p, i) => {
    const name = escapeHtml(p.label);
    const div = document.createElement('div');
    div.className = 'piece-item';
    div.innerHTML = `
      <div class="piece-swatch" style="background:${p.color}"></div>
      <div class="piece-info">
        <input class="edit-name" data-k="label" value="${name}" maxlength="24" aria-label="Etiqueta de ${name}" />
        <div class="piece-dim">
          <input type="number" data-k="w" value="${p.w}" min="1" step="any" aria-label="Ancho de ${name}" /> ×
          <input type="number" data-k="h" value="${p.h}" min="1" step="any" aria-label="Alto de ${name}" /> mm
        </div>
      </div>
      <label class="piece-qty">× <input type="number" data-k="qty" value="${p.qty}" min="1" step="1" aria-label="Cantidad de ${name}" /></label>
      <button class="btn-del" data-i="${i}" title="Quitar" aria-label="Quitar ${name}">✕</button>
    `;
    div.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => editPiece(p, inp)));
    pieceList.appendChild(div);
  });
  pieceList.querySelectorAll('.btn-del').forEach(btn =>
    btn.addEventListener('click', () => {
      state.pieces.splice(+btn.dataset.i, 1);
      markEdited();
      renderPieceList();
    })
  );
}

function editPiece(p, input) { // un valor inválido se descarta
  const k = input.dataset.k;
  const v = k === 'label' ? input.value.trim() : k === 'qty' ? Math.floor(+input.value) : parseFloat(input.value);
  const next = { ...p, [k]: v };
  const error = k === 'label' ? (v ? '' : 'La etiqueta no puede quedar vacía.')
    : k === 'qty' ? (v >= 1 ? '' : 'La cantidad debe ser 1 o más.')
    : pieceError(next.w, next.h);
  if (error) {
    input.value = p[k];
    return setStatus(error, 'error');
  }
  p[k] = v;
  input.value = v;
  markEdited();
  setStatus(state.solution ? 'Cambiaste la lista. Vuelve a calcular para actualizar el plan.' : '');
}

$('btnAdd').addEventListener('click', () => {
  const w   = parseFloat($('pieceW').value);
  const h   = parseFloat($('pieceH').value);
  const qty = parseInt($('pieceQty').value) || 1;
  const lbl = $('pieceLabel').value.trim();
  const error = pieceError(w, h);
  if (error) return setStatus(error, 'error');

  const label = lbl || `Pieza ${String.fromCharCode(65 + state.pieces.length)}`;
  state.pieces.push({ id: state.pieces.length, label, w, h, qty, color: nextColor() });
  markEdited();
  renderPieceList();
  $('pieceW').value = ''; $('pieceH').value = '';
  $('pieceQty').value = '1'; $('pieceLabel').value = '';
  setStatus('');
});

// sheet: [ancho, alto, kerf, máx. láminas]; pieces: [etiqueta, ancho, alto, cantidad]
const EXAMPLES = {
  1: { sheet: [2440, 1220, 3, 20], pieces: [
    ['Panel A', 800, 600, 4], ['Panel B', 1200, 400, 3],
    ['Tapa', 500, 300, 6], ['Lateral', 600, 900, 2]] },
  2: { sheet: [2440, 1220, 3, 100], pieces: [
    ['Cubierta', 1300, 700, 30], ['Puerta', 900, 650, 40], ['Lateral', 1100, 500, 36],
    ['Base', 800, 800, 24], ['Repisa larga', 1500, 400, 30], ['Repisa', 700, 600, 45],
    ['Frente cajón', 600, 450, 60]] },
  3: { sheet: [2440, 1220, 3, 100], pieces: [
    ['Cubierta', 1300, 700, 40], ['Puerta', 900, 650, 55], ['Lateral', 1100, 500, 45],
    ['Base', 800, 800, 30], ['Repisa larga', 1500, 400, 35], ['Repisa', 700, 600, 50],
    ['Fondo', 1000, 1000, 15], ['Frente cajón', 600, 450, 70]] },
  vacia: { pieces: [] }
};

function loadExample(key) {
  const ex = EXAMPLES[key];
  if (!ex) return;
  if (ex.sheet) [$('sheetW').value, $('sheetH').value, $('kerf').value, $('maxSheets').value] = ex.sheet;
  state.pieces = ex.pieces.map(([label, w, h, qty], i) =>
    ({ id: i, label, w, h, qty, color: PIECE_COLORS[i % PIECE_COLORS.length] }));
  $('example').value = key;
  renderPieceList();
  setStatus(ex.pieces.length ? 'Ejemplo cargado. Presiona Calcular cortes.' : '');
}
$('example').addEventListener('change', e => {
  const own = state.edited && state.pieces.length;
  if (own && !confirm('Se reemplazará tu lista de piezas. ¿Continuar?')) {
    e.target.value = '';
    return;
  }
  state.edited = false;
  loadExample(e.target.value);
});
function markEdited() { // la lista ya no corresponde a un ejemplo
  state.edited = true;
  $('example').value = '';
}
loadExample('1');

// ════════════════════════════════════════════════════
// CÁLCULO
// ════════════════════════════════════════════════════
// El modo libre incluye una búsqueda de guillotina, por eso necesita el doble
const QUICK_MS = { free: 4000, guillotine: 2000 };

function run(mode) {
  if (state.pieces.length === 0) return setStatus('Agrega al menos una pieza.', 'error');

  const sheetW = parseFloat($('sheetW').value);
  const sheetH = parseFloat($('sheetH').value);
  const kerf   = Math.max(0, parseFloat($('kerf').value) || 0);
  if (!(sheetW > 0) || !(sheetH > 0))
    return setStatus('Ingresa dimensiones de lámina válidas.', 'error');

  const pieces  = state.pieces.map(p => ({ ...p }));
  const seconds = Math.max(5, parseFloat($('timeLimit').value) || 60);
  const input   = {
    sheetW, sheetH, kerf, pieces,
    allowRotation: $('allowRotation').checked,
    guillotine: $('guillotine').checked,
    timeLimitMs: mode === 'quick' ? QUICK_MS[$('guillotine').checked ? 'guillotine' : 'free'] : seconds * 1000
  };

  // Worker desde Blob: también funciona al abrir index.html como archivo
  const src = `const solver = (${createCutSolver.toString()})();
    onmessage = e => {
      try {
        const r = solver.solve(e.data, p => postMessage({ type: 'progress', ...p }));
        postMessage({ type: 'done', ...r });
      } catch (err) { postMessage({ type: 'error', message: err.message }); }
    };`;
  const url    = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  const worker = new Worker(url);
  const job    = { worker, url, input, last: null, t0: Date.now(), timer: 0 };
  state.job = job;

  setBusy(true);
  setStatus('Calculando…');
  const tick = () => {
    const p = job.last, t = Math.round((Date.now() - job.t0) / 1000);
    if (p) setStatus(`${p.stage}… ${p.ub} láminas, mínimo posible ${p.lb} (${t} s)`);
  };
  job.timer = setInterval(tick, 500);

  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') { job.last = data; return tick(); }
    endJob();
    if (data.type === 'error') return setStatus(data.message, 'error');
    showSolution(job, data);
  };
  worker.onerror = e => { endJob(); setStatus(`Error: ${e.message}`, 'error'); };
  worker.postMessage(input);
}

function endJob() {
  const job = state.job;
  if (!job) return;
  clearInterval(job.timer);
  job.worker.terminate();
  URL.revokeObjectURL(job.url);
  state.job = null;
  setBusy(false);
}

function stopJob() { // conserva la mejor solución encontrada hasta ahora
  const job = state.job;
  if (!job) return;
  endJob();
  if (job.last) showSolution(job, { ...job.last, optimal: job.last.ub <= job.last.lb });
  else setStatus('Cálculo detenido.');
}

const sheetsText = n => `${n} ${n === 1 ? 'lámina' : 'láminas'}`;

// Agrupa las láminas que llevan las mismas piezas. Todas las del grupo se
// cortan con la misma distribución, así que basta con mostrar una.
function groupPatterns(sheets, pieces) {
  const groups = new Map();
  for (const placements of sheets) {
    const counts = new Array(pieces.length).fill(0);
    for (const pl of placements) counts[pl.pieceIdx]++;
    const key = counts.join();
    if (groups.has(key)) groups.get(key).times++;
    else groups.set(key, { placements, counts, times: 1 });
  }
  return [...groups.values()].sort((a, b) => b.times - a.times);
}

function showSolution({ input, t0 }, r) {
  const { sheetW, sheetH, kerf, pieces } = input;
  state.solution = {
    patterns: groupPatterns(r.sheets, pieces), nSheets: r.ub,
    sheetW, sheetH, kerf, pieces, optimal: r.optimal, lb: r.lb, guillotine: input.guillotine, info: r.info, allowRotation: input.allowRotation
  };
  state.currentPattern = 0;
  showResults();

  const max = parseInt($('maxSheets').value) || Infinity;
  const dt  = ((Date.now() - t0) / 1000).toFixed(1);
  if (r.ub > max)
    setStatus(`Se usan ${sheetsText(r.ub)}, más que tu máximo de ${max}.`, 'error');
  else
    setStatus(r.optimal
      ? `Óptimo demostrado: ${sheetsText(r.ub)} (${dt} s)`
      : `${sheetsText(r.ub)}. Óptimo sin demostrar: el mínimo posible es ${r.lb} (${dt} s)`,
      r.optimal ? 'ok' : '');
}

btnHeuristic.addEventListener('click', () => run('quick'));
btnOptimal.addEventListener('click',   () => run('optimal'));
$('btnStop').addEventListener('click', stopJob);

// ════════════════════════════════════════════════════
// RESULTADOS Y CANVAS
// ════════════════════════════════════════════════════
function showResults() {
  const sol       = state.solution;
  const sheetArea = sol.sheetW * sol.sheetH;
  const totalArea = sol.nSheets * sheetArea;
  const placed    = new Array(sol.pieces.length).fill(0);
  const rotated   = new Array(sol.pieces.length).fill(0);
  let   usedArea  = 0;

  for (const pat of sol.patterns) {
    pat.area = pat.placements.reduce((a, pl) => a + pl.w * pl.h, 0);
    usedArea += pat.area * pat.times;
    for (const pl of pat.placements) {
      placed[pl.pieceIdx] += pat.times;
      if (pl.rotated) rotated[pl.pieceIdx] += pat.times;
    }
  }
  const sum = a => a.reduce((x, y) => x + y, 0);

  $('statSheets').textContent     = sol.nSheets;
  $('statPatterns').textContent   = sol.patterns.length;
  $('statEfficiency').textContent = (usedArea / totalArea * 100).toFixed(1) + '%';
  $('statWaste').textContent      = ((totalArea - usedArea) / 1e6).toFixed(3);
  $('statPieces').textContent     = sum(placed) + ' / ' + sum(sol.pieces.map(p => p.qty));

  // Patrones
  const pbody = $('patternTableBody');
  pbody.innerHTML = '';
  sol.patterns.forEach((pat, i) => {
    const tr = document.createElement('tr');
    const content = pat.counts.map((n, k) => n
      ? `<span class="chip"><span class="td-swatch" style="background:${sol.pieces[k].color}"></span>${n} ${escapeHtml(sol.pieces[k].label)}</span>`
      : '').join('');
    tr.innerHTML = `
      <td><button class="btn-pattern">Patrón ${i + 1}</button></td>
      <td class="times">${sheetsText(pat.times)}</td>
      <td><div class="chips">${content}</div></td>
      <td>${(pat.area / sheetArea * 100).toFixed(1)}%</td>
    `;
    tr.addEventListener('click', () => selectPattern(i));
    pbody.appendChild(tr);
  });

  // Tabla
  const tbody = $('resultTableBody');
  tbody.innerHTML = '';
  sol.pieces.forEach((p, i) => {
    const ok = placed[i] >= p.qty;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><div class="td-name">
        <div class="td-swatch" style="background:${p.color}"></div>${escapeHtml(p.label)}
      </div></td>
      <td>${p.w} × ${p.h}</td>
      <td>${p.qty}</td>
      <td>${placed[i]} <span class="${ok ? 'badge-ok' : 'badge-partial'}">${ok ? '✓' : '!'}</span></td>
      <td>${rotated[i] > 0 ? rotated[i] : '—'}</td>
    `;
    tbody.appendChild(tr);
  });

  // Leyenda
  const legend = $('legend');
  legend.innerHTML = '';

  // Badge de modo
  const modeBadge = document.createElement('div');
  modeBadge.className = 'mode-note';
  modeBadge.textContent = sol.optimal
    ? 'Óptimo demostrado'
    : `Mínimo posible: ${sol.lb} láminas`;
  if (sol.guillotine) modeBadge.textContent += ' con cortes de lado a lado';
  legend.appendChild(modeBadge);

  const legendTitle = document.createElement('div');
  legendTitle.className = 'legend-title';
  legendTitle.textContent = 'Leyenda';
  legend.appendChild(legendTitle);

  sol.pieces.forEach(p => {
    const div = document.createElement('div');
    div.className = 'legend-item';
    div.innerHTML = `
      <div class="legend-swatch" style="background:${p.color}"></div>
      <span class="legend-label">${escapeHtml(p.label)}</span>
      <span class="legend-dim">${p.w}×${p.h}</span>
    `;
    legend.appendChild(div);
  });
  const wd = document.createElement('div');
  wd.className = 'legend-item';
  wd.innerHTML = `<div class="legend-swatch waste"></div><span class="legend-label">Desperdicio</span>`;
  legend.appendChild(wd);

  $('explanation').innerHTML = explainSolution(sol, escapeHtml);

  resultsSection.classList.remove('hidden');
  emptyState.classList.add('hidden');
  fitZoom();
  renderSheet();
}

// ── DIBUJO DEL PATRÓN ─────────────────────────────
function fitZoom() {
  const sol    = state.solution, M = DRAW_MARGIN;
  const availW = Math.max(canvasWrap.clientWidth - 32 - M.left - M.right, 200);
  const availH = Math.min(600, window.innerHeight * 0.6);
  state.zoom   = Math.min(availW / sol.sheetW, availH / sol.sheetH);
  $('zoomLevel').textContent = '100%';
  state.fit = state.zoom;
}

function setZoom(factor) {
  if (!state.solution) return;
  state.zoom = Math.min(Math.max(state.zoom * factor, state.fit / 4), state.fit * 8);
  $('zoomLevel').textContent = Math.round(state.zoom / state.fit * 100) + '%';
  renderSheet();
}

function renderSheet() {
  const sol = state.solution;
  if (!sol) return;
  const sheet = sol.patterns[state.currentPattern];
  canvasWrap.innerHTML = sheetSVG(sol, sheet, state.zoom);

  $('sheetIndicator').innerHTML = `Patrón ${state.currentPattern + 1} de ${sol.patterns.length}: ` +
    `<strong>cortar ${sheetsText(sheet.times)}${sheet.times > 1 ? ' así' : ''}</strong>`;
  [...$('patternTableBody').rows].forEach((tr, i) => tr.classList.toggle('selected', i === state.currentPattern));
}

// ── CONTROLES DEL DIBUJO ──────────────────────────
function selectPattern(i) {
  if (!state.solution) return;
  state.currentPattern = Math.min(Math.max(i, 0), state.solution.patterns.length - 1);
  renderSheet();
}
$('btnPrev').addEventListener('click', () => selectPattern(state.currentPattern - 1));
$('btnNext').addEventListener('click', () => selectPattern(state.currentPattern + 1));
$('btnZoomIn').addEventListener('click', () => setZoom(1.25));
$('btnZoomOut').addEventListener('click', () => setZoom(1 / 1.25));
$('btnZoomFit').addEventListener('click', () => { fitZoom(); renderSheet(); });
$('btnPrint').addEventListener('click', () => {
  $('printArea').innerHTML = printPages(state.solution);
  window.print();
});

document.addEventListener('keydown', e => {
  if (!state.solution || e.target.matches('input, select')) return;
  if (e.key === 'ArrowLeft')  $('btnPrev').click();
  if (e.key === 'ArrowRight') $('btnNext').click();
  if (e.key === '+')          $('btnZoomIn').click();
  if (e.key === '-')          $('btnZoomOut').click();
});
