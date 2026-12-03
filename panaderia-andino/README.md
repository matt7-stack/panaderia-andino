# Mattsystem

Sistema web de gestión para múltiples negocios, con operaciones por sucursal, cuentas de acceso y licencias administradas desde la plataforma.

## Estado técnico actual

- Interfaz: HTML, CSS y JavaScript.
- Backend: Vercel Functions (`api/[...path].js`).
- Base de datos: Neon PostgreSQL mediante `@neondatabase/serverless`.
- Despliegue: Vercel, con Node.js 22.
- Persistencia: tablas relacionales para las operaciones ERP y `app_state` para el estado sincronizado compatible con la interfaz anterior.
- Autorización: permisos de usuario, licencias y sucursales comprobados en la API y políticas RLS con contexto firmado en PostgreSQL.

## Módulos existentes

- Negocios, planes, licencias, pruebas gratuitas y complementos.
- Usuarios de plataforma, Dueños, Supervisores y Empleados, con permisos y asignaciones de sucursal.
- Productos, clientes, proveedores, compras, ventas e inventario por sucursal.
- Apertura y cierre de caja, movimientos, gastos e informes financieros.
- Recetas, producción, cuentas por cobrar y pedidos con entregas, según los módulos contratados.
- Facturas y documentos de control interno, configuración del negocio y preferencias.
- Herramientas del negocio, soporte, notificaciones y diagnóstico de salud.
- Respaldos operativos y restauración por negocio, con alcance y límites documentados en [operational-backups.md](docs/operational-backups.md).

## Variables de entorno

Configurar en Vercel (Development, Preview y Production según corresponda):

- `DATABASE_URL_RUNTIME`: conexión utilizada por la aplicación. Es obligatoria en Preview.
- `DATABASE_URL_RUNTIME_SET_ROLE`: usar `true` cuando la conexión de runtime necesita asumir explícitamente `mattsystem_app`.
- `DATABASE_URL`: conexión alternativa en los entornos que la admiten; la aplicación conserva la selección del rol de aplicación.
- `TENANT_CONTEXT_SECRET`: secreto de 32 bytes codificado como 64 caracteres hexadecimales, concordante con el verificador de contexto de la base seleccionada.
- `SESSION_SECRET`: secreto aleatorio de al menos 32 caracteres.
- `CRON_SECRET`: credencial del proceso programado de respaldos.
- `ADMIN_EMAIL` y `ADMIN_BOOTSTRAP_TOKEN`: parámetros del alta inicial de plataforma cuando corresponda.

Preview debe apuntar a una base aislada. Las pruebas HTTP con escrituras utilizan únicamente cuentas y negocios sintéticos identificados por un archivo privado de fixtures. No deben ejecutarse contra producción.

Copiar `.env.example` como referencia para el entorno local. **Nunca subir `.env` ni credenciales reales a GitHub.**

## Estructura relevante

- `index.html`: entrada a la interfaz.
- `app.bundle.html`: interfaz ensamblada.
- `employee-access.js`, `erp-modules.js`, `business-expenses.js`, `business-improvements.js` y `operations-tools.js`: flujos de usuario y módulos de operación.
- `api/[...path].js`: API de autenticación, administración y operaciones.
- `api/business/receivables.js` y `api/admin/business-addons.js`: rutas específicas.
- `lib/`: lógica compartida del servidor.
- `migrations/`: cambios versionados de PostgreSQL.
- `scripts/`: validación local, regresiones y pruebas de integración aisladas.
- `sw.js`: caché de recursos de la aplicación; no convierte las operaciones ERP en operaciones sin conexión.

## Seguridad y datos

- El repositorio no debe contener secretos reales.
- La cuenta administradora se activa una sola vez mediante el flujo de bootstrap.
- La aplicación inicia con colecciones vacías cuando Neon no tiene datos; no importa datos ficticios ni sincroniza muestras al servidor.
- El acceso a `/api/data` está limitado en el servidor al administrador.
- El endpoint público de estado no revela el correo configurado del administrador.
- Las facturas actuales son registros de control interno; no son comprobantes fiscales ni están integradas con DNIT/e-Kuatia.
- Antes de cambiar el esquema de Neon, realizar una copia de seguridad y validar el entorno de destino.

## Validación y publicación

Con Node.js 22, desde este directorio:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
```

`npm test` valida los archivos de aplicación y ejecuta las regresiones locales sin conectarse a servicios externos. `npm run build` ejecuta esa misma puerta de validación; un fallo hace fallar la construcción. El flujo `MATTSYSTEM QA source validation` de GitHub Actions comprueba todas las ramas y solicitudes de cambio, usando las dependencias fijadas en el lockfile.

Las pruebas `test-live-*.js` y las pruebas SQL se ejecutan por separado en un entorno aislado. No forman parte del build ni reciben credenciales de producción. Antes de publicar un cambio de esquema, se comprueba la migración exacta en ese entorno y se verifica la compatibilidad de los respaldos operativos.

Después del despliegue, `/api/health/ready` debe devolver HTTP 200, las comprobaciones de base, contexto, rol y migraciones correctas, y el commit esperado. Esto complementa las pruebas funcionales de los flujos modificados; no las sustituye.
