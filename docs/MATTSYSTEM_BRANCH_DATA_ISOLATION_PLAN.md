# MATTSYSTEM — Plan de aislamiento operativo por sucursal

Fecha: 2026-12-03  
Base de código: Preview auditado, commit `9faf01acc58d0b5136a488f792a04dfc62dd5ede`  
Rama de trabajo: `feat/branch-data-isolation-audit-2026-12-03`

## Estado confirmado

- `app_branches` y `app_delivery_orders` ya existen.
- `app_delivery_orders` ya guarda `branch_id`, pero sus lecturas se filtran solamente por `business_id`.
- Las tablas operativas principales no tienen `branch_id`: productos, ventas, caja, movimientos de caja, compras, inventario, movimientos financieros y producción.
- La API ERP resuelve los módulos por negocio y todavía no valida una sucursal activa ni asignaciones de usuario a sucursales.
- `app_products.stock` es una única cantidad por negocio; no representa inventario por sede.
- No existe una tabla de asignación usuario-sucursal en el esquema inspeccionado.

## Decisión de arquitectura

No se debe convertir cada sucursal en otro negocio ni exigir otra licencia. Las sucursales pertenecen al mismo negocio y comparten una sola licencia, con permisos y datos operativos separados por sede.

### Modelo objetivo

1. Mantener `business_id` como frontera de tenant.
2. Añadir `branch_id` a cada operación transaccional: ventas, compras, movimientos de inventario, sesiones/movimientos de caja, ingresos/gastos, producción y pedidos.
3. Crear inventario por sucursal en una tabla `app_branch_inventory` con clave única `(business_id, branch_id, product_id)`, cantidad no negativa y FK compuesta que impida cruzar negocios.
4. Mantener el catálogo de productos compartido por el negocio; el stock pasa a ser la suma de existencias por sucursal. El campo legado `app_products.stock` se conserva temporalmente para compatibilidad y solo se actualiza mediante una política de sincronización explícita.
5. Crear `app_user_branch_access` para asignar sucursales a supervisores y empleados. El dueño (rol `admin`) puede consultar todas las sucursales del negocio; el supervisor/empleado solo las asignadas.
6. Resolver la sucursal activa en el backend, nunca confiar en un `branch_id` enviado por el navegador sin comprobar negocio, estado y autorización.
7. Añadir permisos diferenciados de consulta consolidada para el dueño. El consolidado es de solo lectura y suma las sucursales autorizadas; no debe mezclar registros en escrituras.
8. Conservar todos los registros históricos: la migración inicial asignará las operaciones antiguas a la sucursal principal de cada negocio. No se borran ni se recalculan importes históricos.

## Reglas transaccionales

- Venta: validar y descontar existencias de la sucursal activa dentro de la misma transacción que registra la venta y sus artículos.
- Compra/recepción: sumar existencias a la sucursal seleccionada.
- Ajuste/merma: registrar movimiento con sucursal y actualizar únicamente su inventario.
- Caja: permitir una caja abierta por sucursal, no una por negocio.
- Ingresos/gastos: registrar sucursal obligatoria y reflejarla en reportes.
- Producción: consumir insumos y acreditar producto terminado en la misma sucursal.
- Pedido/entrega: filtrar por sucursal autorizada; la conversión a venta y descuento de stock debe ser una acción transaccional explícita e idempotente.
- Clientes y proveedores: mantener catálogo compartido al inicio; las operaciones que los usan sí quedan asociadas a una sucursal.
- Reportes: filtrar por sucursal o presentar consolidado al dueño, con subtotales y totales verificables.

## RLS y autorización

- Mantener RLS por negocio.
- Añadir validación de sucursal al contexto firmado de tenant, comprobando que la sucursal pertenece al negocio.
- No depender solamente de filtros UI/API: las políticas RLS deben impedir leer/escribir operaciones de otra sucursal cuando el rol no tenga acceso.
- Dueño: todas las sucursales del negocio.
- Supervisor/empleado: solo sucursales asignadas, además de sus permisos actuales de módulo.
- Administrador de plataforma: acceso administrativo existente, sin convertirlo en un usuario operativo de sucursal.

## Migración aditiva propuesta

La migración se dividirá en etapas pequeñas y reversibles:

- A. Crear asignaciones de usuario-sucursal e inventario por sucursal; índices y FKs compuestas.
- B. Añadir `branch_id` nullable a tablas transaccionales y backfill a sucursal principal sin modificar importes.
- C. Verificar que no queden registros sin sucursal; después aplicar NOT NULL y políticas RLS.
- D. Cambiar API y UI para requerir contexto de sucursal, aplicar filtros, validar acceso y actualizar existencias por sede.
- E. Cambiar reportes, caja y pedidos; habilitar conversión pedido→venta de forma idempotente.
- F. Activar la función mediante bandera por negocio, comparar totales históricos/consolidados y retirar compatibilidad solo después de aprobar QA.

