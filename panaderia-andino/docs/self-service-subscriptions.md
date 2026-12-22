# Registro autónomo y suscripciones
La creación de negocios y activación manual mensual, anual y permanente del administrador no cambian. El nuevo formulario /registro.html verifica el correo antes de crear un dueño no administrador de plataforma y una prueba gratuita. La prueba hereda duración, límites y módulos del catálogo actual, no genera cobros y se crea de forma atómica.
## Activación
1. Aplicar la migración 20261221_self_service_subscriptions.sql con el rol de migraciones habitual (NO con el runtime).
2. Configurar un remitente verificado de Resend. Definir MS_SIGNUP_RESEND_API_KEY, MS_SIGNUP_FROM, MS_SIGNUP_PUBLIC_URL (origen HTTPS sin ruta de este entorno) y MS_SELF_SIGNUP_ENABLED=true solamente después de verificar la migración y el proveedor. No usar una URL de producción en Preview. Sin estas variables el registro falla cerrado.
3. Verificar el correo real, el acceso del dueño, los menús por rubro, la expiración, los límites y el panel de administrador. Revisar las políticas de retención y configurar una limpieza periódica de solicitudes no consumidas y registros de intentos antiguos.
## Alcance
Las funciones existentes de administración, renovación y consulta permanecen. La aprobación de comprobantes, cancelación de suscripciones, alertas y automatización de pagos requiere una fase adicional antes de ofrecerla como autoservicio completo.
