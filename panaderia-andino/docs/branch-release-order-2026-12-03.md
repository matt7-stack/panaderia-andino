# Orden de actualización de sucursales y cuentas por cobrar

## Estado comprobado

La revisión de catálogo del 3 de diciembre de 2026 encontró las migraciones 026–033 en Preview y dev, pero no en producción/main. Las migraciones 060 y 061 ya estaban en los tres entornos. La comparación no encontró otras diferencias de tablas, columnas, funciones, políticas, índices o triggers. No se deben repetir 060/061 ni reconstruir tablas existentes.

En producción había tres asientos financieros que deben conservarse y asignarse a su sucursal principal. Todas las empresas tenían sucursal principal; no había dos cajas abiertas de un mismo negocio. Las tablas de ventas, productos, compras, caja, inventario y producción estaban vacías en ese momento. Repetir el preflight al hacer el cambio porque esos conteos pueden cambiar.

## Secuencia mínima

1. Verificar el destino exacto y conservar un respaldo recuperable. Ejecutar primero en dev y probar con datos sintéticos. El archivo `scripts/test-branch-compatibility.sql` ejecuta 29 comprobaciones de integridad dentro de una transacción que termina con `ROLLBACK`; las pruebas HTTP de roles comprueban la RLS y los permisos.
2. En producción, evitar escrituras del código anterior durante la actualización de inventario y el cambio de despliegue. Aplicar solamente las migraciones pendientes, en este orden: **026 → 027 → 028 → 029 → 030 → 031 → 034_branch_compatibility_and_receivable_finance → 032 → 033**. La migración `034_signed_tenant_context` es otra migración distinta y ya aplicada.
3. Confirmar que las siete tablas operativas tienen `branch_id` no nulo; que deudas y pagos tienen su sucursal y sus claves foráneas; que los triggers originales de validación/anulación siguen habilitados; y que existen los nuevos triggers de compatibilidad y políticas restrictivas.
4. Desplegar el código con el API de cuentas por cobrar que envía y filtra `branchId`, y con el frontend que conserva la selección de sucursal. Verificar login, lectura y escritura con dueño, supervisor y empleado, así como pago y anulación, en datos sintéticos.
5. Habilitar el uso normal una vez comprobados el despliegue y los flujos. Mantener el respaldo y el código anterior disponibles para una reversión de aplicación; no eliminar las columnas ni datos añadidos para revertir el despliegue.

Si 026–033 ya están aplicadas (dev/Preview), ejecutar solamente la nueva 034. No repetir a ciegas 026, 027, 031 o 032: contienen restricciones/políticas cuya creación original no es idempotente. La nueva 034 admite repetición, aunque el registro de migraciones sigue siendo la fuente para decidir si está pendiente.

## Por qué es necesario el puente

032 verifica la sucursal al escribir y 033 la hace obligatoria. El código anterior omitía `branch_id` en siete tablas operativas; sin el puente esas inserciones fallan. 034 agrega triggers `BEFORE INSERT` que resuelven la sucursal principal del negocio. Los movimientos de caja heredan la sucursal de la caja, y rechazan una sucursal explícita diferente. Las sucursales explícitas del código nuevo se conservan.

El trigger de cuentas por cobrar de 016 también omitía la sucursal en libro y caja, y elegía la última caja abierta de todo el negocio. 034 asigna la sucursal a deudas y pagos, exige que el pago coincida con la deuda, mantiene inmutable la sucursal original y filtra la caja por negocio y sucursal. El reverso conserva esa sucursal y utiliza su caja abierta actual. Si no existe una caja abierta en esa sucursal, se conserva el comportamiento anterior de registrar el asiento financiero sin movimiento de caja; nunca se utiliza una caja de otra sucursal.

El backfill de deudas/pagos suspende únicamente sus tres triggers de validación y sincronización, dentro de la misma transacción que bloquea esas tablas, y los restaura antes del final. Esto evita que una asignación histórica de `branch_id` se interprete como una anulación o genere asientos adicionales. Cualquier error revierte el cambio completo. `lock_timeout=5s` impide esperar indefinidamente por bloqueos; un error de bloqueo exige revisar/reintentar la migración completa, no continuar por fragmentos.

