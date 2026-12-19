# Progreso — Módulo Kardex

| Fase | Estado | Integrada a main | Notas |
|---|---|---|---|
| 1 — Kardex por producto en unidades | Terminada y probada | Lista; envío a main pendiente de permiso | Reglas y cuadre en PLAN.md |
| 2 — Valorizado | Pendiente | | |
| 3 — Lotes y sucursales | Pendiente | | |

## Bitácora
- 2026-12-19: creada la rama `modulo-kardex` con el plan (`PLAN.md`).
- 2026-12-19 — **Fase 1**:
  - Base de datos (solo se AGREGÓ; nada existente se tocó): `kardex_puede_ver`, `kardex_fuentes` (interna, sin acceso desde la app), `kardex_producto`, `kardex_buscar`, `kardex_documento`, `kardex_cuentas`. Todas de solo lectura, `security definer`, `search_path=public`, nada para `anon`. Archivo: `supabase/migraciones/20261219_kardex_fase1.sql` (aplicado como migraciones `kardex_fase1_*`).
  - Pantalla `kardex.html` + `kardex.js` + `kardex.css`: buscador (nombre/SKU/código, lector con Enter), tarjeta con existencia, mín/máx, costo y valor; períodos (este mes, anterior, año, todo, rango); saldo inicial/final; tabla en computadora y tarjetas en celular; documento en ventana propia (venta, compra, producción, movimiento); filtro entradas/salidas/diferencias; aviso de diferencias; PDF carta horizontal con logo y Excel; selector de sucursal/bodega para la central; tutorial (`kardex`); enlace directo `kardex.html?producto=<id>`.
  - Menú: `modulos-registro.js` (módulo `kardex`, opcional pero activo para todas las cuentas, permiso por usuario) y `modulos-guard.js` (lo coloca justo debajo de Productos en todas las páginas; Panel Agua lo esconde igual que Productos). Respaldo previo en `respaldo_correcciones_20261015/kardex_20261219/`.
  - Pruebas: SQL de permisos y candados (sin sesión, producto/cuenta/documento ajenos, sucursal→central: bloqueados); cuadre real 1,500 productos; consistencia 300 productos × 4 períodos (100%); rendimiento; Playwright `kardex/pruebas/navegador.js` (computadora 1366 px, celular 360 px sin desborde, sucursales, XSS, PDF/Excel, regresión del menú en 9 páginas antes vs después): todo pasa. Regresión de pruebas existentes: Dispositivos 18/18, Restaurante 103/103, Clínica 1,422 correctas y 4 fallas que YA existían sin el Kardex (las mismas 4 al correr la prueba sobre el sistema sin cambios: pestañas internas de Clientes/Campañas y del Panel de Transporte, ajenas a este módulo).
  - **Integración a `main`: pendiente.** Desde esta sesión no se permite enviar a `main`. La rama `modulo-kardex` está lista: `main` no tiene cambios nuevos, así que entra como avance directo, sin conflictos.
