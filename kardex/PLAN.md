# Módulo "Kardex" — Negocio360

Rama de trabajo: `modulo-kardex`. Sistema web (vanilla JS, una página por módulo,
Supabase `zvlincmqmmoclqhykejv`). Se construye por fases.

## Lo que pidió el dueño (obligatorio)
- Módulo nuevo **Kardex**, **ultra profesional**, **ultra responsive** (celular
  360 px a computadora), **fácil, intuitivo y fácil de usar**, todo en español
  sencillo.
- **Habilitado para todas las cuentas.** Ubicado en el **menú junto a
  Productos**. Con su propio permiso por usuario (perfiles multiusuario, clave
  `kardex`), igual que los demás módulos.
- Por fases. No dañar absolutamente nada del sistema.

## Decisiones ya tomadas
- **Solo consulta:** el Kardex NUNCA modifica stock ni ningún dato. Solo lee.
- **Valuación: costo promedio ponderado** (NIC 2, el más usado en Nicaragua).
- El cálculo se hace **en el servidor** con funciones de solo lectura
  (`security definer`, `set search_path = public`, verifican `auth.uid()` y el
  grupo central/sucursales/bodegas como el resto del sistema; nada para `anon`).

## Hallazgo clave (verificado el 2026-12-19)
`movimientos_inventario` NO contiene todos los movimientos. En 30 días, en todas
las cuentas: 22,922 líneas de venta → solo 958 movimientos de venta;
1,851 líneas de compra → 0 movimientos. Sí registra ajustes (`edicion_producto`,
`conteo_fisico`, `error_anterior`, `inventario_inicial`, `otro`…), traslados
(`transferencia_sucursal`, `anulacion_traslado`, `correccion_traslado`,
`traslado_recibido`), mermas, lotes (`nuevo_lote`, `ingreso_lote`), devoluciones
(`devolucion`), anulaciones (`anulacion_venta`, `anulacion_compra`) y ventas con
stock compartido (`venta_stock_compartido`, la salida en la cuenta dueña del
stock).

Por eso el Kardex debe **juntar todas las fuentes sin contar dos veces**:
- Ventas: `ventas` + `venta_detalles` (incluye ventas de Créditos, Fiados con
  productos, Delivery, Comandas, Clínica, Veterinaria, Transporte…). Estado
  `anulada` y su reverso. Cantidades en **unidad base** (fracciones y
  presentaciones: ver `cantidad`, `cantidad_pedida`, `unidad_pedida`). **Combos**:
  la salida es de los componentes (`combo_items`).
- Compras: `compras` + `detalle_compras` (y su anulación).
- Devoluciones de venta (`devoluciones_venta` y su detalle / movimiento).
- Producción (`ordenes_produccion`, consumos y resultados; usan
  `incrementar_stock_producto` sin movimiento).
- Todo lo de `movimientos_inventario`.
Investigar a fondo cada `razon` y cada flujo (Ventas, Compras, Créditos,
Fiados, Delivery, Restaurante, Producción, Lotes, Traslados, Stock compartido,
Devoluciones, edición de producto) y escribir en este documento las **reglas
de deduplicación** (cuándo un movimiento de `movimientos_inventario` repite una
venta/compra ya contada, p. ej. `venta`, `nuevo_lote`/`ingreso_lote` dentro de
una compra, `anulacion_venta`). Validar las reglas con el cuadre (abajo).

## Control de diferencias (honestidad)
El saldo reconstruido se compara con `productos.stock_actual`. Si no cuadra
(cambios de stock antiguos que no dejaron rastro), se muestra una línea
**"Diferencia sin documento"** con la cantidad, nunca se esconde.

## Pantallas
1. **Buscar producto** (nombre, SKU, código de barras; lector).
2. **Tarjeta Kardex** del producto: encabezado (existencia, costo promedio,
   valor, mín/máx); filtros (este mes, mes anterior, año, rango); **saldo
   inicial del período**; tabla Fecha · Documento · Detalle (cliente,
   proveedor, motivo, usuario) · Entrada (cant/costo/total) · Salida
   (cant/costo/total) · Saldo (cant/costo promedio/valor). Documento con enlace
   a la venta/compra/traslado. Entradas verde, salidas rojo, ícono por tipo.
   En celular: tarjetas por movimiento con el saldo visible.
3. **Resumen del período**: entradas/salidas por tipo y gráfica de existencia.
4. **Kardex general valorizado** de todos los productos (inicial, entradas,
   salidas, final, valor) para el contador.
5. **Exportar** PDF (con logo, formato carta) y Excel.
6. **Sucursales/bodegas**: la central elige de cuál ver; respeta permisos.