Las políticas nuevas son **restrictivas**, se combinan con las políticas de tenant existentes y no crean permisos globales. 034 usa expresiones de acceso independientes de los helpers de 032, por lo que puede instalarse antes de ella. 028 asigna automáticamente la sucursal principal a usuarios nuevos; 031 conserva la escritura de membresías para el dueño del negocio, compatible con el alta de empleados ya limitada al dueño por 060.

## Límite real de compatibilidad

El puente permite que las inserciones antiguas sigan siendo válidas, pero el frontend anterior no conoce el inventario por sucursal. Entre la copia inicial de inventario (026/029/030) y el despliegue nuevo, una venta antigua modificaría `app_products.stock` y podría dejar desactualizado `app_branch_inventory`. Por eso debe evitarse ese intervalo con escrituras; no basta con añadir columnas. Si se detectó actividad durante el intervalo, reconciliar el inventario principal con el legado **antes de habilitar operaciones nuevas**, con conteos y revisión previa. No copiar de nuevo el stock global una vez que existan movimientos reales en sucursales secundarias.

Un cliente viejo que no envíe sucursal opera en la principal por diseño; los empleados necesitan su membresía en ella. Los usuarios que únicamente accedan a una secundaria deben recargar al cliente nuevo. No ampliar sus permisos para ocultar esa incompatibilidad.

## Secuencia de estado: 064

`064_app_state_bigint.sql` es independiente de las migraciones de sucursales y puede aplicarse en la misma ventana antes del despliegue. `app_state.id` y su secuencia eran `SMALLINT`, con máximo 32.767. Un `INSERT ... ON CONFLICT` consume el valor por defecto incluso cuando actualiza la fila existente, por lo que el límite depende de intentos de guardado, no solo de cantidad de negocios.

La consulta de catálogo, sin consumir valores de secuencia, encontró `last_value=3` en producción y `last_value=7` en dev. No había agotamiento actual ni claves foráneas entrantes o vistas dependientes del id. 064 amplía tanto la columna como su secuencia a `BIGINT`, conserva los valores existentes, la clave primaria, la unicidad por negocio y el siguiente valor. No ejecuta `setval`, `RESTART`, borrados ni recreación de la tabla. `scripts/test-app-state-bigint.sql` verifica esos elementos con una transacción de solo lectura después de aplicar la migración.

## Ensayo completo ejecutado

El 3 de diciembre de 2026 se ensayó la actualización desde una restauración **solo de estructura** de producción en una base de QA independiente. Se verificó que sus 73 tablas de datos comenzaban con cero filas. Las tablas, columnas, funciones, políticas, índices y triggers coincidían con producción; seis CHECK presentaban únicamente una representación equivalente del cast de arrays. Se completaron los grants ya existentes para `mattsystem_app` que faltaban al restaurar, sin cambiar roles ni permisos de extensiones.

Se crearon datos sintéticos con la forma antigua, incluyendo una deuda, tres pagos, sus tres asientos, cuatro eventos de auditoría, operaciones sin sucursal, stock y estado. Después se suspendió el complemento de esa empresa sintética para comprobar que el backfill no intentara revalidar pagos históricos. El orden completo **026 → 027 → 028 → 029 → 030 → 031 → 034 puente → 032 → 033 → 064 → 063** terminó correctamente.

Los conteos y hashes de las filas de doce tablas coincidieron antes y después al excluir la columna nueva `branch_id`. No apareció ningún asiento de reversión ni evento adicional; el stock principal, el mínimo y el costo promedio se conservaron. Las nueve tablas comprobadas quedaron sin sucursales nulas; pagos/deudas y movimientos/cajas coincidieron en sucursal, y todos los triggers de cuentas por cobrar quedaron habilitados.

Las 29 pruebas SQL de compatibilidad y las cuatro comprobaciones de BIGINT pasaron también sobre esa actualización completa. Ambas transacciones de prueba finalizaron con `ROLLBACK`. Este ensayo comprueba la migración con datos sintéticos y complementa las pruebas HTTP por roles; no equivale a haber ejecutado operaciones sobre datos reales de producción.
