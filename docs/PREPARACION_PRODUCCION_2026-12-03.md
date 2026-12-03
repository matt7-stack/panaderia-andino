# Preparación de producción — MATTSYSTEM — 3 de diciembre de 2026

Esta versión continúa la auditoría funcional publicada en `cb7c13e` y cierra los pendientes de cuentas por cobrar, respaldos operativos y compatibilidad de sucursales. La publicación en producción fue solicitada por el propietario del proyecto. Este documento registra la preparación; el estado del despliegue se verifica en Vercel y mediante la API.

## Correcciones

- Cuentas por cobrar: URL válida con `branchId`, importes en guaraníes sin interpretar `200.000` como `200`, lectura y mutaciones autorizadas por sucursal, y registro de cobros/anulaciones en la caja de su sucursal.
- Compras, ventas, entregas y deudas: el registro padre se inserta antes que sus detalles o auditoría, en sentencias separadas de la misma transacción. Esto permite que las políticas de seguridad vean el padre y evita errores 500 sin debilitar el aislamiento.
- Reinicio administrativo: se corrige el orden de dependencias para inventario, asignaciones y sucursales. Se mantienen la contraseña, la confirmación explícita y la transacción completa; no se ejecuta un reinicio sobre producción durante esta auditoría.
- Migración compatible de las operaciones anteriores: asigna la sucursal principal al historial y a inserciones antiguas que no enviaban sucursal. Los pagos heredan la sucursal de su deuda; los movimientos heredan la sucursal de su caja.
- Respaldos operativos versionados de 23 tablas, con captura consistente, checksum, descarga en fragmentos y restauración atómica. Antes de restaurar se guarda una copia del estado vigente.
- Usuarios, credenciales, permisos, asignaciones y licencias vigentes se conservan durante la restauración. Las copias antiguas siguen identificadas como parciales y solo restauran `app_state`.
- El identificador y la secuencia de `app_state` pasan a BIGINT sin reiniciar el contador. Esto evita el agotamiento futuro de SMALLINT causado por las actualizaciones mediante UPSERT.
- `GET /api/health/ready` comprueba conexión, contexto firmado, rol de aplicación y las migraciones requeridas. No devuelve credenciales ni datos del negocio.
- Caché de la aplicación actualizada a `mattsystem-pwa-v48`.

## Evidencia antes de publicar

- Regresiones automatizadas de autenticación, operaciones, helper de respaldos e interfaz: 62 pruebas.
- PostgreSQL real: 29 comprobaciones de compatibilidad y sucursales, cuatro de BIGINT y 81 de respaldo/restauración. Las pruebas SQL de escritura usan fixtures sintéticos y terminan con ROLLBACK.
- Ensayo de actualización partiendo de la estructura anterior de producción, sin copiar datos reales: se conservaron los conteos y huellas de 12 tablas con registros históricos sintéticos. No se generaron pagos, anulaciones ni asientos extra.
- Ensayo de restauración: datos en las 23 tablas, preservación de cuentas/licencias/permisos, rechazo de datos de otro negocio, fallos de checksum/esquema, reversión completa ante error de FK, compatibilidad legacy, límite de 25 MiB y preservación de BIGINT y microsegundos.
- Se generó y verificó un archivo externo completo de la base de producción antes de cambiar su estructura. El archivo y las credenciales están fuera del repositorio.

Las pruebas HTTP autenticadas de dueño, supervisor y empleado terminaron con **164 comprobaciones y 137 solicitudes aprobadas**, incluyendo ventas, compras, cajas, informes, entregas y cuentas por cobrar. El smoke HTTP de respaldos terminó con **33 comprobaciones aprobadas**, incluyendo descarga en dos fragmentos, restauración, preservación de autorizaciones y denegación del empleado.

Ambos recorridos usan negocios sintéticos en Neon dev. Para reducir la latencia del entorno de pruebas se utilizó un adaptador privado hacia el transporte WebSocket de Neon, previamente comparado con el transporte HTTP original para tipos, parámetros, transacciones y rollback. Las consultas y RLS se ejecutaron en PostgreSQL real; el adaptador no forma parte del código publicado. El estado y la conexión del despliegue de producción deben comprobarse después de construirlo.

## Orden de actualización

Usar los nombres completos porque hay migraciones históricas con prefijos numéricos repetidos:

1. `026_branch_scoped_operations.sql`
2. `027_branch_scoped_rls.sql`
3. `028_user_main_branch_access.sql`
4. `029_seed_branch_product_inventory.sql`
5. `030_branch_inventory_average_cost.sql`
6. `031_branch_membership_rls.sql`
7. `034_branch_compatibility_and_receivable_finance.sql`
8. `032_operational_branch_rls.sql`
9. `033_require_branch_and_cash_per_branch.sql`
10. `064_app_state_bigint.sql`
11. `063_operational_business_backups.sql`

El puente 034 debe estar instalado antes de exigir las sucursales mediante 032/033. Evitar escrituras del código anterior entre la copia del inventario y el cambio de despliegue. Construir el despliegue con las variables de producción y comprobar su readiness antes de asignar los dominios.

## Límites que siguen siendo explícitos

El respaldo operativo no sustituye una copia completa de la plataforma: no restaura autenticación, configuración comercial, licencias ni auditoría global. Su límite es 25 MiB por negocio. La restauración mantiene las restricciones y bloquea brevemente escrituras operativas; si no obtiene los bloqueos, falla sin reemplazar datos.

La configuración pública de push puede comprobarse automáticamente. La recepción efectiva en un dispositivo requiere una suscripción controlada y el permiso del usuario del navegador; no se acredita una entrega que no se haya observado.
