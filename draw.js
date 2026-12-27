/* =====================================================
   DIBUJO E IMPRESIÓN — draw.js
   Cada patrón se dibuja en SVG: nítido con cualquier zoom
   y en papel.
   ===================================================== */
'use strict';

const DRAW_MARGIN = { left: 34, top: 28, right: 6, bottom: 6 }; // px, espacio para las cotas
let svgCount = 0;

const fmtMm = v => String(+(+v).toFixed(2)).replace('.', ',');

// z: píxeles por milímetro
function sheetSVG(sol, pattern, z) {
  const M = DRAW_MARGIN, W = sol.sheetW * z, H = sol.sheetH * z;
  const hatch = `hatch${++svgCount}`;
  const n = v => +v.toFixed(2);
  const text = (x, y, s, size, extra = '') =>
    `<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" text-anchor="middle" dominant-baseline="central" ${extra}>${s}</text>`;
  const line = (x1, y1, x2, y2) => `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}"/>`;
  const width = (s, size) => s.length * size * 0.58; // ancho aproximado de un texto

  const parts = pattern.placements.map(pl => {
    const p = sol.pieces[pl.pieceIdx];
    const x = pl.x * z, y = pl.y * z, w = pl.w * z, h = pl.h * z;
    const name = p.label + (pl.rotated ? ' ↻' : '');
    const dims = `${fmtMm(pl.w)} × ${fmtMm(pl.h)}`;
    let s = `<g><title>${escapeHtml(name)}: ${dims} mm${pl.rotated ? ' (rotada)' : ''}</title>
      <rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${p.color}" stroke="#ffffff" stroke-width="1"/>`;

    // Cotas: ancho arriba y alto a la izquierda, si hay espacio
    const edge = 11, fw = fmtMm(pl.w), fh = fmtMm(pl.h);
    const showW = w > width(fw, edge) + 12 && h > 44, showH = h > width(fh, edge) + 12 && w > 60;
    if (showW) s += text(x + w / 2, y + 10, fw, edge, 'class="dim"');
    if (showH) s += text(x + 10, y + h / 2, fh, edge, `class="dim" transform="rotate(-90 ${n(x + 10)} ${n(y + h / 2)})"`);

    // Nombre: horizontal o vertical, lo que permita letra más grande
    const fit = (a, b) => Math.min(15, a / (name.length * 0.58), b * 0.7);
    const across = fit(w - (showH ? 38 : 8), h - (showW ? 32 : 4)), along = fit(h - 8, w - 4);
    const cx = x + w / 2, cy = y + h / 2;
    if (across >= 8 || across >= along) {
      if (across >= 6) s += text(cx, cy, escapeHtml(name), across, 'class="name"');
    } else if (along >= 6 && !showH) s += text(cx, cy, escapeHtml(name), along, `class="name" transform="rotate(-90 ${n(cx)} ${n(cy)})"`);
    return s + '</g>';
  }).join('');

  const tick = 4;
  return `<svg class="sheet-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Distribución de piezas en la lámina"
      width="${n(W + M.left + M.right)}" height="${n(H + M.top + M.bottom)}"
      viewBox="${-M.left} ${-M.top} ${n(W + M.left + M.right)} ${n(H + M.top + M.bottom)}">
    <defs><pattern id="${hatch}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="7" height="7" fill="#ffffff"/><line x1="0" y1="0" x2="0" y2="7" stroke="#b4b4ae" stroke-width="1.6"/></pattern></defs>
    <rect width="${n(W)}" height="${n(H)}" fill="url(#${hatch})"/>
    ${parts}
    <rect width="${n(W)}" height="${n(H)}" fill="none" stroke="#222222" stroke-width="1.5"/>
    <g class="ruler" stroke="#222222" stroke-width="1">
      ${line(0, -10, W, -10)}${line(0, -10 - tick, 0, -10 + tick)}${line(W, -10 - tick, W, -10 + tick)}
      ${line(-10, 0, -10, H)}${line(-10 - tick, 0, -10 + tick, 0)}${line(-10 - tick, H, -10 + tick, H)}
    </g>
    ${text(W / 2, -20, `${fmtMm(sol.sheetW)} mm`, 12, 'class="sheet-dim"')}
    ${text(-22, H / 2, `${fmtMm(sol.sheetH)} mm`, 12, `class="sheet-dim" transform="rotate(-90 -22 ${n(H / 2)})"`)}
  </svg>`;
}

// ── IMPRESIÓN: un resumen y una hoja A4 por patrón ──
function printPages(sol) {
  const area = sol.sheetW * sol.sheetH;
  const swatch = p => `<span class="td-swatch" style="background:${p.color}"></span>`;
  const status = (sol.optimal ? 'Óptimo demostrado' : `Mínimo posible: ${sol.lb} láminas`);
  const opts = [`Lámina ${fmtMm(sol.sheetW)} × ${fmtMm(sol.sheetH)} mm`, `kerf ${fmtMm(sol.kerf)} mm`,
    sol.allowRotation ? 'con rotación' : 'sin rotación', sol.guillotine ? 'solo cortes de lado a lado' : 'corte libre'].join(' · ');
  const z = Math.min(960 / sol.sheetW, 420 / sol.sheetH);

  const summary = `<section class="print-page">
    <h1>Plan de corte</h1>
    <p>${new Date().toLocaleDateString('es-CL')} · ${opts}</p>
    <p><strong>${sheetsText(sol.nSheets)} en ${sol.patterns.length} ${sol.patterns.length === 1 ? 'patrón' : 'patrones'}.</strong> ${status}.</p>
    <table class="result-table"><thead><tr><th>Patrón</th><th>Cortar</th><th>Piezas en cada lámina</th><th>Uso</th></tr></thead><tbody>
    ${sol.patterns.map((pat, i) => `<tr><td>${i + 1}</td><td class="times">${sheetsText(pat.times)}</td>
      <td><div class="chips">${pat.counts.map((c, k) => c ? `<span class="chip">${swatch(sol.pieces[k])}${c} ${escapeHtml(sol.pieces[k].label)}</span>` : '').join('')}</div></td>
      <td>${(pat.area / area * 100).toFixed(1)}%</td></tr>`).join('')}</tbody></table>
    <table class="result-table"><thead><tr><th>Pieza</th><th>Medida (mm)</th><th>Cantidad</th></tr></thead><tbody>
    ${sol.pieces.map(p => `<tr><td><div class="td-name">${swatch(p)}${escapeHtml(p.label)}</div></td><td>${fmtMm(p.w)} × ${fmtMm(p.h)}</td><td>${p.qty}</td></tr>`).join('')}</tbody></table>
  </section>`;

  return summary + sol.patterns.map((pat, i) => `<section class="print-page">
    <h1>Patrón ${i + 1} de ${sol.patterns.length}: cortar ${sheetsText(pat.times)}${pat.times > 1 ? ' así' : ''}</h1>
    <p>${opts}</p>
    ${sheetSVG(sol, pat, z)}
    <table class="result-table"><thead><tr><th>Pieza</th><th>Medida (mm)</th><th>Por lámina</th><th>Total del patrón</th></tr></thead><tbody>
    ${pat.counts.map((c, k) => c ? `<tr><td><div class="td-name">${swatch(sol.pieces[k])}${escapeHtml(sol.pieces[k].label)}</div></td>
      <td>${fmtMm(sol.pieces[k].w)} × ${fmtMm(sol.pieces[k].h)}</td><td>${c}</td><td>${c * pat.times}</td></tr>` : '').join('')}</tbody></table>
  </section>`).join('');
}
