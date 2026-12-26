# Respaldos operativos por negocio

El formato `mattsystem-business-operational`, versión 2, respalda los datos operativos de **un negocio**. No es una copia integral de la plataforma ni sustituye el respaldo externo de la base de datos.

## Alcance

| Área | Tablas incluidas |
| --- | --- |
| Sucursales | `app_branches` |
| Catálogos | `app_customers`, `app_suppliers`, `app_products` |
| Recetas y producción | `app_recipes`, `app_recipe_ingredients`, `app_production_batches` |
| Inventario | `app_branch_inventory`, `app_inventory_movements` |
| Ventas | `app_sales`, `app_sale_items` |
| Compras | `app_purchases`, `app_purchase_items` |
| Caja | `app_cash_sessions`, `app_cash_movements` |
| Pedidos y entregas | `app_delivery_orders`, `app_delivery_order_items`, `app_delivery_events` |
| Cuentas por cobrar | `app_receivable_debts`, `app_receivable_payments`, `app_receivable_audit` |
| Finanzas | `app_financial_entries` |
| Estado sincronizado de la aplicación | `app_state` |

Son 23 tablas. Se incluyen todas sus filas pertenecientes al negocio, sin aplicar los límites de paginación de la interfaz. Se excluye la propiedad obsoleta `app_state.data.users`.

La restauración conserva las cuentas y credenciales vigentes, sus permisos y asignaciones de sucursal, licencias, planes, complementos y configuración comercial, perfil del negocio y auditoría global de la plataforma. Tampoco retrocede notificaciones, sesiones, dispositivos, solicitudes comerciales, soporte ni configuración global. El historial contable específico de cuentas por cobrar sí pertenece al respaldo operativo.

## Captura y formato

`app_create_operational_backup` exige un contexto firmado válido: administrador activo del negocio, administrador activo de plataforma o el contexto interno firmado del cron. La captura de las 23 tablas ocurre en una sola sentencia SQL y comparte una instantánea MVCC, incluso con aislamiento `READ COMMITTED`.

El sobre contiene formato, versión, negocio, fecha, alcance, huella de esquema y tablas. La huella considera columnas, tipos, restricciones e índices únicos de las tablas incluidas. El checksum SHA-256 se calcula sobre `payload::text` de PostgreSQL; los datos no atraviesan JSON de JavaScript al capturarse ni restaurarse. Así se conservan IDs `bigint` y microsegundos de fechas.

El límite de cada respaldo almacenado es **25 MiB**. Al crear una copia se conservan las 14 más recientes del negocio; el cron también aplica su política existente de antigüedad. La copia previa creada por una restauración no se depura dentro de esa misma operación.

El proceso se revisa diariamente y crea una copia semanal por negocio (en horario de Paraguay). Una copia reciente solo evita otra captura si tiene checksum válido, formato operativo v2, mismo negocio y huella de esquema vigente. Si no, el negocio vuelve a estar pendiente aunque exista una copia antigua. El proceso trata cada negocio por separado: si una captura falla, registra un código de error y continúa con los demás negocios. Solo depura por antigüedad las copias de los negocios que recibieron un respaldo nuevo en esa ejecución; conserva las copias anteriores de los negocios que fallaron. El resumen y el diagnóstico diario indican el número de capturas correctas y fallidas. Si hubo algún fallo, la respuesta del cron es HTTP 500 con los recuentos; no declara una ejecución completa como exitosa.

## Restauración

`app_restore_operational_backup` realiza lo siguiente dentro de una única llamada SQL y transacción:

1. Autoriza al administrador activo y selecciona una copia del mismo negocio.
2. Verifica checksum, formato, versión, huella del esquema, lista exacta de tablas, columnas y pertenencia de cada fila al negocio.
3. Bloquea temporalmente escrituras en las tablas operativas y las asignaciones de sucursales. Las lecturas siguen disponibles. El bloqueo de tablas afecta brevemente a todos los negocios; si no puede obtenerse en 5 segundos, la operación falla sin restaurar datos.
4. Conserva las asignaciones de acceso. Si una sucursal con usuarios asignados no aparece en la copia, rechaza toda la restauración. No traslada permisos ni elimina usuarios para permitirla.
5. Valida saldos de cuentas por cobrar y guarda una copia operativa del estado inmediatamente anterior.
6. Elimina dependientes antes que sus padres y repone las tablas en orden de dependencias. Las sucursales que conservan asignaciones se actualizan sin cambiar su ID. Todas las claves foráneas, índices únicos y restricciones `CHECK` permanecen activas.
7. Restablece `app_state.data`, conserva su identificador actual y genera una nueva versión `updated_at`. El token se devuelve como texto con su precisión completa para invalidar guardados de pantallas antiguas.
8. Registra el resultado, los recuentos y la copia previa en la auditoría global, sin borrar su historia.

