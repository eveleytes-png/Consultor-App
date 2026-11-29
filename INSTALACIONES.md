# Instalar Consultor App en una cuenta independiente

La instalación tiene sus propios proyectos y servicios. Guardá la URL y los IDs de la nueva instalación en un lugar privado. Las claves secretas se pegan únicamente en el panel del servicio indicado. La aplicación puede arrancar vacía. La planilla se conecta después de iniciar sesión, desde la app.

## 1. Reservá el proyecto y el dominio en Vercel

1. En la cuenta nueva de Vercel, abrí **Add New → Project** y elegí el repositorio que contiene el código de la versión preparada. Anotá el dominio que va a usar la app, por ejemplo `https://tu-proyecto.vercel.app`. Ese valor completo, sin barra al final, es `APP_ORIGIN`.
2. En **Settings → General**, copiá **Project ID**. Ese valor se ingresa como `INSTALLATION_VERCEL_PROJECT_ID` y se usa en el SQL. En **Settings → Environment Variables**, verificá que esté habilitado **Automatically expose System Environment Variables**. Vercel aporta `VERCEL_PROJECT_ID` por su cuenta.
3. Usá el proyecto y los secretos nuevos también para las pruebas. Si usás la CLI, vinculá la carpeta al proyecto nuevo con `vercel link`. Excluí cualquier carpeta local `.vercel` que pertenezca a otra instalación. Evitá que un Preview reciba variables de otra instalación. Verificá que `APP_ORIGIN` coincida con la URL desde la que vas a usar la app, OAuth y el worker.

## 2. Prepará Google Cloud

1. Entrá a Google Cloud Console con la segunda cuenta. Creá un proyecto y abrí **APIs & Services → Library → Google Sheets API → Enable**.
2. En **IAM & Admin → Service Accounts**, creá una cuenta de servicio exclusiva. Su correo va en `GOOGLE_SERVICE_ACCOUNT_EMAIL`. En **Keys**, creá una clave JSON para esa cuenta si tu organización lo permite. Copiá el valor de `private_key` al secreto `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` de Vercel. Guardá el JSON en un gestor privado y evitá subirlo al repositorio.
3. En **Google Auth Platform**, completá **Branding** y elegí la audiencia en **Audience**. Si la app OAuth está en pruebas, agregá la cuenta consultora a **Test users**. En **Clients → Create client → Web application**, agregá `APP_ORIGIN` como **Authorized JavaScript origin**. Copiá el **Client ID** en `AUTH_GOOGLE_ID`. En `AUTH_ALLOWED_EMAILS` cargá el correo de la persona autorizada. El código de esta versión admite una cuenta por instalación.

## 3. Creá el Supabase vacío y prepará Vault

1. En el panel de Supabase de la segunda cuenta, creá un proyecto nuevo. En **Integrations**, habilitá Cron y comprobá que estén disponibles `pg_net` y Vault. Copiá la URL oficial `https://<proyecto>.supabase.co` a `SUPABASE_URL`. En **Settings → API Keys**, usá la clave JWT heredada `service_role` para `SUPABASE_SERVICE_ROLE_KEY`. Esta versión verifica localmente la referencia y el rol del JWT antes de enviarlo. Las claves opacas no son compatibles con este control.
2. En **SQL Editor → New query**, pegá el contenido de [install-new.sql](supabase/install-new.sql). En la línea de identidad reemplazá `__APP_ORIGIN__`, `__VERCEL_PROJECT_ID__` y `__GOOGLE_SERVICE_ACCOUNT_EMAIL__` por el origen, el ID de Vercel y el correo de la cuenta de servicio. Ejecutalo una vez. En **Table Editor**, verificá que `consultor_installation` tenga una fila y que `consultor_sheet_binding`, notificaciones y respaldos estén vacíos.
3. En **Vault**, creá `NOTIFICATION_WORKER_URL` con el origen y el sufijo `/api/notifications?run=daily`. Creá `NOTIFICATION_WORKER_AUTH` con `Bearer ` seguido del mismo secreto que cargarás en Vercel en `NOTIFICATION_CRON_SECRET`. La tarea se crea al guardar y activar el horario desde la app. Para las 09:00 de Buenos Aires, el calendario de Cron mostrará las 12:00 si el proyecto usa UTC.

## 4. Completá los servicios y variables de Vercel

1. **Resend.** En **Domains**, agregá tu dominio remitente. Pegá en el administrador DNS los registros que Resend indique y esperá el estado **Verified**. En **API Keys**, creá una clave de envío para ese dominio. Guardala como `RESEND_API_KEY`. En `NOTIFICATION_FROM` escribí un remitente de ese dominio. El destinatario y el horario se guardan desde Configuración de la app.
2. **Geoapify.** Creá un proyecto y una clave para el servicio de geocodificación. Cargala como `GEOAPIFY_API_KEY`. La app la usa desde el servidor.
3. **MapTiler Cloud.** En **Keys**, creá una clave de mapas y limitá los orígenes permitidos al dominio de la instalación. Cargala como `MAPTILER_PUBLIC_KEY`. Esta clave pública se incorpora al generar los archivos del navegador.
4. En Vercel, abrí **Settings → Environment Variables** y usá [.env.example](.env.example) como lista. Generá dos secretos aleatorios e independientes para `AUTH_SECRET` y `NOTIFICATION_CRON_SECRET`. Podés usar el generador de contraseñas de tu gestor, con al menos 32 caracteres. Cargá `CONSULTOR_REQUIRE_LOGIN=true` y dejá `PORTFOLIO_WRITES_ENABLED=false` y `GOOGLE_SELLER_WRITES_ENABLED=false` durante las primeras pruebas. Esos interruptores corresponden al registro por conciliación y a la edición directa de sellers. Probá inventario y enlaces solamente sobre la planilla nueva.

