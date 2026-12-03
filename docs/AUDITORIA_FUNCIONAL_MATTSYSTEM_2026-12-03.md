# MATTSYSTEM — Auditoría funcional de Preview

Fecha: 3 de diciembre de 2026.

## Alcance y base de trabajo

Se recuperó el Preview de auditoría `9faf01acc58d0b5136a488f792a04dfc62dd5ede` y se contrastó con el avance de sucursales `580dffd48768ba09b8c9ff0da1726468ef31f675`. Las correcciones de esta revisión parten del segundo, para conservar el trabajo de sucursales, inventario y caja. Se destinan a la rama `feat/branch-data-isolation-audit-2026-12-03`, exclusivamente en Preview.

No se ejecutaron ventas, altas, restauraciones ni eliminaciones sobre datos reales. Las consultas a Neon fueron de diagnóstico, catálogo y preparación de SQL. Las pruebas de rutas usaron datos sintéticos y una base simulada en memoria.

## Problemas confirmados y correcciones

| Área | Fallo | Corrección |
| --- | --- | --- |
| Acceso con licencia limitada | El registro de dispositivos intentaba bloquear la licencia con `FOR UPDATE`. Las políticas de esa tabla permiten actualizarla solo al administrador de plataforma. | Lock transaccional por negocio y lectura de licencia sin permiso de escritura; las altas concurrentes siguen serializadas. |
| Dispositivos revocados | La consulta de sesión no proyectaba `device_limit`, por lo que se omitía la revalidación posterior al login. | Se devuelve el límite y se comprueba el dispositivo en la sesión existente. |
| Cierre de sesión | El limitador de solicitudes consultaba la base antes de borrar la cookie. Una caída de Neon impedía salir. | Logout anterior al acceso a la base, con la misma verificación de origen. |
| Usuarios ilimitados | Un límite `NULL` se sustituía por el límite predeterminado del plan. | Se respeta el valor explícito ilimitado al listar, crear y reactivar empleados. |
| Catálogo comercial | El formulario omitía `deviceLimit` al guardar y podía borrar los límites de dispositivos de los planes. | Campo editable, carga y envío del valor, conservación entre planes y validación de 1 a 100 o ilimitado. |
| Auditoría SQL | Catorce parámetros de `jsonb_build_object` carecían de tipos explícitos. Afectaba empleados, sucursales, asignaciones, pedidos y restauraciones. | Casts `text`, `boolean` o `uuid` según cada valor. |
| Venta gratuita | Una venta en efectivo de importe cero intentaba insertar un movimiento de caja, contrario a `CHECK(amount > 0)`. | La venta conserva su registro e inventario; solo genera movimiento de caja con importe positivo. |
| Guardado de empleados | El servidor ignoraba `expectedUpdatedAt` y podía sobrescribir el guardado simultáneo de otra sesión. | Control de versión, respuesta 428 si falta y 409 ante conflicto, sin auditoría falsa de éxito. |
| Precisión de versiones | El driver convertía `timestamptz` a `Date`, perdiendo microsegundos y provocando conflictos falsos al guardar. | Las versiones viajan como texto exacto y se comparan mediante `::timestamptz`, sin truncamiento ni tolerancias. Incluye datos generales, empleados, tareas e importaciones. |
| Conflictos en la interfaz | El wrapper publicado perdía el código de error y no activaba la protección de cambios locales. | Conserva los metadatos, emite el evento de conflicto, guarda copia local y pausa la sincronización. |
| Navegación comercial | El agrupador del menú eliminaba el enlace a Pipeline comercial. | Se incluye el enlace y se preservan enlaces todavía no agrupados. |
| Actualización del navegador | La caché PWA seguía usando el mismo nombre. | Caché `mattsystem-pwa-v47` para cargar las correcciones. |

Se configuraron claves VAPID propias de la rama Preview. La recepción de una notificación en un dispositivo real requiere una prueba posterior con permiso del navegador; la configuración no equivale a una entrega comprobada.

## Evidencia y validación

- `npm test`: validación estática y **32 pruebas de regresión correctas**: 13 de autenticación/licencias, 16 de operaciones y 3 de interfaz.
- Las pruebas cargan el código real de rutas, wrappers y formularios. El acceso a la base se simula; no representan una prueba completa con sesiones reales.
- PostgreSQL reprodujo `42P18` con parámetros sin tipo en `jsonb_build_object`. La versión tipada se preparó y ejecutó correctamente usando valores sintéticos.
- El driver `@neondatabase/serverless` 1.2.0 convierte `2026-12-03 18:01:02.123456+00` en una fecha con milisegundos. PostgreSQL confirmó que esa versión truncada no coincide y que el texto exacto sí coincide.
- Se confirmó el aislamiento `read committed`, requerido para obtener una lectura actualizada después del lock de dispositivos.
- En la rama Neon Preview consultada no se encontraron bloqueos ni consultas activas de más de cinco minutos durante el diagnóstico.
- Se confirmó un índice único de caja abierta por negocio y sucursal.
- El Preview original renderizó el acceso sin errores de JavaScript atribuibles a la aplicación. Se reprodujo en su DOM la ausencia del enlace a Pipeline comercial.
- `git diff --check`: correcto.

Referencia técnica de políticas de PostgreSQL: https://www.postgresql.org/docs/current/sql-createpolicy.html

## Límites que siguen abiertos

1. **Respaldos parciales.** Las copias internas incluyen `app_state.data`, no todas las tablas ERP. Se corrigieron los textos para explicar su alcance. No se implementó ni se certificó una restauración integral de ventas, compras, inventario, caja, producción, pedidos o cuentas por cobrar.
2. **Sesiones reales.** Falta completar el recorrido autenticado de administrador, dueño, supervisor y empleado en dos sucursales, con comprobación de accesos cruzados y totales.
3. **Notificaciones reales.** Falta probar suscripción, permiso del navegador y recepción en un dispositivo.
4. **Preview antiguo.** El código anterior a sucursales omite `branch_id` en operaciones. La base de Preview consultada ya exige ese dato. No se certificó el mapeo histórico exacto entre cada despliegue antiguo y su endpoint Neon; los enlaces antiguos no deben tomarse como prueba del estado corregido.

Esta revisión no autoriza por sí sola una publicación en producción. La evidencia de despliegue debe contrastarse con el commit y el entorno que atienden el enlace de Preview entregado.
