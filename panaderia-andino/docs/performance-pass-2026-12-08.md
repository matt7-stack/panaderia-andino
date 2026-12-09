# Rendimiento transversal — 08/12/2026

Base de producción: d92c19f75f5c28488b2ec193da4e7823718ee835.

## Cambios
- Las lecturas frecuentes de estado general y empleado agrupan las consultas de autorización, módulos y estado en una transacción con contexto firmado. Se preservan los filtros de módulos, roles y negocios, la respuesta de error, los dispositivos, la licencia y los tokens de versión con microsegundos. No se comparten datos privados entre sesiones.
- Sincronización: negociación optativa de una huella SHA-256 del contenido ya autorizado y de su versión, limitada a usuario y negocio. Si es idéntico, solo vuelve la confirmación de versión; si cambia la configuración, identidad o estado, vuelve el contenido autorizado. Los clientes antiguos conservan el contrato anterior. No se usa la huella como autorización ni se persiste.
- El supervisor ya no lee dos veces el mismo estado para preservar campos de identidad y módulos durante una escritura; se conserva CAS y control de conflictos.
- Dedupe de GET concurrentes de catálogos, clientes y estado, con alcance de sesión y negocio. No se altera el límite de peticiones ni se reintentan escrituras. Se evita reintentar una lectura tras cambiar el contexto.
- El panel de salud ejecuta el ping de DB en paralelo con las lecturas; estadísticas globales consultan negocios y clientes en paralelo, descartan resultados de otra sesión.
- Revalidación HTTP de scripts estáticos públicos mediante el service worker. Los HTML y API conservan no-store. No se habilita caché persistente de respuestas privadas.

## Verificación y límites
- Los tests de rutas simulan SQL y comprueban versión exacta, agrupamiento, respuesta compacta y cambios de vista. No representan una medición de rendimiento real.
- Validar build, regresiones de permisos, navegador y conexión en Preview antes de producción. Medir datos reales después y p50/p95 con 1/5/10 sesiones sintéticas independientes solo en QA. No atribuir un porcentaje de mejora sin medir.
- No se modifican planes, límites, datos comerciales, respaldos, ni configuración de seguridad.
