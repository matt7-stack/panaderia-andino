# Centro técnico de MATTSYSTEM — 8/12/2026

- Nuevo apartado independiente del administrador principal, inmediatamente debajo de Centro de control. Reutiliza las rutas y el control de acceso de la aplicación.
- El equipo ve Centro técnico mediante el permiso existente health (Panel de salud), respetando el alcance actual; no se conceden permisos automáticamente.
- Herramientas: disponibilidad real, reintento acotado, informe sin credenciales, estados públicos de proveedores y accesos a controles existentes según autorización.
- La guía incluye doce procedimientos, pasos, prioridad y criterio de resolución; seis casos básicos están disponibles en /diagnostico.html incluso sin iniciar sesión.
- El diagnóstico no reinicia Neon, no cambia cadenas de conexión, no repara automáticamente el código ni sustituye una restauración probada.
- La ampliación de la matriz de permisos a todos los módulos y las plantillas de puestos de la petición anterior requieren una entrega separada y su migración. No se alteran las autorizaciones existentes en este commit.
- Validar build, navegación como propietario y cliente, lectura de health como integrante, diagnóstico sin sesión, pantallas estrechas y errores de red antes de publicar.
