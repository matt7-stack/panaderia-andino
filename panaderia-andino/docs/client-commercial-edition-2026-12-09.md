# MATTSYSTEM V1 — Edición Comercial (revisión aislada)

Base: 8775b49c6266cc8715a92cfb44c77d0d04f7d02b, que contiene Centro Técnico Integral y correo compatible. No se publica automáticamente. No cambia permisos, tarifas, licencias, respaldos, frecuencia del informe técnico ni servicios contratados.

- Mi negocio hoy: saldo de notas emitidas pendientes y productos no disponibles únicamente si la licencia y permisos lo permiten. No confundir disponibilidad manual con inventario real por sucursal.
- Resumen del día: desglose por método de pago, enlace a Caja cuando esté autorizada, impresión local. No ejecuta un cierre contable ni modifica cajas.
- Informe semanal/mensual: períodos equivalentes, valores inválidos señalados, impresión/guardar PDF desde el navegador, comparación solo con datos disponibles. No sustituye los informes de operaciones por sucursal.
- Primeros pasos: lista de pasos basada en módulos efectivos y métodos de pago, sin exigir logo opcional. Identidad de sesión y negocio verificada.
- Mi suscripción: vencimiento, enlace a consulta de renovación que no envía ni activa nada automáticamente. No se muestran pagos como acreditados sin fuente. Conserva la información existente de licencia y dispositivos.
- Soporte: estados en español, conteos y fecha de última actualización, descarte de respuestas tardías al cambiar sesión.
- Sin nuevos endpoints, cron, escrituras, dependencias ni consultas periódicas. Las pruebas de fuente son con datos sintéticos.

## Condiciones de comercialización aún pendientes
Verificación HTTP autenticada de los tres planes y roles con datos sintéticos aislados, exportaciones reales PDF/Excel, flujos de alta/renovación/vencimiento, recuperación integral y pruebas de concurrencia en QA. No presentar el resumen general como cierre real de caja ni certificación de ingresos/ganancias. Verificar cuotas y condiciones de alojamiento comercial antes de vender. Vercel Hobby no debe usarse para servicio comercial. No contratar sin autorización.

## Segunda revisión
Los detalles de métodos de pago e informes se calculan al abrirlos, no en cada actualización del panel cerrado. Se refuerza el ámbito de sesión de los resúmenes existentes, se descartan respuestas tardías de licencia/dispositivos, se limpian formularios al cambiar de cuenta y se bloquean envíos simultáneos de soporte desde la misma sesión. Una respuesta incierta exige consultar el listado antes de reenviar; no se garantiza idempotencia distribuida. Nueva regresión Chromium aislada con tres planes, roles, vencimiento, impresión, tamaños de pantalla y solicitudes simuladas. No reemplaza pruebas HTTP autenticadas ni restauración real.
