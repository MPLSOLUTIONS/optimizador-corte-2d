/* =====================================================
   SOLVER EXACTO DE CORTE 2D — solver.js

   Minimiza el número de láminas y DEMUESTRA el resultado:
   termina con óptimo probado solo si cota inferior = láminas usadas.

   1. Cota superior: MAXRECTS con muchos órdenes y reglas.
   2. Cota inferior rápida: funciones duales factibles (DFF).
   3. Generación de columnas: LP maestro + pricing exacto
      (mochila 2D por branch & bound).
      Su solución se redondea para construir planes mejores.
   4. Factibilidad exacta de una lámina: branch & bound sobre el
      perfil (skyline), con memoria de estados fallidos.
      Con guillotina: combinación exacta de bloques (ver packGuillotine).
   5. Cierre: para K = láminas - 1, los patrones cuya holgura dual
      supera K - z no pueden aparecer en ninguna solución. Se enumera
      el resto y se busca una cobertura completa con K láminas.

   Una lámina cuya factibilidad no se decide dentro del presupuesto
   se trata como posible al acotar y nunca se usa en una solución.
   Así ambas cotas son siempre válidas.

   La función es autocontenida: app.js la ejecuta en un Web Worker.
   ===================================================== */
'use strict';

function createCutSolver() {
  const EPS = 1e-7;
  class Timeout extends Error {}

  function solve(input, onProgress = () => {}) {
    const { pieces, allowRotation, guillotine = false, timeLimitMs = 60000 } = input;
    const tStart = Date.now(), tFinal = tStart + timeLimitMs;
    let tEnd = tFinal;                            // límite de la etapa actual
    const checkTime = () => { if (Date.now() > tEnd) throw new Timeout(); };

    // ── Datos enteros. El kerf se suma a piezas y lámina: la última
    //    pieza de una fila no necesita corte más allá del borde.
    const nums = [input.sheetW, input.sheetH, input.kerf, ...pieces.flatMap(p => [p.w, p.h])];
    let S = 1;
    while (S < 1000 && nums.some(v => Math.abs(v * S - Math.round(v * S)) > 1e-6)) S *= 10;
    const up = v => Math.ceil(v * S - 1e-6), down = v => Math.floor(v * S + 1e-6);
    const K = up(input.kerf), W = down(input.sheetW) + K, H = down(input.sheetH) + K;

    // ── Tipos: piezas de iguales dimensiones se unen
    const types = [], byKey = new Map();
    pieces.forEach((p, idx) => {
      let w = up(p.w) + K, h = up(p.h) + K;
      if (allowRotation && w < h) [w, h] = [h, w];
      const key = w + 'x' + h;
      if (!byKey.has(key)) {
        const or = [];
        if (w <= W && h <= H) or.push([w, h]);
        if (allowRotation && w !== h && h <= W && w <= H) or.push([h, w]);
        if (!or.length) throw new Error(`La pieza "${p.label}" no cabe en la lámina.`);
        byKey.set(key, types.length);
        types.push({ or, area: w * h, d: 0, src: [] });
      }
      const t = types[byKey.get(key)];
      t.d += p.qty; t.src.push(idx);
    });
    types.sort((a, b) => b.area - a.area);
    const m = types.length, d = types.map(t => t.d), A = W * H;
    const zero = () => new Array(m).fill(0);
    const dot = (a, b) => { let s = 0; for (let i = 0; i < m; i++) s += a[i] * b[i]; return s; };

    // ── DFF: cada par (f,g) da un peso c_i con Σ c_i ≤ 1 en toda lámina
    function dffs(C, dims) {
      const fs = [x => x / C];
      for (let k = 1; k <= 6; k++)
        fs.push(x => ((k + 1) * x) % C === 0 ? x / C : Math.floor((k + 1) * x / C) / k);
      const ks = new Set();
      for (const v of dims) for (const k of [v, C - v, C - v + 1]) if (k > 0 && 2 * k <= C) ks.add(k);
      for (const k of [...ks].slice(0, 40)) {
        const q = Math.floor(C / k);
        fs.push(x => x > C - k ? 1 : x >= k ? x / C : 0);
        fs.push(x => 2 * x > C ? 1 - Math.floor((C - x) / k) / q
                   : 2 * x === C ? 0.5 : Math.floor(x / k) / q);
      }
      return fs;
    }
    const cons = (() => {
      const fw = dffs(W, new Set(types.flatMap(t => t.or.map(o => o[0]))));
      const fh = dffs(H, new Set(types.flatMap(t => t.or.map(o => o[1]))));
      const seen = new Map();
      for (const f of fw) for (const g of fh) {
        const c = types.map(t => Math.min(...t.or.map(([w, h]) => f(w) * g(h))));
        seen.set(c.map(v => v.toFixed(9)).join(), c);
      }
      const all = [...seen.values()].sort((a, b) => dot(b, d) - dot(a, d));
      const keep = [];
      for (const c of all) {
        if (!keep.some(k => k.every((v, i) => v >= c[i] - 1e-12))) keep.push(c);
        if (keep.length >= 80) break;
      }
      keep.push(types.map(t => t.area / A));
      return keep;
    })();
    const boundOf = r => { let b = 0; for (const c of cons) b = Math.max(b, dot(c, r)); return b; };
    const ceil = v => Math.ceil(v - 1e-6);

    // ════ Heurístico MAXRECTS ════
    function fill(order, rem, rule, sideToSide = guillotine) { // llena una lámina; descuenta de rem
      let free = [[0, 0, W, H]];
      const pl = [];
      for (const i of order) {
        while (rem[i] > 0) {
          let best = null, s1 = Infinity, s2 = Infinity;
          for (const [x, y, fw, fh] of free) for (const [w, h] of types[i].or) {
            if (w > fw || h > fh) continue;
            const a = Math.min(fw - w, fh - h), b = Math.max(fw - w, fh - h);
            const [p, q] = rule === 0 ? [a, b] : rule === 1 ? [fw * fh - w * h, a]
                         : rule === 2 ? [y + h, x] : rule === 3 ? [x + w, y] : [b, a];
            if (p < s1 || (p === s1 && q < s2)) { s1 = p; s2 = q; best = [x, y, w, h]; }
          }
          if (!best) break;
          const [px, py, pw, ph] = best;
          pl.push({ t: i, x: px, y: py, w: pw, h: ph });
          rem[i]--;
          if (sideToSide) { // un corte de lado a lado separa el resto en dos
            const k = free.findIndex(f => f[0] === px && f[1] === py);
            const [, , fw, fh] = free[k], rw = fw - pw, rh = fh - ph;
            const vertical = rnd() < 0.15 ? rw < rh : rw >= rh;
            free.splice(k, 1);
            if (rw > 0) free.push([px + pw, py, rw, vertical ? fh : ph]);
            if (rh > 0) free.push([px, py + ph, vertical ? pw : fw, rh]);
            continue;
          }
          const next = [];
          for (const f of free) {
            const [x, y, fw, fh] = f;
            if (px >= x + fw || px + pw <= x || py >= y + fh || py + ph <= y) { next.push(f); continue; }
            if (py > y) next.push([x, y, fw, py - y]);
            if (py + ph < y + fh) next.push([x, py + ph, fw, y + fh - py - ph]);
            if (px > x) next.push([x, y, px - x, fh]);
            if (px + pw < x + fw) next.push([px + pw, y, x + fw - px - pw, fh]);
          }
          free = next.filter((a, i) => !next.some((b, j) => i !== j &&
            b[0] <= a[0] && b[1] <= a[1] && b[0] + b[2] >= a[0] + a[2] && b[1] + b[3] >= a[1] + a[3] &&
            (j < i || b[2] !== a[2] || b[3] !== a[3])));
        }
      }
      return pl;
    }
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const sizeKeys = [t => t.area, t => Math.max(...t.or[0]), t => Math.min(...t.or[0]), t => t.or[0][0] + t.or[0][1]];
    function randomOrder(noise) {
      const f = sizeKeys[Math.floor(rnd() * 4)];
      const k = types.map(t => f(t) * (1 + noise * (rnd() - 0.5)));
      return types.map((_, i) => i).sort((a, b) => k[b] - k[a]);
    }
    const countsOf = pl => { const c = zero(); for (const p of pl) c[p.t]++; return c; };

    // ════ Factibilidad exacta de una lámina ════
    // Las piezas se colocan por (y, x) creciente. En un empaquetado
    // justificado abajo-izquierda cada x es suma de dimensiones, e y
    // queda determinada por el perfil, así que la búsqueda es completa.
    function packExact(cnt, budget) {
      const run = (CW, CH, ors) => {
        const sums = new Uint8Array(CW + 1); sums[0] = 1;
        for (let i = 0; i < m; i++) for (let c = 0; c < cnt[i]; c++)
          for (let s = CW; s >= 0; s--) if (sums[s])
            for (const [w] of ors[i]) if (s + w <= CW) sums[s + w] = 1;
        const X = []; for (let s = 0; s <= CW; s++) if (sums[s]) X.push(s);
        return { CW, CH, ors, X };
      };
      const a = run(W, H, types.map(t => t.or));
      const b = run(H, W, types.map(t => t.or.map(([w, h]) => [h, w])));
      const swap = b.X.length < a.X.length;
      const { CW, CH, ors, X } = swap ? b : a;
      const rem = cnt.slice(), pl = [], failed = new Set();
      let left = cnt.reduce((s, v) => s + v, 0), need = dot(cnt, types.map(t => t.area)), nodes = 0;
      const order = types.map((_, i) => i).filter(i => cnt[i]);

      const norm = segs => { // une tramos vecinos de igual altura
        const o = [];
        for (const s of segs) {
          if (s[1] === 0) continue;
          const l = o[o.length - 1];
          if (l && l[2] === s[2]) l[1] += s[1]; else o.push(s.slice());
        }
        return o;
      };
      function rec(sky) { // tramos [x, ancho, altura]. true / false / null (sin presupuesto)
        if (left === 0) return true;
        if (++nodes > budget) return null;
        if ((nodes & 1023) === 0) checkTime();
        let freeA = 0, n = 0;
        for (let i = 0; i < sky.length; i++) {
          freeA += sky[i][1] * (CH - sky[i][2]);
          if (sky[i][2] < sky[n][2]) n = i;
        }
        if (freeA < need) return false;
        const key = sky.map(s => s[1] + ':' + s[2]).join() + '|' + rem.join();
        if (failed.has(key)) return false;
        const [x1, nw, y] = sky[n];
        const L = n ? sky[n - 1][2] : CH, R = n < sky.length - 1 ? sky[n + 1][2] : CH;
        const pre = sky.slice(0, n), post = sky.slice(n + 1);
        for (const i of order) {
          if (!rem[i]) continue;
          for (const [w, h] of ors[i]) {
            if (w > nw || y + h > CH) continue;
            for (const x of X) {
              if (x < x1) continue;
              if (x + w > x1 + nw) break;
              const lift = Math.min(L, y + h);
              if ((x - x1) * (lift - y) > freeA - need) break;
              rem[i]--; left--; need -= types[i].area;
              pl.push({ t: i, x, y, w, h });
              const r = rec(norm([...pre, [x1, x - x1, lift], [x, w, y + h],
                                  [x + w, x1 + nw - x - w, y], ...post]));
              if (r) return true;
              pl.pop(); rem[i]++; left++; need += types[i].area;
              if (r === null) return null;
            }
          }
        }
        if (sky.length > 1) { // nada más empieza en este hueco: es desperdicio
          const r = rec(norm([...pre, [x1, nw, Math.min(L, R)], ...post]));
          if (r !== false) return r;
        }
        if (failed.size < 400000) failed.add(key);
        return false;
      }
      const r = rec([[0, CW, 0]]);
      if (r) return { st: 1, pl: swap ? pl.map(p => ({ t: p.t, x: p.y, y: p.x, w: p.h, h: p.w })) : pl };
      return { st: r === null ? -1 : 0 };
    }

    // ════ Factibilidad exacta con cortes de lado a lado ════
    // Todo plan guillotina se arma uniendo bloques de a dos, lado a lado
    // o uno sobre otro. Para cada grupo de piezas se guardan las medidas
    // (ancho, alto) no dominadas que puede ocupar. Se reutiliza entre láminas.
    const blocks = new Map();
    function packGuillotine(cnt, budget) {
      let ops = 0;
      class Budget extends Error {}
      function shapes(c) {
        const key = c.join(), hit = blocks.get(key);
        if (hit) return hit;
        let out = [];
        const add = (w, h, node) => {
          if (w > W || h > H || out.some(o => o.w <= w && o.h <= h)) return;
          out = out.filter(o => o.w < w || o.h < h);
          out.push({ w, h, ...node });
        };
        const n = c.reduce((s, v) => s + v, 0);
        if (n === 1) {
          const t = c.indexOf(1);
          for (const [w, h] of types[t].or) add(w, h, { t });
        } else if (dot(c, types.map(t => t.area)) <= A) {
          const a = zero();
          const split = (i, tied) => { // a ≤ c - a en orden lexicográfico: evita repetir pares
            if (i === m) {
              const b = c.map((v, j) => v - a[j]);
              if (a.every(v => v === 0) || b.every(v => v === 0)) return;
              if ((++ops & 255) === 0) checkTime();
              if (ops > budget) throw new Budget();
              const A1 = shapes(a.slice());
              if (!A1.length) return;
              for (const p of A1) for (const q of shapes(b)) {
                add(p.w + q.w, Math.max(p.h, q.h), { p, q, side: true });
                add(Math.max(p.w, q.w), p.h + q.h, { p, q, side: false });
              }
              return;
            }
            const top = tied ? Math.floor(c[i] / 2) : c[i];
            for (let v = 0; v <= top; v++) { a[i] = v; split(i + 1, tied && 2 * v === c[i]); }
            a[i] = 0;
          };
          split(0, true);
        }
        blocks.set(key, out);
        return out;
      }
      let res;
      try { res = shapes(cnt.slice()); }
      catch (e) { if (e instanceof Budget) return { st: -1 }; throw e; }
      if (!res.length) return { st: 0 };
      const pl = [];
      (function place(o, x, y) {
        if (o.t !== undefined) { pl.push({ t: o.t, x, y, w: o.w, h: o.h }); return; }
        place(o.p, x, y);
        if (o.side) place(o.q, x + o.p.w, y); else place(o.q, x, y + o.p.h);
      })(res[0], 0, 0);
      return { st: 1, pl };
    }

    // ── Estado de un patrón con memoria. 1 factible, 0 imposible, -1 no decidido
    const cache = new Map(), infeasible = [];
    const checks = { yes: 0, no: 0, unknown: 0 }, name = { 1: 'yes', 0: 'no', '-1': 'unknown' };
    let budget = 2000;
    const leq = (a, b) => { for (let i = 0; i < m; i++) if (a[i] > b[i]) return false; return true; };
    function remember(pl) {
      const c = countsOf(pl);
      cache.set(c.join(), { st: 1, pl });
      return c;
    }
    function status(c) {
      const key = c.join(), hit = cache.get(key);
      if (hit && (hit.st >= 0 || hit.budget >= budget)) return hit;
      checkTime();
      let res = null;
      if (boundOf(c) > 1 + 1e-9 || infeasible.some(q => leq(q, c))) res = { st: 0 };
      if (!res && !hit) for (let k = 0; k < 15 && !res; k++) {
        const rem = c.slice();
        const pl = fill(randomOrder(k < 4 ? 0 : 0.6), rem, k % 5);
        if (rem.every(v => v === 0)) res = { st: 1, pl };
      }
      if (!res) {
        res = guillotine ? packGuillotine(c, budget * 5) : packExact(c, budget);
        if (res.st === 0) infeasible.push(c.slice());
      }
      res.budget = budget;
      if (hit) checks.unknown--;
      checks[name[res.st]]++;
      cache.set(key, res);
      return res;
    }

    // ════ Cota superior inicial ════
    let best = null, lb = Math.max(1, ceil(boundOf(d)));
    // Registro de lo que hizo cada etapa, para explicar el resultado
    const info = {
      types: m, items: d.reduce((a, b) => a + b, 0),
      area: dot(types.map(t => t.area / A), d), dff: boundOf(d), lb0: lb,
      plans: 0, ub0: 0, sideToSide: false,
      improved: [], lp: null, close: null, checks
    };
    const pool = new Map();                       // columnas del maestro
    const addCol = c => { const k = c.join(); if (pool.has(k)) return false; pool.set(k, c.slice()); return true; };
    let lastReport = 0;
    const report = stage => {
      lastReport = Date.now();
      onProgress({ stage, lb, ub: best.length, sheets: exportSheets(best), info });
    };
    function setBest(sheets, stage) { best = sheets; report(stage); }

    function exportSheets(sheets) {
      const left = pieces.map(p => p.qty);
      return sheets.map(pl => {
        const out = [];
        for (const p of pl) {
          const idx = types[p.t].src.find(i => left[i] > 0);
          if (idx === undefined) continue;        // sobrante respecto de la demanda
          left[idx]--;
          const o = pieces[idx];
          const rotated = o.w !== o.h && p.w !== up(o.w) + K;
          out.push({ pieceIdx: idx, x: p.x / S, y: p.y / S, w: rotated ? o.h : o.w, h: rotated ? o.w : o.h, rotated });
        }
        return out;
      }).filter(pl => pl.length);
    }

    function heuristics(ms) {
      const t1 = Math.min(tEnd, Date.now() + ms);
      for (let it = 0; it < 10 || (Date.now() < t1 && best.length > lb); it++) {
        const rem = d.slice(), sheets = [], noise = it < 20 ? 0 : rnd() * 1.2;
        const order = randomOrder(noise), rule = it % 5;
        // El modo libre prueba también planes de guillotina, que son válidos para él
        const sideToSide = guillotine || it % 10 >= 5;
        while (rem.some(v => v > 0)) {
          const pl = fill(noise > 0.6 ? randomOrder(noise) : order, rem, rule, sideToSide);
          sheets.push(pl);
        }
        const improves = !best || sheets.length < best.length;
        if (improves || (sheets.length === best.length && pool.size < 150)) sheets.forEach(pl => addCol(remember(pl)));
        info.plans = it + 1;
        if (improves) { info.sideToSide = sideToSide; info.ub0 = sheets.length; setBest(sheets, 'Buscando una buena solución'); }
      }
    }

    // ════ LP maestro (dual): max d·π  s.a. a·π ≤ 1, π ≥ 0 ════
    function solveLP(cols, dem = d) {
      const n = cols.length, T = cols.map(c => [...c, 1]), z = [...dem.map(v => -v), 0];
      const basis = cols.map((_, i) => -i - 1), at = d.map((_, i) => i); // at[j]: variable en la columna j
      for (let it = 0; it < 20000; it++) {
        let e = -1, v = -1e-9;
        for (let j = 0; j < m; j++) if (z[j] < v) { e = j; if (it > 500) break; v = z[j]; }
        if (e < 0) break;
        let r = -1, q = Infinity;
        for (let i = 0; i < n; i++) if (T[i][e] > 1e-9) {
          const t = T[i][m] / T[i][e];
          if (t < q - 1e-12) { q = t; r = i; }
        }
        if (r < 0) throw new Error('LP no acotado');
        const p = T[r][e], row = T[r];
        for (let j = 0; j <= m; j++) row[j] /= p;
        row[e] = 1 / p;
        const elim = R => {
          const f = R[e]; if (f === 0) return;
          for (let j = 0; j <= m; j++) if (j !== e) R[j] -= f * row[j];
          R[e] = -f / p;
        };
        for (let i = 0; i < n; i++) if (i !== r) elim(T[i]);
        elim(z);
        [basis[r], at[e]] = [at[e], basis[r]];
      }
      const pi = zero();
      basis.forEach((b, i) => { if (b >= 0) pi[b] = Math.max(0, T[i][m]); });
      const x = new Array(n).fill(0);             // primal: veces que se usa cada columna
      at.forEach((v, j) => { if (v < 0) x[-v - 1] = z[j]; });
      return { pi, x };
    }

    // ════ Planes a partir del LP (redondeo y diving) ════
    // Se fija la parte entera de x, se resuelve el LP de lo que falta y se
    // repite. Cuando no quedan enteros se fija el patrón con más fracción.
    function dive(ms) {
      const t1 = Math.min(tEnd, Date.now() + ms), cols = [...pool.values()];
      const plOf = c => cache.get(c.join()).pl;
      const finish = (sheets, r) => { // completa el resto con la heurística
        for (let k = 0; k < 30 && sheets.length + ceil(boundOf(r)) < best.length; k++) {
          const rem = r.slice(), extra = [], order = randomOrder(k < 8 ? 0 : 0.8);
          while (rem.some(v => v > 0) && sheets.length + extra.length < best.length)
            extra.push(fill(order, rem, k % 5, guillotine || k % 2 === 1));
          if (rem.every(v => v === 0) && sheets.length + extra.length < best.length) {
            extra.forEach(pl => addCol(remember(pl)));
            info.improved.push({ by: 'redondeo', ub: sheets.length + extra.length });
            setBest([...sheets, ...extra], 'Solución mejorada');
          }
        }
      };
      for (let it = 0; it < 200 && best.length > lb && Date.now() < t1; it++) {
        const r = d.slice(), sheets = [];
        const use = (c, times) => {
          for (let k = 0; k < times && r.some(v => v > 0); k++) {
            sheets.push(plOf(c));
            c.forEach((v, i) => { r[i] = Math.max(0, r[i] - v); });
          }
        };
        while (r.some(v => v > 0) && sheets.length < best.length) {
          const { x } = solveLP(cols, r);
          let any = false;
          x.forEach((v, j) => { if (v >= 1 - 1e-6) { any = true; use(cols[j], Math.floor(v + 1e-6)); } });
          finish(sheets, r);
          if (any) continue;
          const top = x.map((v, j) => [v * (it ? 0.5 + rnd() : 1), j]).sort((a, b) => b[0] - a[0])[0];
          if (!(top[0] > 0)) break;
          use(cols[top[1]], 1);
        }
        if (r.every(v => v === 0) && sheets.length < best.length) {
          info.improved.push({ by: 'redondeo', ub: sheets.length });
          setBest(sheets, 'Solución mejorada');
        }
      }
    }

    // ════ Enumeración de patrones con π·a > umbral ════
    // visit(c, valor, estado) devuelve el nuevo umbral.
    function enumerate(pi, threshold, useAll, visit) {
      const idx = types.map((_, i) => i).filter(i => useAll || pi[i] > 1e-9)
        .sort((a, b) => pi[b] / types[b].area - pi[a] / types[a].area);
      const n = idx.length;
      // Para cada restricción DFF, relajación fraccional de lo que resta
      const relax = (c, cap, from) => {
        let v = 0;
        const it = [];
        for (let k = from; k < n; k++) {
          const i = idx[k];
          if (pi[i] <= 0) continue;
          if (c[i] <= 1e-12) v += pi[i] * d[i]; else it.push(i);
        }
        it.sort((a, b) => pi[b] / c[b] - pi[a] / c[a]);
        for (const i of it) {
          const q = Math.min(d[i], cap / c[i]);
          v += q * pi[i]; cap -= q * c[i];
          if (cap <= 1e-12) break;
        }
        return v;
      };
      const strong = cons.map(c => [relax(c, 1, 0), c]).sort((a, b) => a[0] - b[0]).slice(0, 5).map(x => x[1]);
      const cur = zero(); let count = 0;
      (function rec(k, val) {
        if ((++count & 255) === 0) checkTime();
        if (k === n) { if (val > threshold) threshold = visit(cur, val, status(cur)); return; }
        for (const c of strong)
          if (val + relax(c, Math.max(0, 1 + 1e-9 - dot(c, cur)), k) <= threshold) return;
        const i = idx[k];
        let q = 0;
        for (; q < d[i]; q++) { // máximo de esta pieza que aún puede caber
          cur[i] = q + 1;
          if (boundOf(cur) > 1 + 1e-9 || status(cur).st === 0) break;
        }
        for (; q >= 0; q--) { cur[i] = q; rec(k + 1, val + q * pi[i]); }
        cur[i] = 0;
      })(0, 0);
    }

    class Found extends Error {}

    // ════ Generación de columnas ════
    function columnGeneration() {
      for (;;) {
        checkTime();
        const { pi } = solveLP([...pool.values()]), z = dot(pi, d);
        info.lp = { rounds: (info.lp ? info.lp.rounds : 0) + 1, columns: pool.size, value: z, done: false };
        if (Date.now() - lastReport > 500) report('Generando patrones y cota');
        let col = null, unknown = 1, seen = 0;
        try {
          enumerate(pi, 1 + EPS, false, (c, val, s) => {
            if (s.st === 1) { col = c.slice(); if (++seen > 3) throw new Found(); return val; }
            if (s.st === -1) unknown = Math.max(unknown, val);
            return col ? dot(col, pi) : 1 + EPS;
          });
        } catch (e) { if (!(e instanceof Found)) throw e; }
        if (col) {
          for (let i = 0; i < m; i++) while (col[i] < d[i]) { // completar la lámina
            col[i]++;
            if (status(col).st !== 1) { col[i]--; break; }
          }
          if (addCol(col)) continue;
        }
        // Sin columnas mejores: π/ρ es dual factible para toda lámina posible
        const rho = Math.max(unknown, col ? dot(col, pi) : 1) + EPS;
        const dual = pi.map(v => v / rho);
        const nlb = ceil(dot(dual, d));
        const price = pieces.map(() => 0);
        types.forEach((t, i) => t.src.forEach(k => { price[k] = dual[i]; }));
        Object.assign(info.lp, { done: true, exact: unknown <= 1, bound: dot(dual, d), price });
        if (nlb > lb) { lb = nlb; report('Mejorando la cota'); }
        return dual;
      }
    }

    // ════ Cobertura con k láminas ════
    function cover(pats, k0, dual) {
      const failed = new Set(), used = [];
      const list = types.map((_, i) => pats.filter(p => p[i] > 0));
      let count = 0;
      const rec = (r, k) => {
        if ((++count & 255) === 0) checkTime();
        const i = r.findIndex(v => v > 0);
        if (i < 0) return true;
        if (k === 0 || dot(dual, r) > k + 1e-6 || boundOf(r) > k + 1e-6) return false;
        const key = k + '|' + r.join();
        if (failed.has(key)) return false;
        const seen = new Set(), opts = [];
        for (const p of list[i]) {
          const nr = r.map((v, j) => Math.max(0, v - p[j])), nk = nr.join();
          if (!seen.has(nk)) { seen.add(nk); opts.push([dot(dual, nr), nr, p]); }
        }
        opts.sort((a, b) => a[0] - b[0]);
        for (const [, nr, p] of opts) {
          used.push(p);
          if (rec(nr, k - 1)) return true;
          used.pop();
        }
        if (failed.size < 1000000) failed.add(key);
        return false;
      };
      return rec(d.slice(), k0) ? used : null;
    }

    // ════ Cierre: ¿existe solución con ub-1 láminas? ════
    // true: mejoró; false: demostrado que no; null: quedan patrones sin decidir
    function close(dual) {
      const k = best.length - 1;
      const accept = sol => setBest(sol.map(p => cache.get(p.join()).pl), 'Solución mejorada');
      const slack = k - dot(dual, d);
      let pats = [];
      info.close = { k, z: dot(dual, d), slack, patterns: 0, result: null };
      enumerate(dual, 1 - slack - 1e-6, true, (c, val, s) => {
        if (s.st !== 0) pats.push(c.slice());
        if (pats.length > 60000) throw new Timeout();
        return 1 - slack - 1e-6;
      });
      info.close.patterns = pats.length;
      const ok = pats.filter(p => status(p).st === 1);
      const maximal = l => {
        const out = [];
        l.sort((a, b) => b.reduce((s, v) => s + v, 0) - a.reduce((s, v) => s + v, 0));
        for (const p of l) { checkTime(); if (!out.some(q => leq(p, q))) out.push(p); }
        return out;
      };
      const sol = cover(maximal(ok), k, dual);
      if (sol) { info.close.result = 'mejora'; info.improved.push({ by: 'cierre', ub: k }); accept(sol); return true; }
      const none = ok.length === pats.length || !cover(maximal(pats), k, dual);
      info.close.result = none ? 'imposible' : 'pendiente';
      return none ? false : null;
    }

    // ════ Orquestación ════
    heuristics(Math.min(1500, timeLimitMs / 4));
    const search = until => { // true si quedó demostrado; se puede retomar
      tEnd = until;
      try {
        while (best.length > lb) {
          report('Generando patrones y cota');
          const dual = columnGeneration();
          dive(Math.min(1500, timeLimitMs / 5));
          if (best.length <= lb) break;
          report('Demostrando optimalidad');
          const r = close(dual);
          if (r === false) lb = best.length;
          else if (r === null) {
            if (budget > 1e9) break;
            budget *= 10;                          // decidir los patrones pendientes
          }
        }
      } catch (e) {
        if (!(e instanceof Timeout)) throw e;
      }
      return best.length <= lb;
    };
    if (guillotine) search(tFinal);
    else if (!search(tStart + Math.min(timeLimitMs * 0.5, 6000))) {
      // Todo plan de guillotina vale en modo libre, y ese problema suele ser
      // más fácil: se resuelve aparte y se aprovechan sus patrones.
      const sub = solve({ ...input, guillotine: true, raw: true,
        timeLimitMs: Math.max(100, Math.min(tFinal - Date.now(), 6000)) });
      sub.forEach(pl => addCol(remember(pl)));
      if (sub.length < best.length) {
        info.improved.push({ by: 'guillotina', ub: sub.length });
        setBest(sub, 'Solución mejorada');
      }
      search(tFinal);
    }
    if (input.raw) return best;
    return { sheets: exportSheets(best), ub: best.length, lb, optimal: best.length <= lb, info };
  }

  return { solve };
}

if (typeof module !== 'undefined') module.exports = createCutSolver;