Un error en cualquier paso revierte las sustituciones, la copia previa y los metadatos de restauración. Las secuencias de PostgreSQL pueden dejar huecos después de una transacción fallida; no se reinician ni se reducen.

Los cuatro triggers de cuentas por cobrar que validan nuevas operaciones o generan asientos se omiten exclusivamente dentro de la restauración autorizada. El guard es `SECURITY INVOKER`: comprueba el negocio y que `current_user` sea el propietario de la función de restauración. El rol normal no puede habilitarlo falsificando una variable de sesión. El trigger de numeración diaria de pedidos respeta el mismo guard en su condición WHEN: al recuperar una fila conserva su número original, sin incrementar ni retroceder el contador; un pedido nuevo sigue recibiendo un número asignado por el servidor. No se deshabilitan triggers de FK, controles de sucursal ni restricciones.

Si un usuario histórico fue eliminado después de la captura, sus referencias anulables se restauran como `NULL`, siguiendo el comportamiento de `ON DELETE SET NULL`; se devuelve el recuento `missingHistoricalAuthors`. No se recrean cuentas. Si la referencia corresponde actualmente a otro negocio y no a un administrador de plataforma, la copia se rechaza.

## Compatibilidad antigua

Las copias antiguas son un objeto `app_state.data` sin sobre versionado. Se siguen verificando y pueden restaurarse, pero solo recuperan ese estado sincronizado. No contienen ni reemplazan las tablas relacionales de ventas, compras, caja, inventario, entregas o cuentas por cobrar. Su alcance se expone como `legacy` y el mensaje de restauración lo indica.

El panel de salud distingue checksums válidos de copias compatibles con el esquema actual; la cobertura semanal requiere una copia válida y compatible por negocio activo. Una revisión diaria ausente o con más de 36 horas también genera una advertencia. Compatibilidad de esquema no equivale a restauración comprobada. No se ofrece importación arbitraria de archivos ni restauración entre negocios. Una copia operativa con huella de esquema diferente requiere una conversión revisada; no se intenta adivinar cómo adaptar sus datos.

## API

- `GET /api/business/backups`: lista metadatos y `scope` (`operational`, `legacy` o `unsupported`).
- `POST /api/business/backups` con `{}` o `{action: "create"}`: crea y devuelve metadatos. No devuelve el archivo entero.
- `GET /api/business/backups?download=<id>&offset=0`: devuelve un fragmento del texto canónico. Se concatena `chunk` y se continúa con `nextOffset` hasta `complete`. Nunca se calcula la siguiente posición con `chunk.length`: PostgreSQL cuenta caracteres y JavaScript unidades UTF-16. No se debe parsear y volver a serializar el archivo, porque puede contener enteros mayores que el límite exacto de JavaScript. El checksum permite verificar el texto completo antes de descargarlo.
- `POST /api/business/backups` con `{action: "restore", backupId: "..."}`: restaura y devuelve alcance, copia previa, filas por tabla, referencias históricas sin usuario y token nuevo de estado.

Todas las operaciones conservan la autorización de administrador y el aislamiento del negocio. Las descargas se fraccionan para no exceder el límite de respuesta de una función; el fragmento máximo es 524.288 caracteres.

## Verificación

`node --test scripts/test-business-backup.js` comprueba el contrato del helper, límites de entrada, alcance, errores, descarga Unicode y preservación de números/fechas sin conversión.

`scripts/test-business-backup.sql` es una prueba de integración para una base **aislada**, ejecutada con su propietario después de las migraciones. Crea negocios y cuentas sintéticos dentro de `BEGIN`, prueba las funciones usando el rol de aplicación y termina con `ROLLBACK`. Cubre las 23 tablas, permisos y licencias vigentes, sucursales, pagos activos y anulados, controles de integridad y tenant, fallo de FK después de empezar las sustituciones, legacy, autores eliminados, precisión y límite de tamaño. No debe ejecutarse en producción.
