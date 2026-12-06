# MATTSYSTEM Premium — sistema visual

## Identidad
Azul nocturno #0B1220 y azul profundo #172438; turquesa #2DD4BF para acciones y champagne #D4B483 como detalle de marca. El blanco frío #F1F5F9 y las superficies claras #F8FAFC / #FFFFFF forman el fondo. En claro, los botones usan #0F766E con texto blanco; en oscuro, #2DD4BF con texto #0B1220. Los estados de éxito, aviso y peligro mantienen su significado y texto.

## Logotipos
- icons/icon.svg: isotipo M, favicon y PWA, versión v4.
- icons/brand-wordmark-light.svg / brand-wordmark-dark.svg: firma horizontal para materiales claros y oscuros.
- icons/brand-monochrome.svg: versión de una tinta.
- icons/brand-{security,ai,cloud,analytics,support,license,backup}.svg: siete nombres aprobados: MATTSYSTEM Security, MATT AI, Nube, Análisis, Soporte, Licencias y Respaldos. Los encabezados incorporan explicaciones en español. Respaldos permanece en el apartado de respaldos existente; Nube identifica la conexión/sincronización y versión publicada. No se crean nuevas rutas ni módulos comerciales; se conservan permisos y licencias.

## Componentes
Se conserva DM Sans con fallback local system-ui para evitar una descarga de tipografías adicional. Títulos compactos, tarjetas de 14 px, controles de 10 px de radio; acciones principales turquesa con contraste y estados críticos sin recolorear. Menú de 35 px en escritorio y 44 px en móvil; marcas laterales solo en enlaces, no en encabezados de grupos. El usuario mantiene su selector claro/oscuro/automático y el logo comercial propio del negocio si lo tiene configurado.

## Validación antes de publicar
Ejecutar npm test, las pruebas de Chromium, build y revisar 320/390/768/1280 px con administrador, dueño y empleado. Comprobar inicio de sesión, permisos, navegación, formularios, licencias, equipo, salud, chat, PWA offline y contraste real. La meta es un diseño coherente y accesible; no se certifica una puntuación 10/10 sin revisión de usuarios y visual en producción.

No cambiar credenciales, roles, licencias, precios, datos ni lógica del backend en esta revisión.

## Pulido de accesibilidad
Estados semánticos independientes del turquesa de marca: positivo, pendiente, negativo, información y neutro. Los estados conservan sus etiquetas y contraste en claro y oscuro. Objetivo de contraste: 4.5:1 en texto y 3:1 en límites de campos. Pruebas de estilos calculados en Chromium a 320, 390, 768 y 1440 px; no equivalen a una auditoría WCAG completa.

## Páginas complementarias
Portal comercial, acceso del equipo y recuperación local de respaldos adoptan la paleta Premium. La recuperación conserva su CSP restrictiva y no carga imágenes ni recursos de red nuevos. La preferencia de apariencia de estas páginas independientes sigue el sistema operativo. Se conserva la lógica de autenticación, precios y descifrado.

## Control final de legibilidad
Acciones principales de formularios: mínimo 13 px y 44 px de altura hasta 767.98 px, sin ampliar botones pequeños de tablas ni categorías de navegación. El navegador comprueba también el portal comercial, acceso independiente del equipo y recuperación local en claro/oscuro y cuatro tamaños de pantalla.
