# Optimizador de Corte 2D

Calcula cómo cortar piezas rectangulares usando **la menor cantidad de láminas posible**. Sirve para madera, vidrio, metal y otros materiales en plancha.

Funciona en el navegador: no hay que instalar nada y los datos no salen de tu equipo.

**[Abrir la herramienta](https://mplsolutions.github.io/optimizador-corte-2d/)**

![Plan de corte del ejemplo 2, agrupado en patrones](docs/captura.png)

## El problema

Tienes láminas de una medida fija y una lista de piezas por cortar. Según cómo las acomodes, puedes necesitar más o menos láminas. Encontrar el mínimo a mano es difícil, porque las combinaciones crecen muy rápido con cada pieza.

La herramienta entrega un plan de corte e indica si está **demostrado** que no existe otro con menos láminas.

## Cómo usarla

1. Carga uno de los tres ejemplos, o elige **Lista vacía** para partir de cero.
2. Ingresa el ancho y alto de la lámina, y el **kerf**: el material que se come la sierra en cada corte.
3. Agrega las piezas con su ancho, alto y cantidad. Después puedes editar cualquier dato directamente en la lista.
4. Elige las opciones:
   - **Permitir rotación 90°**: desactívala si importa la veta o el sentido del material.
   - **Solo cortes de lado a lado (guillotina)**: actívala según tu máquina (ver tabla).
5. Presiona un botón:
   - **Calcular cortes**: responde en unos 4 segundos como máximo.
   - **Buscar óptimo**: sigue hasta demostrar el óptimo o agotar el tiempo que indiques. Puedes detenerlo y conservar lo encontrado.
6. Recorre los patrones con las flechas `←` `→` y ajusta el zoom con `+` y `-`.
7. Usa **Imprimir o guardar PDF** para llevar el plan al taller: un resumen y una hoja por patrón.

| Tu máquina | Opción guillotina |
|---|---|
| Seccionadora, sierra de mesa, cizalla, cortador de vidrio | Activada |
| Router CNC, láser, plasma, chorro de agua | Desactivada |

## Cómo leer el resultado

| Mensaje | Significado |
|---|---|
| **Óptimo demostrado: 15 láminas** | Con las opciones elegidas, no existe un plan con menos láminas. |
| **11 láminas. Óptimo sin demostrar: el mínimo posible es 10** | El plan es válido. Podría existir uno de 10, pero no de 9. |

Las láminas que llevan las mismas piezas se agrupan en un **patrón**, con las veces que hay que cortarlo. Por ejemplo, "Patrón 1: cortar 12 láminas así".

También se muestran la eficiencia (porcentaje del material aprovechado), el desperdicio en m² y las piezas colocadas.

## Bases del método

Debajo de cada resultado, la herramienta explica paso a paso cómo llegó a él, con los números de ese cálculo. Este es el resumen general.

Es una variante del *2D cutting stock problem*, que es NP-difícil: ningún método conocido resuelve rápido todos los casos. Por eso el cálculo trabaja desde dos lados.

- **Cota superior:** las láminas del mejor plan encontrado.
- **Cota inferior:** las láminas que son imprescindibles para cualquier plan.

Cuando ambas coinciden, el óptimo queda demostrado.

El modelo elige cuántas veces usar cada patrón, es decir, cada forma de llenar una lámina:

```
min   Σ xⱼ                    número de láminas
s.a.  Σ aᵢⱼ · xⱼ ≥ dᵢ   ∀ i    cubrir la demanda de cada pieza
      xⱼ ≥ 0, entero
```

`aᵢⱼ` son las piezas de tipo `i` en el patrón `j`, y `dᵢ` la cantidad pedida. Los pasos son:

1. **Buenos planes iniciales** con heurísticas (MAXRECTS y cortes de guillotina), probando muchos órdenes y reglas.
2. **Cota rápida** con funciones duales factibles, más fuerte que comparar solo áreas.
3. **Generación de columnas**: resuelve la versión continua del modelo y agrega los patrones que la mejoran. Luego la redondea para construir planes mejores.
4. **Verificación exacta** de si un grupo de piezas cabe en una lámina, con o sin guillotina.
5. **Cierre**: si queda diferencia, busca un plan con una lámina menos. Si demuestra que no existe, el actual es óptimo.

Si no alcanza a decidir si un patrón cabe, lo considera posible al calcular la cota y nunca lo usa en el plan. Así ambas cotas son siempre válidas.

**Kerf:** se suma a cada pieza y también a la lámina, porque la última pieza de una fila no necesita un corte más allá del borde.

## Pruebas

Los resultados se contrastaron con métodos independientes en casos aleatorios pequeños:

| Modo | Casos | Comparado con | Errores |
|---|---|---|---|
| Libre | 120 | OR-Tools CP-SAT (no alcanzó a decidir 2) | 0 |
| Guillotina | 177 | Búsqueda exhaustiva | 0 |

Ejemplos de mayor tamaño, en modo libre:

| Pedido | Láminas | Resultado |
|---|---|---|
| 4 tipos, 15 piezas | 2 | Demostrado al instante |
| 7 tipos, 265 piezas (ejemplo 2) | 52 | Demostrado en 1,2 s |
| 8 tipos, 340 piezas (ejemplo 3) | 72 | Demostrado en 1,3 s |
| 6 tipos, 59 piezas | 4 | Demostrado en 37 s |
| 10 tipos, 90 piezas | 11 | Sin demostrar en 45 s (mínimo 10) |

Los tiempos dependen del equipo.

## Limitaciones

- Con muchos tipos de piezas puede acabarse el tiempo sin demostrar el óptimo.
- Trabaja con una sola medida de lámina por cálculo, sin retazos en stock.
- Minimiza las láminas, no el tamaño ni la forma de los retazos.
- El modo guillotina no limita cuántas veces hay que girar el tablero.

## Para desarrolladores

HTML, CSS y JavaScript, sin dependencias ni compilación. Para probarlo, clona el repositorio y abre `index.html`.

```
index.html   Página
style.css    Estilos
app.js       Interfaz
draw.js      Dibujo de los patrones e impresión
explain.js   Explicación teórica de cada resultado
solver.js    Optimización, en un Web Worker para no bloquear la página
docs/        Imágenes del README
```

GitHub Pages publica automáticamente lo que llega a `main`.

---

## Parte del Portal MPL Solutions

Este optimizador es parte del **[Portal de Gestión Empresarial MPL Solutions](https://mplsolutions.github.io/)**, una colección de herramientas gratuitas desarrolladas con Claude AI.

| Herramienta | Descripción |
|---|---|
| [Optimizador de Corte 1D](https://mplsolutions.github.io/optimizador-corte/) | Minimiza desperdicio en cortes lineales (vigas, tubos, perfiles) |
| [Optimizador de Corte 2D](https://mplsolutions.github.io/optimizador-corte-2d/) | Minimiza desperdicio en láminas rectangulares |
| [Evaluador de Proyectos](https://mplsolutions.github.io/evaluador-proyectos/) | VAN, TIR, Payback, análisis de sensibilidad |

---

## Desarrollo

Desarrollado por **Matías Parra** · MPL Solutions  
Construido con Claude AI · Anthropic

---

## Licencia

[MIT](LICENSE) — libre para uso personal y comercial, manteniendo el aviso de autoría.
