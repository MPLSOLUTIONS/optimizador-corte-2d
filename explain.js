/* =====================================================
   EXPLICACIÓN DEL RESULTADO — explain.js
   Redacta la teoría de cada etapa con los números del
   cálculo que registra solver.js en `info`.
   ===================================================== */
'use strict';

function explainSolution(sol, esc) {
  const { info, lb, nSheets: ub, optimal, guillotine, pieces } = sol;
  const f = (v, n = 3) => v.toLocaleString('es-CL', { minimumFractionDigits: n, maximumFractionDigits: n });
  const int = v => v.toLocaleString('es-CL');
  const up = v => Math.max(1, Math.ceil(v - 1e-6));
  const sh = n => `${int(n)} ${n === 1 ? 'lámina' : 'láminas'}`;
  const own = html => `<p class="case"><strong>En este cálculo:</strong> ${html}</p>`;
  const { lp, close, checks } = info;
  const W = sol.sheetW + sol.kerf, H = sol.sheetH + sol.kerf;
  const out = [];

  // ── Resumen
  const proof = up(info.area) >= ub ? 'area' : up(info.dff) >= ub ? 'dff'
    : lp && lp.done && up(lp.bound) >= ub ? 'lp' : 'cierre';
  const last = info.improved[info.improved.length - 1];
  const steps = { redondeo: 'el redondeo del paso 4', cierre: 'el paso 6',
    guillotina: 'una búsqueda completa limitada a cortes de lado a lado, cuyos planes también valen aquí,' };
  const why = {
    area: 'bastó comparar el área de las piezas con la de las láminas',
    dff: 'bastó una cota inferior basada en funciones duales factibles (paso 3)',
    lp: 'la cota de la relajación lineal alcanzó al plan encontrado (paso 4)',
    cierre: `se demostró que es imposible hacerlo con ${sh(ub - 1)} (paso 6)`
  };
  out.push(`<h2>Cómo se llegó a este resultado</h2>
    <p>Para demostrar que un plan es óptimo se necesitan dos cosas: un plan que use ${sh(ub)}, y una
    prueba de que nadie puede usar menos. Lo primero es una <strong>cota superior</strong> y lo segundo una
    <strong>cota inferior</strong>. Cuando ambas coinciden, no queda nada por buscar.</p>`);
  out.push(own(optimal
    ? `las dos cotas llegaron a ${int(ub)}, así que el plan es óptimo. Para probarlo, ${why[proof]}.`
    : `el mejor plan usa ${sh(ub)} y la cota inferior es ${int(lb)}. El óptimo está entre ${int(lb)} y ${int(ub)}.
       El cálculo se detuvo antes de cerrar esa diferencia.`));

  const rows = [['Área', f(info.area), up(info.area)], ['Funciones duales factibles', f(info.dff), info.lb0]];
  if (lp && lp.done) rows.push(['Relajación lineal', f(lp.bound), up(lp.bound)]);
  if (optimal && proof === 'cierre') rows.push(['Cierre de la brecha', '—', lb]);
  out.push(`<div class="wide"><table class="result-table">
    <thead><tr><th>Cota inferior</th><th class="num">Valor</th><th class="num">Láminas necesarias</th></tr></thead>
    <tbody>${rows.map(r => `<tr><td>${r[0]}</td><td class="num">${r[1]}</td><td class="num">${int(r[2])}</td></tr>`).join('')}
    <tr><td><strong>Plan encontrado (cota superior)</strong></td><td class="num"></td><td class="num"><strong>${int(ub)}</strong></td></tr></tbody>
    </table></div>`);

  // ── 1. Modelo
  out.push(`<h3>1. El modelo</h3>
    <p>Es un <em>problema de corte de stock en dos dimensiones</em>. En vez de decidir la posición de cada pieza,
    se decide cuántas veces usar cada <strong>patrón</strong>, es decir, cada forma válida de llenar una lámina
    (formulación de Gilmore y Gomory):</p>
    <pre>min   Σⱼ xⱼ
s.a.  Σⱼ aᵢⱼ xⱼ ≥ dᵢ     para cada tipo de pieza i
      xⱼ ≥ 0 y entero

xⱼ   veces que se corta el patrón j
aᵢⱼ  piezas de tipo i en el patrón j
dᵢ   piezas de tipo i pedidas</pre>
    <p>Es un programa lineal entero con una dificultad: hay muchísimos patrones, y ni siquiera es fácil saber si un
    grupo de piezas cabe en una lámina. El problema es NP-difícil, así que no se conoce un método rápido para todos los casos.</p>
    ${own(`hay ${int(info.types)} ${info.types === 1 ? 'restricción' : 'restricciones'} de demanda, una por cada medida distinta,
      y ${int(info.items)} piezas en total. El plan usa ${int(sol.patterns.length)} ${sol.patterns.length === 1 ? 'patrón distinto' : 'patrones distintos'}.
      ${guillotine ? 'Solo valen los patrones que se pueden cortar de lado a lado.' : 'Vale cualquier patrón sin piezas superpuestas.'}`)}`);

  // ── 2. Heurística
  out.push(`<h3>2. Cota superior: encontrar un buen plan</h3>
    <p>Una <strong>heurística</strong> construye planes rápido, sin garantizar que sean óptimos. Aquí se llena una lámina
    a la vez: se ordenan las piezas, por ejemplo de mayor a menor, y cada una va al espacio libre donde mejor calza.
    Se repite con muchos órdenes y reglas, algunos al azar, y se conserva el mejor plan. Cualquier plan válido es una cota superior:
    el óptimo no puede ser peor.</p>
    ${own(`se construyeron ${int(info.plans)} planes completos y el mejor usó ${sh(info.ub0)}. Se obtuvo con
      ${info.sideToSide ? 'la estrategia de guillotina, que parte cada espacio libre en dos con un corte de lado a lado'
        : 'la estrategia MAXRECTS, que lleva la cuenta de todos los espacios libres rectangulares, aunque se traslapen'}.
      ${last ? `Después, ${steps[last.by]} lo mejoró a ${int(ub)}.` : ''}`)}`);

  // ── 3. Área y DFF
  const better = up(info.dff) > up(info.area);
  out.push(`<h3>3. Cota inferior rápida: área y funciones duales factibles</h3>
    <p>La cota más simple es el área: si las piezas suman 4,2 láminas de superficie, se necesitan al menos 5. El kerf se suma a las
    piezas y también a la lámina, porque la última pieza de una fila no necesita un corte más allá del borde.</p>
    <p>El área ignora la forma. Por ejemplo, dos piezas algo más anchas y altas que media lámina nunca caben juntas, aunque el área
    alcance. Las <strong>funciones duales factibles</strong> (DFF) corrigen eso: son funciones <em>f</em> que cambian las medidas de forma que,
    si un grupo de largos cabe en 1, sus valores transformados también suman a lo más 1. Una pieza de más de la mitad puede
    pasar a contar como 1 completo. Al aplicarlas al ancho y al alto, la suma de las "áreas transformadas" sigue siendo una cota válida, a menudo mayor.</p>
    <pre>L = ⌈ Σᵢ dᵢ · f(wᵢ/W) · g(hᵢ/H) ⌉</pre>
    <p>Si una pieza se puede rotar, se usa su orientación de menor valor, para no exagerar la cota.</p>
    ${own(`la lámina con kerf mide ${int(W)} × ${int(H)}. El área da ${f(info.area)}, o sea, al menos ${sh(up(info.area))}.
      Entre muchas combinaciones de DFF, la mejor da ${f(info.dff)}: ${better ? `sube la cota a ${int(info.lb0)}` : `la cota queda en ${int(info.lb0)}, igual que con el área`}.`)}`);

  // ── 4. Generación de columnas
  const byRounding = info.improved.filter(s => s.by === 'redondeo').pop();
  const rounding = byRounding ? `Al redondear su solución se obtuvo un plan de ${sh(byRounding.ub)}.` : '';
  let lpCase;
  if (!lp) lpCase = optimal
    ? 'no hizo falta, porque las cotas ya coincidían en el paso 3.'
    : 'no se alcanzó a llegar a esta etapa.';
  else if (lp.done) lpCase = `en ${int(lp.rounds)} ${lp.rounds === 1 ? 'ronda' : 'rondas'}, con ${int(lp.columns)} patrones en el maestro, se llegó a que ninguno
      más mejora el resultado. La cota es ${f(lp.bound)}, es decir, al menos ${sh(up(lp.bound))}.${lp.exact ? '' : ' Como quedaron grupos de piezas sin decidir, la cota se ajustó a la baja para que siga siendo válida.'}
      ${rounding}`;
  else lpCase = `se hicieron ${int(lp.rounds)} rondas, con ${int(lp.columns)} patrones, y el maestro iba en ${f(lp.value)}. El cálculo se detuvo antes de
      confirmar que no quedaban patrones por agregar. <strong>Ese valor todavía no es una cota inferior</strong>: con más patrones podría bajar.`;
  out.push(`<h3>4. Cota inferior fuerte: relajación lineal y generación de columnas</h3>
    <p>Si se permite que las xⱼ tengan decimales, queda un programa lineal (PL), mucho más fácil. Como se quitó una restricción, su óptimo nunca es mayor que
    el entero: sirve como cota inferior, y se redondea hacia arriba porque no existen fracciones de lámina.</p>
    <p>No se pueden escribir todos los patrones, así que se parte con unos pocos (el <strong>problema maestro restringido</strong>) y se agregan
    solo los que ayudan. Para encontrarlos se usa el <strong>dual</strong>:</p>
    <pre>max   Σᵢ dᵢ πᵢ
s.a.  Σᵢ aᵢⱼ πᵢ ≤ 1      para cada patrón j
      πᵢ ≥ 0</pre>
    <p>πᵢ es el <strong>precio sombra</strong> de la pieza i: cuánta lámina "cuesta" pedir una más. El <strong>costo reducido</strong> de un patrón es
    1 − Σᵢ aᵢ πᵢ. Si es negativo, sus piezas valen más que la lámina que ocupan y conviene agregarlo. Buscar el patrón más valioso es el
    <strong>subproblema de pricing</strong>, una mochila en dos dimensiones. Cuando ninguno supera el valor 1, el PL quedó resuelto con todos los
    patrones posibles, aunque nunca se hayan escrito.</p>
    <p>La solución del PL también sirve para construir planes. Se fija la parte entera de cada xⱼ (si un patrón sale 7,4 veces, se corta 7),
    se resuelve de nuevo lo que falta y se repite. Esto se llama <strong>redondeo</strong> o <em>diving</em>, y suele dar planes muy cercanos a la cota.</p>
    ${own(lpCase)}`);
  if (lp && lp.done) out.push(`<div class="wide"><table class="result-table">
    <thead><tr><th>Pieza</th><th class="num">Área (fracción de lámina)</th><th class="num">Precio sombra π</th></tr></thead>
    <tbody>${pieces.map((p, i) => `<tr><td>${esc(p.label)}</td>
      <td class="num">${f((p.w + sol.kerf) * (p.h + sol.kerf) / (W * H))}</td><td class="num">${f(lp.price[i])}</td></tr>`).join('')}</tbody></table></div>
    <p>Un precio mayor que el área indica una pieza difícil de acomodar: obliga a perder material a su alrededor.
    Un precio menor indica una pieza que rellena espacios sobrantes.</p>`);

  // ── 5. Factibilidad
  const total = checks.yes + checks.no + checks.unknown;
  out.push(`<h3>5. ¿Cabe este grupo de piezas en una lámina?</h3>
    <p>Los pasos 4 y 6 necesitan responder esto muchas veces y sin equivocarse. ${guillotine
      ? `Con cortes de lado a lado, todo patrón se arma uniendo bloques de a dos, uno al lado del otro o uno sobre otro. Con
         <strong>programación dinámica</strong> se calculan las medidas que puede ocupar cada subgrupo y se guardan solo las no dominadas: si un bloque
         es más ancho y más alto que otro con las mismas piezas, se descarta.`
      : `Se usa <strong>branch &amp; bound</strong>: se colocan las piezas de abajo hacia arriba, siguiendo el perfil superior de lo ya colocado. Cada rama
         prueba una pieza distinta en el hueco más bajo, o lo deja vacío. Se poda una rama cuando el área libre ya no alcanza. Basta con probar
         posiciones que sean sumas de medidas de piezas, porque todo patrón se puede empujar hacia una esquina sin que deje de ser válido.`}</p>
    <p>Si no se logra decidir a tiempo, el grupo se trata como posible al calcular cotas y nunca se usa en un plan. Así, la duda puede dejar
    la cota más baja, pero nunca falsa.</p>
    ${own(total ? `se revisaron ${int(total)} grupos: caben ${int(checks.yes)}, no caben ${int(checks.no)} y sin decidir quedaron ${int(checks.unknown)}.`
      : 'no hizo falta revisar grupos.')}`);

  // ── 6. Cierre
  let cl;
  if (!close) cl = optimal ? 'no hizo falta, porque las cotas ya coincidían.' : 'no se alcanzó a llegar a esta etapa.';
  else {
    cl = `se buscó un plan con K = ${int(close.k)}. Con z = ${f(close.z)}, el margen es ${f(close.slack)}. `;
    if (close.result === null) cl += 'El cálculo se detuvo antes de terminar esta búsqueda.';
    else cl += `Quedaron ${int(close.patterns)} patrones candidatos. ` + {
      imposible: `Ninguna combinación cubre la demanda, así que ${sh(close.k)} no alcanzan y ${int(close.k + 1)} es el óptimo.`,
      mejora: `Con ellos se encontró un plan de ${sh(close.k)}, mejor que el anterior.`,
      pendiente: 'Los que faltan por decidir impidieron concluir.'
    }[close.result];
  }
  out.push(`<h3>6. Cerrar la brecha</h3>
    <p>La cota del PL puede quedar por debajo del mejor plan. Entonces se pregunta directamente: ¿existe un plan con
    K láminas, una menos que el actual? Los precios sombra permiten descartar casi todo. Si z = Σᵢ dᵢ πᵢ, los costos reducidos de las
    K láminas suman a lo más K − z. Como ninguno es negativo, <strong>ningún patrón con costo reducido mayor que K − z puede estar en ese plan</strong>.</p>
    <p>Quedan pocos candidatos y se prueban todas sus combinaciones, también con branch &amp; bound. Si aparece un plan, mejora la cota superior y
    se repite. Si no existe, la cota inferior sube a K + 1 y el plan actual es óptimo.</p>
    ${own(cl)}`);

  // ── 7. Conclusión
  out.push(`<h3>7. Conclusión</h3>
    <p>${optimal
      ? `Cota inferior = cota superior = ${int(ub)}. Esto demuestra que no existe un plan con menos láminas <strong>para estas medidas y opciones</strong>
         (${sol.allowRotation ? 'con' : 'sin'} rotación, ${guillotine ? 'solo cortes de lado a lado' : 'corte libre'}). Puede haber otros planes con ${sh(ub)}, pero ninguno con menos.`
      : `La brecha es de ${sh(ub - lb)}: (${int(ub)} − ${int(lb)}) / ${int(ub)} = ${f((ub - lb) / ub * 100, 1)} %. El plan es válido y, en el peor caso, usa
         ${sh(ub - lb)} de más. Una brecha abierta no significa que el plan sea malo: puede ser óptimo y faltar solo la demostración.
         "Buscar óptimo" con más tiempo puede cerrarla.`}</p>
    <h3>Para estudiar más</h3>
    <ul>
      <li>Gilmore y Gomory (1961, 1963), <em>A linear programming approach to the cutting-stock problem</em>: generación de columnas.</li>
      <li>Fekete y Schepers (2001), <em>New classes of fast lower bounds for bin packing problems</em>: funciones duales factibles.</li>
      <li>Jylänki (2010), <em>A thousand ways to pack the bin</em>: heurísticas MAXRECTS y de guillotina.</li>
    </ul>`);
  return out.join('\n');
}
