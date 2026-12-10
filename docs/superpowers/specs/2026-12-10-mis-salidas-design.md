# Mis salidas (pagos) — diseño corto

Fecha: 2026-12-10 · Tamaño: cambio pequeño · Juegos/puntajes: fuera de alcance (siguiente paso)

## Intención

Al volver a abrir Divider, cada persona ve **sus salidas anteriores, en orden**, con **cuánto pagó** en cada una. Es para la demo: sin login, simple, y el monto de una salida cerrada no debe cambiar después.

## Metas / no-metas / anti-metas

- **Metas:** lista "Mis salidas" (más reciente arriba, la abierta fija como "En curso"); monto fijo por persona al cerrar la mesa; resumen de solo lectura al tocar una salida cerrada.
- **No-metas:** puntajes de juegos en la lista (vendrá después); recuperar la sesión en otro teléfono; editar una salida cerrada.
- **Anti-metas:** que la lista muestre un monto distinto al que se vio en "Tu parte"; que alguien vea salidas de otros.

## Enfoques considerados

- **A. Calcular en el cliente cada vez** (traer bills + items + claims de todas las salidas y pasar por `computeSplit`). Sin migración, pero la lista trae datos de más y el monto histórico se mueve si alguien edita un ítem.
- **B. Guardar el monto al cerrar (elegido).** Columna `amount_due` en `bill_members`; RPC `close_bill` que guarda los montos y pasa la cuenta a `closed`. Lista en una sola consulta; monto fijo como registro.
- **C. Vista SQL que calcula las partes** — descartada: duplica el mayor resto en SQL y puede no coincidir con TypeScript.

Elegido **B** por el usuario.

## Diseño

**Sesión.** Auth anónimo (`signInAnonymously` si no hay sesión al arrancar); supabase-js la persiste en el teléfono. Activar *Anonymous sign-ins* en el proyecto.

**Migración** `supabase/migrations/2026121023xxxx_close_bill.sql`:
- `alter table bill_members add column amount_due integer;` (null mientras la mesa está abierta)
- `alter table bills add column closed_at timestamptz;`
- `close_bill(b uuid, amounts jsonb)` — `security definer`, solo el anfitrión (`is_host`), solo si `status = 'open'`. `amounts` = `{ "<user_id>": monto, ... }`. Valida: cada miembro tiene monto ≥ 0 y la suma ≥ `bills.total`. Escribe `amount_due`, `status = 'closed'`, `closed_at = now()`. Grant solo a `authenticated`.

**Cerrar la mesa.** En "Tu parte"/revisión, el anfitrión ve "Cerrar mesa" cuando no falta nada por asignar (`missing === 0`). El cliente calcula el monto final de cada uno con la misma lógica que muestra en pantalla (`owed` + propina + recargo si hubo) y llama a `close_bill`. Realtime sobre `bills` lleva a todos al resumen.

**Mis salidas.** En `Home`, si el usuario tiene al menos una salida, aparece la lista arriba de la landing:

```
Mis salidas
● En curso   Bar La Tranca · hoy 21:40 · Tu parte $14.300   →
  Picada Don Lucho · 3 dic · Pagaste $9.800                →
  Café Brío · 28 nov · Pagaste $4.200                      →
```

Consulta: `bill_members` del usuario con `bills(id, merchant, total, status, created_at, closed_at)`, ordenado por `joined_at` desc. Abierta → monto en vivo desde la mesa (o "Tu parte" sin monto en la fila, ver decisiones). Cerrada → `amount_due`. Tocar: abierta → mesa en vivo; cerrada → resumen de solo lectura (boleta, lo que reclamaste, lo que pagaste).

Estados que no se cuentan: borradores (`draft`) sin ítems no aparecen en la lista.

## Decisiones mías (revisar)

1. El monto lo calcula el teléfono del anfitrión y el servidor solo valida (suma ≥ total, todos con monto). Validar la propina exacta en SQL repetiría el redondeo — mismo problema que el enfoque C.
2. `amount_due` incluye propina y recargo: es "lo que pagaste".
3. En la fila "En curso" se muestra "Tu parte" solo si ya está cargada la mesa; si no, "En curso · N en la mesa" sin monto, para no hacer una segunda consulta.
4. Las salidas en `draft` se ocultan.
5. La lista vive en `Home` (no una pantalla nueva) para no agregar rutas.

## Lo que queda al builder

Estilo de la lista con los tokens existentes; texto del botón "Cerrar mesa" y su confirmación; manejo de error si `close_bill` rechaza.
