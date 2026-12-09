# Optimización de rendimiento — 8 de diciembre de 2026

Base: producción d92c19f75f5c28488b2ec193da4e7823718ee835.

- Compilación: las URLs de los scripts locales incorporan SHA-256 de sus bytes; el service worker precarga exactamente esas URLs, incluido admin-nav. Los scripts de la compilación instalada se sirven desde Cache Storage sin una descarga repetida. La recuperación de respaldos conserva su URL original.
- Seguridad: se valida el hash de cada script durante la instalación; un HTML de otra compilación o un script con hash incorrecto impide instalar el nuevo worker. La navegación online sigue consultando el servidor. API, métodos de escritura y datos privados continúan fuera de Cache Storage. Los paquetes comerciales históricos siguen usando las rutas de origen existentes.
- API: la comprobación de negocio activo y módulos de licencia en /api/data comparte una transacción firmada para dueño/supervisor, reduciendo un viaje HTTP a Neon. Los permisos y la denegación por defecto permanecen; la cuenta de plataforma conserva su ruta existente.
- Sin migraciones, sin cambios de plan ni nuevas dependencias. Se agregan regresiones de caché, integridad, exclusión de API, y validación de acceso.
- Antes de publicar: ejecutar build y pruebas de navegador en la rama de optimización y medir carga inicial y repetida, latencia API en Preview y aislamiento de roles. No generar tráfico de carga en producción. No se certifica una optimización integral ni una mejora porcentual sin medición.

## Validación adicional
- Chromium midió 43.999969 px para un botón de 44 px a 767 px. Se toleran únicamente 0.001 px de error numérico sin modificar el CSS ni relajar el requisito de tamaño táctil.
- Prueba aislada en Chromium con service worker real: comparación de solicitudes, caché offline y API sin caché; no representa latencia real de producción.
