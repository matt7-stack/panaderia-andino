# Autogestión de suscripciones — fase 2
## Administrador
Suscripciones → Solicitudes de suscripción → Datos de transferencia. El administrador carga y puede retirar las instrucciones bancarias. Sin instrucciones no se aceptan nuevos comprobantes.
Los comprobantes se descargan (JPEG, PNG o PDF, hasta 1.1 MB). No se renderizan directamente. El administrador debe comprobar el abono real en su cuenta y confirmar la aprobación; el archivo por sí solo no acredita un pago.
## Cliente
El login incluye «Mi suscripción» (/suscripcion.html), incluso para propietarios con suscripción vencida. También está el acceso en Mi suscripción del sistema. Los empleados no pueden utilizar el portal.
Una prueba sin cotización personalizada puede convertirse en el mismo plan mensual que está probando; se informan el alta y el primer mes según el catálogo vigente, incluyendo los módulos adicionales. Una suscripción mensual o anual puede renovarse con las condiciones ya contratadas. El propietario puede solicitar cambio de plan, complementos, ayuda o no renovar. Estas últimas solicitudes se responden manualmente; no cambian permisos, datos ni vencimiento automáticamente. No hay débito automático.
## Seguridad y despliegue
Aplicar 20261221_self_service_subscriptions.sql y 20261221_subscription_transfer_requests.sql con el rol de migraciones. Mantener el entorno Preview aislado. Configurar el remitente y las variables descritas en la fase 1 antes de habilitar el registro autónomo.
Una aprobación compara el precio, módulos, revisión de licencia y último pago con la cotización del envío; usa el mismo bloqueo por negocio y la clave de sucesión de pagos que el cobro manual. Registra licencia, ingreso, pago y auditoría en una transacción. Si cualquiera cambió, no se aprueba; el administrador debe conciliar manualmente. Las licencias permanentes y cotizaciones personalizadas se gestionan manualmente.
No publicar instrucciones de transferencia hasta verificar titular y datos. Configurar política de retención de comprobantes, monitoreo y respaldos adecuados antes de habilitar cobros reales. Revisar en un celular y completar una prueba de transferencia real controlada antes de producción.
