# ✦ Optimizador de Corte 2D

Herramienta web para planificar cortes en láminas rectangulares (madera, vidrio, metal) usando **la menor cantidad de láminas**. Corre completa en el navegador, sin instalación ni librerías externas.

🔗 **[Abrir herramienta](https://MPLSOLUTIONS.github.io/optimizador-corte-2d/)**

## Cómo usar

1. Ingresa las medidas de la lámina y el **kerf** (ancho de corte de la sierra).
2. Agrega las piezas con ancho, alto y cantidad.
3. Elige si se permite rotar las piezas 90°.
4. Activa **Solo cortes de lado a lado (guillotina)** si usas seccionadora, sierra de mesa, cizalla o cortador de vidrio. Con CNC, láser o chorro de agua no hace falta.
5. Presiona:
   - **Calcular cortes**: resultado en unos 2 segundos como máximo.
   - **Buscar óptimo**: sigue hasta demostrar el óptimo o agotar el tiempo indicado. Se puede detener y conservar lo encontrado.

## Qué significa el resultado

- **Óptimo demostrado**: no existe un plan con menos láminas.
- **Mínimo posible: N**: se acabó el tiempo sin demostrarlo. El plan mostrado es válido y nadie puede usar menos de N láminas.

El problema es NP-difícil: ningún método demuestra el óptimo de todos los pedidos en poco tiempo.

## Método (`solver.js`)

1. **Cota superior**: MAXRECTS con muchos órdenes y reglas de colocación.
2. **Cota inferior rápida**: funciones duales factibles (DFF).
3. **Generación de columnas**: programa lineal maestro y mochila 2D exacta para buscar láminas que mejoren la cota.
4. **Factibilidad exacta de una lámina**: branch & bound sobre el perfil de la lámina o, en modo guillotina, combinación exacta de bloques.
5. **Cierre**: con los precios duales se enumeran las únicas láminas que podrían formar parte de un plan con una lámina menos, y se busca ese plan. Si no existe, el actual es óptimo.

Si una lámina no se alcanza a decidir, se considera posible al calcular la cota y nunca se usa en el plan, por lo que ambos límites son siempre válidos.

## Limitaciones

- Sin la opción guillotina el empaquetado es libre, y algunos planes no se pueden cortar con herramientas que solo cortan de lado a lado.
- El modo guillotina no limita el número de etapas ni de giros del tablero.
- Los pedidos con muchos tipos de piezas pueden terminar sin demostración.
- Se minimiza el número de láminas, no el tamaño de los retazos.

## Estructura

```
index.html   Página
style.css    Estilos
app.js       Interfaz y dibujo
solver.js    Optimización
```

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

MIT — libre para uso personal y comercial.