No se debe desplegar la etapa D antes de que A–C estén aplicadas en la base de Preview.

## Pruebas de aceptación obligatorias

1. Dos sucursales, mismo negocio: una venta en A no cambia stock, caja ni reportes de B.
2. Compra en B aumenta solo el stock de B.
3. Dueño ve A, B y consolidado; total consolidado = suma de sedes.
4. Supervisor asignado a A recibe 403 al pedir B, incluso manipulando URL/body.
5. Empleado sin permiso de ventas recibe 403; con permiso en A no puede vender en B.
6. IDs de sucursal de otro negocio producen 404/403 y nunca filtran datos.
7. Caja: se puede abrir una caja por sucursal; dos cajas abiertas en sedes distintas son válidas.
8. Historial anterior queda asignado a la sede principal y los totales previos no cambian.
9. Pedidos repetidos no generan ventas ni descuentan stock dos veces.
10. Intentos de stock negativo fallan dentro de la transacción.

## Bloqueo de ejecución de QA

El proyecto Neon alcanzó su límite de ramas y rechazó la creación de una rama aislada nueva. No se aplicó ninguna migración ni se escribieron datos en la base de Preview o producción. Para continuar con las pruebas de migración se necesita liberar una rama QA antigua no protegida o que el propietario autorice el uso de una rama QA existente. La rama de producción y los datos reales no se deben usar para esta prueba.


## Implementation status — Preview (2026-12-03)

The first implementation is now deployed to the isolated Preview environment. Production was not modified.

### Implemented in Preview

- Added `app_user_branch_access` with per-user branch visibility and operation permissions.
- Added `app_branch_inventory`, keyed by business, branch, and product, with branch-specific stock, minimum stock, and average cost.
- Added `branch_id` to sales, purchases, inventory movements, cash sessions, cash movements, financial entries, and production batches. Existing transactions were backfilled to the main branch.
- Seeded legacy stock into the main branch only. Existing secondary branches start with zero stock; new branches receive zero stock for each catalog product.
- Added automatic main-branch assignment for newly created non-owner users.
- Added PostgreSQL RLS policies for branch membership and branch inventory. Inventory reads require branch visibility; inventory writes require branch operation access or owner/platform-admin authority.
- Added restrictive branch RLS policies to sales, purchases, inventory movements, cash sessions/movements, financial entries, production batches, delivery orders, and their child rows. Branch checks are enforced in PostgreSQL as well as in the API.
- Made branch ownership mandatory for all core operational rows after verifying historical backfills. The open-cash uniqueness rule now applies per branch, allowing separate tills to remain open at the same time in different branches while preventing two open tills in one branch.
- Configured Preview requests to enter the `mattsystem_app` transaction role, so the RLS policies are actually enforced even though the Preview connection uses a privileged Neon login. This setting is Preview-branch-only; Production environment variables were not changed.
- Updated the ERP API to resolve the active branch server-side, reject unauthorized branch IDs, scope operational reads and writes, and isolate cash sessions per branch.
- Updated sales, purchases, manual inventory movements, production completion, and cancellation flows to use branch inventory.
- Added a branch selector to Gestión Operativa. Owners can assign or revoke employee/supervisor access by email.
- Added an owner-only consolidated option in Informes; employees and supervisors remain restricted to assigned branches.

### Verification completed

- Applied migrations 026–033 to the isolated Preview Neon branch and the separate development branch.
- Confirmed branch inventory and access tables have RLS enabled and forced.
- Ran an isolated SQL test creating temporary QA branch/product records. Updating stock and average cost in the secondary branch left the main branch unchanged; the non-negative stock constraint rejected a negative balance. Temporary QA records were removed within the test block.
- Ran the consolidated monthly report query against the development database; it returned the expected 12 monthly rows.
- Vercel Preview build completed successfully. The app entry page returned HTTP 200. An unauthenticated ERP request returned the expected HTTP 401 login response, with no new runtime errors in the latest 10-minute window.

### Remaining before production promotion

- Complete authenticated end-to-end tests with a real owner, supervisor, and employee session: create two branches, assign users, perform sales/purchases/cash/inventory/production in both, and verify cross-branch denial.
- Review every legacy/API insert path before making all operational `branch_id` columns NOT NULL. They remain nullable for compatibility until that audit is complete.
- Confirm consolidated totals against real business records and verify that existing historical totals are unchanged.
- Promote only after these tests pass and the owner explicitly approves production rollout.

Latest Preview deployment is being rebuilt after the final branch-security and cash-session changes.
