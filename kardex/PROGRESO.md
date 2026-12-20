# Progreso — Módulo Kardex

| Fase | Estado | Integrada a main | Notas |
|---|---|---|---|
| 1 — Kardex por producto en unidades | Terminada y probada | Sí (c32874b, integrada desde la sesión principal) | Reglas y cuadre en PLAN.md |
| 2 — Valorizado | Terminada y probada | Sí (2db27fc) | Valuación en PLAN.md |
| 3 — Lotes y sucursales | Terminada y probada | Pendiente (la integra la sesión principal) | Informe final en INFORME_CUADRE.md |

## Bitácora
- 2026-12-19: creada la rama `modulo-kardex` con el plan (`PLAN.md`).
- 2026-12-19 — **Fase 1**:
  - Base de datos (solo se AGREGÓ; nada existente se tocó): `kardex_puede_ver`, `kardex_fuentes` (interna, sin acceso desde la app), `kardex_producto`, `kardex_buscar`, `kardex_documento`, `kardex_cuentas`. Todas de solo lectura, `security definer`, `search_path=public`, nada para `anon`. Archivo: `supabase/migraciones/20261219_kardex_fase1.sql` (aplicado como migraciones `kardex_fase1_*`).
  - Pantalla `kardex.html` + `kardex.js` + `kardex.css`: buscador (nombre/SKU/código, lector con Enter), tarjeta con existencia, mín/máx, costo y valor; períodos (este mes, anterior, año, todo, rango); saldo inicial/final; tabla en computadora y tarjetas en celular; documento en ventana propia (venta, compra, producción, movimiento); filtro entradas/salidas/diferencias; aviso de diferencias; PDF carta horizontal con logo y Excel; selector de sucursal/bodega para la central; tutorial (`kardex`); enlace directo `kardex.html?producto=<id>`.
  - Menú: `modulos-registro.js` (módulo `kardex`, opcional pero activo para todas las cuentas, permiso por usuario) y `modulos-guard.js` (lo coloca justo debajo de Productos en todas las páginas; Panel Agua lo esconde igual que Productos). Respaldo previo en `respaldo_correcciones_20261015/kardex_20261219/`.
  - Pruebas: SQL de permisos y candados (sin sesión, producto/cuenta/documento ajenos, sucursal→central: bloqueados); cuadre real 1,500 productos; consistencia 300 productos × 4 períodos (100%); rendimiento; Playwright `kardex/pruebas/navegador.js` (computadora 1366 px, celular 360 px sin desborde, sucursales, XSS, PDF/Excel, regresión del menú en 9 páginas antes vs después): todo pasa. Regresión de pruebas existentes: Dispositivos 18/18, Restaurante 103/103, Clínica 1,422 correctas y 4 fallas que YA existían sin el Kardex (las mismas 4 al correr la prueba sobre el sistema sin cambios: pestañas internas de Clientes/Campañas y del Panel de Transporte, ajenas a este módulo).
  - **Integración a `main`: pendiente.** Desde esta sesión no se permite enviar a `main`. La rama `modulo-kardex` está lista: `main` no tiene cambios nuevos, así que entra como avance directo, sin conflictos.
- 2026-12-19 — Fase 1 integrada a `main` desde la sesión principal (fast-forward hasta c32874b).
- 2026-12-19 — **Fase 2 (valorizado)**:
  - Base de datos (solo funciones `kardex_*`): `kardex_fuentes` ahora da el costo neto de compras; nueva `kardex_calcular` (interna, sin acceso desde la app) con costo promedio ponderado; `kardex_producto` la usa (misma firma); nueva `kardex_general` (por páginas, máx. 100). Probado primero en transacción revertida; migración `kardex_fase2_valorizado`.
  - Pantalla: botón Unidades/Valorizado (se recuerda); tabla valorizada (entrada, salida y saldo con costo y total); valores en el resumen; costo promedio y valor del inventario del Kardex en el encabezado; gráfica de existencia del período (con dato al pasar el dedo/mouse); entradas y salidas por tipo; vista "Todos los productos" (inicial, entradas, salidas, final, costo y valor por producto, totales, filtro, ocultar vacíos, barra de avance) con PDF y Excel; PDF y Excel del producto con valores.
  - Pruebas: SQL revertido (400 productos, invariantes 100%), cuenta grande, permisos (`kardex_calcular` sin acceso; general de otra cuenta bloqueado), Playwright ampliado (gráfica, valorizado, general, exportes, celular 360 px): todo pasa.
- 2026-12-20 — Fase 2 integrada a `main` (2db27fc).
- 2026-12-20 — **Fase 3 (lotes, sucursales e informe final)**:
  - Base de datos: nueva `kardex_lotes` (solo lectura, mismos permisos). Por cada lote muestra la entrada con su compra, las ventas con ese lote, las devoluciones al proveedor y las "salidas por vencimiento" sin documento por lote. Probada en transacción revertida; migración `kardex_fase3_lotes`.
  - Pantalla: sección **Lotes** en la tarjeta del producto (vencimiento con estado, detalle por lote, aviso de unidades sin lote). En "Todos los productos", la central puede elegir **Todas las sucursales y bodegas (consolidado)**: ve la tabla por sucursal con total del grupo y los productos sumados por nombre; al tocar uno ve su existencia en cada sucursal y puede abrir su Kardex. Los PDF y Excel indican "consolidado".
  - Cuadre a gran escala: 5,017 productos (30% al azar), 97.8% sin diferencias. Ver `INFORME_CUADRE.md`.
  - Pruebas Playwright ampliadas (lotes, consolidado, "Ver Kardex" por sucursal): todo pasa. No se tocaron archivos compartidos en esta fase.
