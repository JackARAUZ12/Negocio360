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
