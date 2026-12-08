# Perfeccionamiento y recuperación de MATTSYSTEM — 2026-12-08

Base: producción 9ef58591e221d73eabdbe21532f8a89e9c1bee27. No usar main como base de esta entrega.

## Cambios de esta rama
- Lectura de estado de Vercel: solicitudes simultáneas comparten una llamada y solo un resultado operativo se conserva 15 segundos. No se almacenan sesiones, datos de negocios ni errores.
- Métricas de MATT AI: cuatro consultas de lectura viajan en una transacción con el mismo contexto firmado; no se cambia el control de consumo ni se habilita IA externa.
- MATT AI cliente: reintento visible de disponibilidad y limpieza al cambiar de sesión o salir; se conserva el texto si el envío todavía no está disponible.
- Administración: tareas sin cambio y cambios de alcance cancelados no informan éxito ficticio.

## Criterios de salida pendientes
- Rendimiento: medir p50/p95 y errores en Preview con 1, 5 y 10 sesiones sintéticas independientes; separar arranque frío/caliente, no someter producción a pruebas de carga.
- Diseño: ejecutar regresiones en 360, 390, 768, 1280 y 1440 px, verificar formularios y navegación sin desplazamiento horizontal, especialmente precios, equipo y MATT AI.
- Seguridad: probar matriz none/read/request/direct por módulo y dos negocios/sucursales aislados; revocación de sesiones y de solicitudes. Mantener seguridad, aprobación del propietario y controles de facturación reservados.
- Respaldos: ejecutar scripts/test-business-backup.sql en una base aislada, además de verificar el checksum de una copia real; ninguna de estas pruebas sustituye un respaldo externo integral.
- Equipo: comprobar invitación, permisos por módulo, autorización, tareas y revocación con integrantes sintéticos. No transformar acceso directo en privilegios de propietario.
- MATT AI: validar estados disponible/suspendido, permisos, confirmación, idempotencia, error de red, límites y uso de datos sin exponer credenciales.
- Cliente: completar pruebas de ingreso, egreso, empleados, inventario, onboarding y licencias con roles diferentes.
- Comercial: comprobar cotización, contrato, activación y renovación, importes mensuales/anuales y extras, sin cobros reales.

## Procedimiento de recuperación integral (ensayo, no ejecutado)
1. Confirmar proyecto y rama de producción de Neon y la identidad de la base; verificar ventana de recuperación, último respaldo externo, tamaño y acceso de mínimo privilegio.
2. Definir RPO y RTO acordados; conservar un respaldo integral cifrado en almacenamiento independiente de la base de datos, con acceso restringido y retención aprobada. No enviar datos a GitHub ni a logs.
3. Crear una rama de recuperación aislada desde el punto aprobado o restaurar el archivo a otra base. No reemplazar producción ni reutilizar sus credenciales en Preview.
4. Validar esquema/migraciones, conteos y relaciones, aislamiento, cuentas, licencias, estado de negocios, tareas, contratos, inventario, movimientos, respaldos y auditoría. Usar credenciales y datos de ensayo, sin correos, push, pagos ni proveedores externos.
5. Ejecutar las pruebas SQL y de navegador y registrar hora de inicio, fin, punto restaurado, RPO/RTO observado y resultado. Verificar que producción no cambió.
6. Solo con autorización de cambio, diseñar un corte reversible y probar su regreso; preservar la base previa y confirmar la conexión del runtime al destino previsto.

La rama no certifica una restauración ni una auditoría completa. No borrar registros históricos para mejorar artificialmente el indicador de salud.

## Segunda revisión
- El build del primer commit pasó; la suite de navegador falló por un test acoplado al nombre anterior de la función de Vercel. El test se adapta a la función real conservando las aserciones de producción/Preview y el helper de caché.
- El panel de salud agrupa 18 lecturas SQL en tres transacciones firmadas y la consulta externa independiente. Limita los eventos al período y distingue ejecuciones globales del cron de registros por negocio.
- Empleados: descarta respuestas de sesiones anteriores y retira enlaces de invitación y recuperación al salir o cambiar de sesión. Agrupa las revisiones del banner PWA por frame.
- Catálogo: no permite enviar una cotización durante una actualización de precios; rechaza valores monetarios que exceden la precisión entera segura.
- Ajustes de ancho en catálogo, equipo y MATT AI, conservando los controles existentes.
- Neon (proyecto gestion-panaderia-nueva, rama main): 2/2 copias operativas con checksum válido y cero fallos en app_backup_log durante las últimas 30 horas al consultar. Es una comprobación de esa rama; falta verificar su vínculo con producción y una restauración integral. No se modificaron los datos.

## Tercera revisión
- Se corrige el doble envío en el formulario de empleados y se muestra el enlace de invitación antes de actualizar la lista. Se bloquean acciones concurrentes sobre una misma ficha.
- La prueba de invitación incorpora el atributo de diálogo introducido en la segunda revisión. Se agregan regresiones para respuestas tardías de otra sesión, limpieza de datos y enlaces, y el orden exacto de los 18 resultados SQL agrupados del diagnóstico.
- El diseño de integrante de una columna en pantallas estrechas prevalece sobre la regla móvil general.
- Estado de recuperación: Neon conserva una ventana declarada de 6 horas y se observó un snapshot del 21 de noviembre, no una copia reciente de recuperación integral. No confundir ese snapshot con los respaldos operativos por negocio.
