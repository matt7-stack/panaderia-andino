# Estabilidad y recuperación — 26/12/2026
Base publicada: 246f537a70fa9376d5920efd7ddebc34771499ce.
Rama de trabajo: qa/estabilidad-respaldos-2612. No publicar en producción sin autorización.

## Línea de base (lectura de producción)
- Ambos dominios: HTTP 200 en /api/health/ready; cuatro controles verdaderos y el mismo commit.
- Sin grupos de logs error/fatal en la ventana consultada de 30 minutos (no demuestra ausencia de otros problemas).
- Últimas 24 h: 31 solicitudes muestreadas, media 648 ms, p95 1525 ms; ninguna api_slow registrada en esa consulta. No es una prueba de carga ni una mejora medida contra una versión previa.
- 15 respaldos con checksum válido, 9 con huella vigente. Ambos negocios tienen copia compatible del 23/12. Revisión diaria registrada el 26/12; política de captura semanal vigente.
- No se restauraron ni modificaron datos de producción.

## Correcciones verificadas en pruebas
1. Captura semanal: no aceptar una copia legacy, de otro negocio o con huella incompatible como cobertura válida. Panel de salud diferencia integridad y compatibilidad, cobertura por negocio y revisión diaria atrasada (>36h).
2. Restauración de pedidos: reproduce y corrige cambio de PED-0001 a PED-0002 durante la reposición de filas. La migración 20261226_preserve_daily_order_numbers_on_restore se aplicó exclusivamente a la rama Neon preprod; conserva el contador y el número original, sin modificar filas históricas.
3. Aislamiento de correo: los procesos de QA heredan una bandera explícita, sin credenciales de relay o registro; ambos transportes reales fallan cerrados, y se conservan los mocks. No se cambia correo del runtime de producción.
4. Recuperación SQL contra el esquema real de preprod: 86 verificaciones aprobadas, 23 tablas, preservación de usuarios/licencias/permisos y negocio ajeno, pruebas de error/rollback, numeración monotónica, plantillas térmicas y automatización. Fixture sintético dentro de subtransacción revertida: 2 negocios, 5 usuarios, 6 pedidos y 13 respaldos antes y después, cero negocios sintéticos persistentes.
5. 442 tests Node aprobados (más comprobaciones de scripts sin test runner), consultas SQL nuevas probadas en preprod y en producción en solo lectura.

## Límites y siguientes pasos
- No hay copia integral de plataforma creada ni recuperación integral de Neon verificada en esta entrega; solo restauración operativa por negocio con datos ficticios. Copias antiguas incompatibles se conservan.
- Vista previa automática deshabilitada para esta rama hasta configurar las variables específicas de preprod; no conectar una vista previa a la base de producción. CI de GitHub sigue habilitada.
- Medir rendimiento repetible en preview, validar navegador real y permisos, y revisar flujos de suscripción/cobros. Aplicar migración a producción solo tras aprobar la entrega y comprobar ambas direcciones.
