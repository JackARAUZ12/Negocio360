# Informe final de cuadre — Módulo Kardex (20-dic-2026)

Solo lectura sobre la base real. No se cambió ningún dato. Solo números agregados; no incluye nombres de clientes ni de negocios.

## Cómo se midió
Para cada producto se reconstruyó todo su Kardex con `kardex_calcular`. Las fuentes fueron ventas, compras, producción, `movimientos_inventario` y anulaciones, con las reglas de `PLAN.md`. Se contó si aparece alguna **"Diferencia sin documento"**: en algún punto de control o al final contra `productos.stock_actual`.
Por construcción, el saldo final del Kardex siempre es igual a la existencia real. Lo que se mide es cuántas veces hace falta una línea de diferencia para lograrlo.

## Resultados
| Medición | Resultado |
|---|---|
| Productos revisados (muestra aleatoria del 30% de los 16,556 productos, de 114 cuentas) | **5,017** |
| Sin ninguna diferencia sin documento | **4,907 (97.8%)** |
| Con movimientos | 4,284; de ellos, sin diferencia: **4,174 (97.4%)** |
| Con "vendido sin existencia" explicado (el sistema dejó en 0) | 135 (3.2% de los que tienen movimientos) |
| Muestra anterior (1,500 productos con actividad, 19-dic) | 95.7% sin diferencia; 98.8% exactos contra la existencia sin la línea final |
| Consistencia entre períodos (300 productos × 4 períodos) | 100%: saldo y valor inicial del mes = final del mes anterior; inicial + entradas − salidas = final |
| Valuación (400 productos, transacción revertida) | 100% exacto fila por fila al centavo; el costo promedio queda a ±2% del costo del sistema en el 84% |
| Lotes (400 productos con lotes, 428 lotes) | 94% de los productos: la suma de sus lotes = existencia. 58 lotes con salidas por vencimiento sin documento por lote (el sistema no anota de qué lote sale) y 3 con ajuste a favor; todo se muestra |

## De dónde vienen las diferencias que quedan
1. **Compras de agosto a octubre de 2026**: guardaban la existencia "antes" tomada de la pantalla, que podía estar desactualizada. Desde noviembre casi no fallan.
2. **Ediciones de producto antiguas** con el mismo problema.
3. **Depuraciones manuales del 16 y 17 de octubre**: anulaciones y reactivaciones de ventas hechas directo en la base.
4. **Lotes**: el sistema los descuenta por vencimiento sin dejar registro por lote; por eso la línea de "salidas por vencimiento".
5. **Un caso de valor**: un producto con compras registradas en dos unidades distintas (C$730 y C$60.50 por unidad). Es la mayor parte de la brecha del 8.6% en el valor de la cuenta más grande. El Kardex refleja los documentos tal cual.

Nada de esto se esconde: cada caso aparece en el Kardex con su explicación.

## Rendimiento
- Tarjeta de un producto: 16 ms en promedio. El más vendido del sistema (1,220 filas de historial) tarda 0.2–0.7 s; un mes, ~0.13 s.
- Kardex general: páginas de 50 productos, ≤ 1.4 s cada una (965 productos en ~13 s, con barra de avance).
- Buscador: 13 ms en la cuenta con más productos.

## Recomendación (opcional, no aplicada)
Si cada venta y compra dejara también su movimiento en `movimientos_inventario`, el Kardex tendría puntos de control exactos en todo momento. Eso exige cambiar flujos existentes de Ventas y Compras y ajustar la deduplicación (`kardex_fuentes` ya excluye `razon='venta'`). Por la regla de "no dañar nada", **no se hizo**: queda documentado para decidirlo con pruebas aparte.