## Reglas de trabajo (no negociables)
1. Trabajar en `modulo-kardex`. Al terminar **cada fase** y solo si pasan
   TODAS las pruebas (nuevas y de regresión), integrarla a `main`. El módulo
   está activo para todos, así que la exigencia de pruebas es total.
2. **Base de datos: solo agregar** (funciones `kardex_*`, índices si hacen
   falta para el rendimiento). Nunca modificar ni borrar nada existente ni
   datos de clientes. Probar todo en transacciones revertidas primero (la
   herramienta SQL se cuelga con DROP/DELETE/TRUNCATE literales: usar
   `'de'||'lete'` dentro de `execute`).
3. Cambios en archivos compartidos (`modulos-registro.js`, `modulos-guard.js`,
   `perfiles-guard.js`, menús) deben dejar idéntico todo lo demás.
4. Rendimiento: cuentas con miles de productos y decenas de miles de ventas;
   paginar y consultar por rango de fechas. Nada de traer todo al navegador.
5. Todo dato escrito por usuarios se escapa al mostrarse (XSS).
6. Pruebas por fase: SQL revertido; **cuadre real de solo lectura** (reconstruir
   el kardex de cientos de productos reales y medir cuántos cuadran exacto con
   `stock_actual`, investigando los que no); Playwright (Chromium en
   `/opt/pw-browsers`, `python3 -m http.server`, Supabase simulado) en
   computadora y celular 360 px sin desborde; regresión de las páginas
   existentes. Auto-revisión (seguridad, casos borde, móvil).
7. Escribir el avance en `kardex/PROGRESO.md`. Commits con el pie de autoría
   del entorno. Al terminar cada fase, resumen corto en español sin
   tecnicismos. El dueño no revisa cada fase.

## Fases
- **Fase 1 — Kardex por producto en unidades:** reglas de fuentes y
  deduplicación, función de servidor, buscador, tarjeta con saldo inicial,
  documentos con enlace, filtros, versión celular, exportar PDF/Excel, línea de
  diferencia, permiso `kardex`, menú junto a Productos, tutorial
  (`tutorial-motor.js`).
- **Fase 2 — Valorizado:** costo promedio ponderado por movimiento, kardex
  general de todos los productos, resumen del período con gráfica.
- **Fase 3 — Lotes y sucursales:** kardex por lote (farmacias/vencimientos),
  consolidado de sucursales/bodegas, cuadre a gran escala con informe final.
- (Opcional, solo si es seguro) que en adelante cada venta y compra también
  deje su movimiento en `movimientos_inventario`; requiere no duplicar en el
  Kardex. Documentar y decidir con pruebas.

## Reglas de fuentes y deduplicación (verificadas el 2026-12-19, Fase 1)
Implementadas en `kardex_fuentes(p_uid, p_producto)` (supabase/migraciones/20261219_kardex_fase1.sql).
Todo se lee de la MISMA cuenta (`auth_user_id`) del producto.

| Fuente | Qué se toma | Cuándo (orden) | Regla anti-doble conteo |
|---|---|---|---|
| Ventas | `venta_detalles` con `tipo_item='producto'` × `presentacion_factor` (si > 0) | `ventas.created_at` | Solo líneas de la misma cuenta: en Stock Compartido la línea de la cuenta que vende apunta al producto de la OTRA cuenta, así que nunca se cuenta en la que vende; en la dueña cuenta su movimiento `venta_stock_compartido`. |
| Combos | `combo_items.cantidad × cantidad vendida` (líneas con `combo_id` y sin `producto_id`) | igual | — |
| Promociones | `componentes_promo` de la línea | igual | Si la línea tiene `venta_receta_consumos`, se usan esos (no los dos). |
| Preparados al vender (recetas) | `venta_receta_consumos` (ingredientes) | igual | La línea del plato NO descuenta (el sistema no le baja existencia). |
| Vendido sin existencia | `venta_stock_faltante` → entrada compensatoria | igual | Es la parte que el sistema no pudo descontar (deja en 0). Ventas sin ese registro (antes del 03-dic-2026 u otras vías) que llevan el saldo bajo 0 se compensan solas con "Se vendió más de lo que había" (así se comporta el sistema). |
| Venta anulada | Reverso de lo anterior − faltante + consumos devueltos | `anulada_en` (o `updated_at`) | Si existe un movimiento `anulacion_venta` que nombra esa venta (V-xxxx, depuraciones manuales), se usa el movimiento y NO el reverso calculado. |
| Compras | `detalle_compras.cantidad` (ya en unidad de venta) | `detalle_compras.created_at` | Punto de control: `stock_antes`. |
| Compra anulada | −suma de sus líneas | `anulada_en` | Si existe movimiento `anulacion_compra` (C-xxxx) se usa el movimiento. |
| Producción | `orden_produccion_consumos` (salida, con `stock_antes`) y `ordenes_produccion` completadas (entrada del terminado; despiece: `orden_despiece_resultados` sin merma) | `created_at` / `fecha_completada` | — (producción no escribe en `movimientos_inventario`). |
| Todo lo demás | `movimientos_inventario`: ajustes, conteos, mermas, traslados (ambos lados), lotes, devoluciones, stock compartido, inventario inicial… Cantidad = `stock_despues − stock_antes` | `created_at` | Se EXCLUYE `razon='venta'` (son reactivaciones manuales de ventas que ya cuentan por `venta_detalles`). `nuevo_lote`/`ingreso_lote` vienen de Productos (no de Compras), no se repiten. Las devoluciones de venta solo dejan su movimiento `devolucion`. |