## 5. Conectá la planilla desde la app

1. Iniciá sesión con la cuenta autorizada. Verás el aviso **Conectá tu planilla**. Seleccioná **Conectar mi planilla** para ver la marca de tu instalación.
2. Abrí tu planilla existente, preparada con la estructura estándar de Consultor App. Compartí solo ese archivo con la cuenta de servicio. Dale permisos de Editor cuando necesites guardar o crear una pestaña faltante. Protegé **Base importada** contra cambios de esa cuenta una vez creada.
3. Seleccioná A1 de una pestaña existente y abrí **Datos → Rangos con nombre**. Creá ese rango con la marca que muestra la app. Si la planilla tiene una marca de otra instalación, usá el archivo de tu propia cuenta.
4. Pegá el enlace y elegí **Revisar pestañas**. Si falta un nombre estándar, elegí la pestaña existente que cumple esa función. El nombre real se conserva. Si no existe, podés crear solo esa pestaña con el botón del asistente y tu confirmación. Identificá primero **Base importada** si necesitás crear **Base Consultor App**. Elegí **Validar y vincular** cuando estén identificadas las cinco funciones. Corregí en Sheets cualquier encabezado o fórmula que la app indique. Si la cartera usa un nombre distinto para el origen, sus fórmulas deben apuntar a ese nombre real.
5. Si necesitás cambiar de archivo, entrá a **Configuración → Google Sheets → Cambiar planilla**. Confirmá el reemplazo. Si la validación falla, sigue activa la planilla anterior. Cuando el reemplazo se completa, las revisiones y enlaces anteriores dejan de habilitar cambios. El horario y el destinatario se conservan.
6. Conservá los encabezados de las cinco pestañas y las fórmulas de la fila 2 de la cartera. P2 busca por correo en **Base importada** el ID del primer seller. Validá con un comercio ficticio que coincidan los encabezados y tipos de datos de la exportación de Mercado Pago que vas a usar.

## 6. Comprobaciones antes de habilitar la instalación

- [ ] La cuenta autorizada inicia sesión. Una sesión ausente o de otro proyecto no puede consultar datos ni solicitar el bloqueo de Sheets.
- [ ] El origen, el proyecto Vercel y la cuenta de servicio registrados en Supabase coinciden con la instalación. La marca de Sheets coincide con la que muestra el asistente.
- [ ] La cuenta de servicio solo tiene permisos sobre la planilla nueva. `Base importada` queda protegida contra escrituras de la app.
- [ ] Las cinco pestañas y sus encabezados coinciden con la plantilla. Probá la importación de un seller ficticio y confirmá que P2 resuelve su ID y las fórmulas devuelven los datos esperados.
- [ ] Agenda, mapas, Points, enlaces y descargas funcionan con la cuenta nueva.
- [ ] La conciliación manual prepara cambios. El envío diario tiene una sola tarea y sus enlaces vuelven al dominio nuevo.
- [ ] El correo de prueba llega al destinatario verificado. Un error de correo deja visible el motivo y no registra cambios en Sheets.
- [ ] Con datos ficticios, probá un alta, una baja con archivo y un reintento antes de usar la cartera real.

## Pruebas locales reproducibles

Con Node.js 22 o posterior y Chrome instalados, abrí una terminal en la raíz del código y ejecutá `npm install`. Luego:

- `npm test` ejecuta las pruebas de lógica y endpoints con respuestas simuladas, incluidas dos instalaciones ficticias y destinos cruzados.
- `npm run test:sql` usa PostgreSQL local mediante PGlite. Cron y Vault son simulaciones. Se comprueba el rechazo por falta de extensiones y se reemplaza únicamente la comprobación de pg_net para probar el resto del instalador.
- `npm run test:browser` compila los archivos locales y comprueba los flujos en Chrome con servicios interceptados.
- La prueba real requiere el entorno nuevo. Incluye OAuth, permisos del archivo, fórmulas importadas en Google Sheets, Cron, Vault, recepción de Resend y mapas.

## Actualizar una instalación existente

Conservá la configuración fija si la instalación todavía no va a usar el asistente. [bind-existing-installation.sql](supabase/bind-existing-installation.sql) registra la identidad de una instalación anterior que aún no tiene la tabla de identidad. Es un procedimiento para esquemas compatibles y se coordina con el código que deja el bloqueo exclusivamente en servidor.

Para migrar deliberadamente del ID fijo al vínculo desde la app, verificá un respaldo y aplicá [upgrade-existing-sheet-binding.sql](supabase/upgrade-existing-sheet-binding.sql) en un proyecto de ensayo. El SQL comprueba el ID anterior, crea la vinculación inicial y conserva la revisión guardada. Antes de retirar `GOOGLE_SPREADSHEET_ID` y desplegar, creá en la planilla anterior el rango con la marca que se obtiene del `installation_id` de Supabase, sin guiones y en mayúsculas, precedido de `CONSULTOR_APP_`. Comprobá la sesión, la vinculación, los pendientes y la programación. Los correos enviados antes del cambio se deben volver a revisar desde Mi cartera.

Los SQL históricos quedan fuera de estos procedimientos.