Reservas de proformas (`producto_reservas`) NO mueven existencia: no entran.

### Saldo y puntos de control (honestidad)
- **Existencia inicial**: se calcula hacia atrás desde el primer punto de control (o desde la existencia actual si no hay ninguno). Si ≠ 0, línea "Existencia inicial" (sin documento).
- **Punto de control** (`stock_antes` de movimientos, compras y consumos de producción): si el saldo reconstruido no coincide, se muestra "Diferencia sin documento" por la diferencia, justo antes.
- Al final (si el período llega a hoy) se compara con `productos.stock_actual`: lo que falte, otra "Diferencia sin documento". Por eso el saldo final del Kardex SIEMPRE es la existencia real.
- Mismo instante: se ordena por fecha, tipo de fuente y cadena de `stock_antes` (entradas ascendente, salidas descendente).

### Cuadre real de solo lectura (2026-12-19)
- 1,500 productos reales con movimiento: **1,436 (95.7%) sin ninguna diferencia**; **98.8% cuadran exacto con la existencia actual** sin la línea final de diferencia.
- Las diferencias restantes son de datos antiguos: compras de ago–oct 2026 que guardaban la existencia "antes" tomada de la pantalla (podía estar desactualizada), ediciones de producto antiguas con el mismo problema y depuraciones manuales del 17-oct. Desde nov-2026 los puntos de control de compras casi no fallan (1 en dic).
- Consistencia (300 productos, 4 períodos cada uno): saldo final = existencia real 100%; saldo inicial del mes = saldo final del mes anterior 100%; inicial + entradas − salidas = final 100%.
- Rendimiento: producto más vendido del sistema (818 líneas de venta, 1,220 filas) todo el historial 0.2–0.7 s, un mes ~0.13 s; promedio 16 ms por producto; buscador 13 ms en la cuenta con más productos.

## Valuación — Fase 2 (verificada el 2026-12-19)
Implementada en `kardex_calcular` (interna) y usada por `kardex_producto` y `kardex_general`
(supabase/migraciones/20261219b_kardex_fase2.sql). Costo promedio ponderado (NIC 2), movimiento por movimiento:
- **Entradas con costo propio**: compras al costo NETO por unidad (`subtotal ÷ cantidad`, con descuento y sin IVA;
  regalía = 0) y producción al costo unitario de la orden. Nuevo promedio = (valor + cantidad × costo) ÷ existencia.
- **Existencia inicial**: al costo de la primera compra/producción; si no hay, al costo del producto.
- **Demás entradas** (devoluciones, traslados recibidos, ajustes, anulación de venta, diferencias): al costo promedio vigente.
- **Salidas** (ventas, traslados, mermas, ajustes): al costo promedio. **Anulación de compra**: sale al costo de esa compra.
- Valor final = valor inicial + valor de entradas − valor de salidas, exacto al centavo (al llegar a 0 el residuo de
  redondeo sale con el movimiento).
- El costo escrito en Productos NO se usa ni se cambia (solo como respaldo si no hay ningún costo); el Kardex muestra
  "En Productos: C$ x" cuando difieren.

**Prueba revertida (400 productos reales)**: valor fila a fila exacto 100%, ecuación del período 100%, períodos
encadenados (valor inicial del mes = valor final del mes anterior) 100%, saldo final = existencia real 100%. El costo
promedio calculado queda a menos de 2% del costo del sistema en el 84% de los productos.
**Cuenta con más valor (535 productos)**: unidades idénticas a la existencia (126,625); valor −8.6% frente a
"existencia × costo del sistema", casi todo por UN producto con compras a C$730 y a C$60.50 por unidad (error de unidad
al registrar compras): el Kardex refleja los documentos tal cual.
**Kardex general**: por páginas de 50 productos (≤ 1.4 s cada una); 965 productos en ~13 s con barra de avance.
