# Mis Pagos — Control de cuentas por pagar

App web instalable (PWA) para llevar el control de tus pagos pendientes:
departamento, casa propia, gastos personales, gastos especiales de un
proyecto, o cualquier identificador que tú definas — se pueden agregar,
renombrar o eliminar desde la propia app. Registra fecha de corte, fecha
límite de pago, monto mensual, y configura hasta 3 recordatorios (aviso de
corte + 2 recordatorios antes del límite). El listado se puede filtrar por
identificador de cuenta y por tipo de pago, y cada tarjeta y cada
recordatorio muestran la fecha exacta en la que se activará.

Todos los datos se guardan **sólo en tu celular** (IndexedDB), no hay
servidor ni nube: nadie más los ve, pero tampoco se respaldan solos — usa
"Exportar respaldo" en Ajustes de vez en cuando. Si quieres que los avisos
suenen aunque no abras la app, hay una integración opcional (y gratuita)
con Google Calendar — ver la sección correspondiente más abajo.

## Por qué necesitas subirla a un link (no basta con abrir el archivo)

Android/Chrome sólo permite instalar la app, guardar datos de forma
confiable y mandar notificaciones cuando la página se sirve por **HTTPS**
(abrir `index.html` directo desde el explorador de archivos no habilita
estas funciones). La forma más fácil y gratuita de lograrlo es GitHub
Pages. Toma cinco minutos y no necesitas saber programar.

### Opción A: GitHub Pages (recomendada)

1. Crea una cuenta gratis en [github.com](https://github.com) si no tienes.
2. Crea un repositorio nuevo, público, por ejemplo `mis-pagos`.
3. En la página del repositorio, botón **"Add file" → "Upload files"**, y
   arrastra **todo el contenido de esta carpeta** (`index.html`,
   `style.css`, `app.js`, `logic.js`, `db.js`, `calendar-sync.js`,
   `manifest.json`, `service-worker.js` y la carpeta `icons`). Confirma el
   commit.
4. Ve a **Settings → Pages**. En "Source" elige la rama `main` y carpeta
   `/ (root)`. Guarda.
5. Espera 1–2 minutos y GitHub te dará un link como:
   `https://tu-usuario.github.io/mis-pagos/`
6. Abre ese link **desde Chrome en tu celular Android**.

### Opción B: Netlify Drop

Entra a [app.netlify.com/drop](https://app.netlify.com/drop) desde tu
computadora y arrastra la carpeta completa. Te da un link público al
instante, sin necesidad de git.

## Instalar en tu celular Android

1. Abre el link (de GitHub Pages o Netlify) en **Chrome**.
2. Toca el menú (⋮) → **"Instalar app"** o **"Agregar a pantalla de
   inicio"**.
3. Ábrela desde el ícono como cualquier otra app.
4. Entra a **Ajustes → Activar notificaciones** y acepta el permiso que
   pide Chrome.

## Cómo funcionan los recordatorios (importante, léelo)

- Cada vez que **abres la app**, revisa todas tus cuentas y dispara al
  instante cualquier notificación pendiente (de corte o de los dos
  recordatorios antes del límite). Este mecanismo es 100% confiable.
- Además, una vez **instalada**, Chrome puede despertarla en segundo plano
  de vez en cuando (Periodic Background Sync) para revisar sin que la
  abras. Esto sigue siendo "mejor esfuerzo" — depende de Android/Chrome, no
  de la app — pero ahora la app hace todo lo posible para que se active:
  - Pide permiso automáticamente en cuanto activas las notificaciones.
  - Si el permiso se concede más tarde (Chrome lo otorga solo, con el
    tiempo, a apps instaladas que se abren seguido), la app lo detecta y
    se registra sola la próxima vez que el sistema la despierte — no
    necesitas volver a tocar nada.
  - Pide **almacenamiento persistente** al sistema, para reducir el riesgo
    de que Android borre tus datos guardados si el teléfono anda bajo de
    espacio.
- **Ajustes → Chequeo en segundo plano** muestra el estado real, sin
  prometer de más: si la app está instalada, si Chrome ya concedió el
  permiso de revisión automática, si el almacenamiento quedó persistente,
  y la fecha/hora exacta de la última vez que de verdad se revisó (haya
  sido al abrir la app o sola en segundo plano). Ahí mismo hay un botón
  **"Revisar ahora"** para forzar una revisión manual en cualquier momento.
- **Recomendación:** abre la app al menos una vez al día (por ejemplo,
  ponle un acceso directo en tu pantalla principal) para no perderte
  ningún aviso importante como fechas límite de pago — sigue siendo la
  única forma 100% garantizada sin configurar nada más, pase lo que pase
  con el navegador.

## Recordatorios garantizados con Google Calendar (opcional, recomendado)

Hay una tercera capa, totalmente opcional, que resuelve de raíz la
limitación de las dos anteriores: conectar la app con tu propio Google
Calendar. A partir de ahí, **Google es quien te avisa, no el navegador** —
el aviso suena aunque no hayas abierto Mis Pagos en semanas, aunque Chrome
nunca haya despertado la app sola, e incluso si desinstalas la PWA (el
calendario y sus eventos quedan en tu cuenta de Google).

Cómo funciona: la app crea un calendario dedicado llamado **"Mis Pagos"**
en tu cuenta de Google (no toca tu calendario principal ni ningún otro) y,
por cada recordatorio activo de cada cuenta, un evento recurrente mensual
con una alarma configurada. Esta app sólo necesita "hablar" con Google
cuando algo cambia de tu lado (agregas, editas o borras una cuenta, o
cambias los recordatorios por defecto) — nunca para que la alarma suene
cada mes, eso ya corre por cuenta de Google.

No se usa ningún servidor propio ni ninguna llave secreta: la conexión usa
el modelo de autenticación pública de Google (OAuth con Client ID, sin
"client secret"), por lo que es seguro hacerlo directo desde el navegador
en una app sin backend como ésta. (Se evaluó antes un servicio de push
como OneSignal, pero ese sí requiere una llave secreta en el código del
navegador — insegura sin un servidor propio de por medio — por eso se optó
por este camino en su lugar.)

### Configurarlo (10 minutos, una sola vez)

Necesitas un Client ID de OAuth gratuito de Google Cloud Console. No se
paga nada ni se publica la app ante Google — basta con dejarla en modo
"Prueba" (Testing), que es instantáneo y de uso personal.

1. Entra a [console.cloud.google.com](https://console.cloud.google.com/)
   con tu cuenta de Google.
2. Arriba, en el selector de proyectos, elige **"Proyecto nuevo"**.
   Nómbralo como quieras (por ejemplo "Mis Pagos") y créalo.
3. En el menú lateral, ve a **"APIs y servicios" → "Biblioteca"**, busca
   **"Google Calendar API"** y toca **"Habilitar"**.
4. Ve a **"APIs y servicios" → "Pantalla de consentimiento de OAuth"**.
   - Tipo de usuario: **"Externo"**.
   - Completa el nombre de la app, tu correo como correo de soporte, y tu
     correo como correo de contacto del desarrollador. Guarda.
   - Déjala en estado **"Pruebas" (Testing)** — no hace falta enviarla a
     verificación de Google para uso personal.
   - **Importante, no te lo saltes:** en la sección **"Usuarios de
     prueba"**, agrega tu propia cuenta de Gmail (la misma que vas a usar
     para conectar la app). Mientras la app esté en modo prueba, **sólo**
     las cuentas que agregues ahí podrán conectarse — si omites este paso,
     al intentar conectar verás un error de "acceso bloqueado" aunque todo
     lo demás esté bien.
5. Ve a **"Credenciales" → "Crear credenciales" → "ID de cliente de
   OAuth"**.
   - Tipo de aplicación: **"Aplicación web"**.
   - En **"Orígenes de JavaScript autorizados"**, agrega la URL raíz exacta
     donde publicaste tu app (sin ninguna ruta al final), por ejemplo
     `https://tu-usuario.github.io` — sirve para todo lo que esté bajo ese
     dominio, aunque tu app esté en una subcarpeta como `/mis-pagos/`.
   - No hace falta llenar "URI de redireccionamiento": este flujo no lo usa.
   - Guarda y copia el **Client ID** que te da (termina en
     `.apps.googleusercontent.com`).
6. *(En esta copia, el Client ID ya viene pegado: puedes saltarte este
   paso. Queda aquí por si algún día necesitas cambiarlo.)* Abre el
   archivo `calendar-sync.js` de esta carpeta, busca la línea:
   ```js
   const GOOGLE_CLIENT_ID = "TU_CLIENT_ID_AQUI.apps.googleusercontent.com";
   ```
   y reemplaza el valor de ejemplo por el Client ID que copiaste. Guarda el
   archivo y vuelve a subirlo (junto con el resto de la carpeta) a donde
   tengas la app publicada.
7. Abre la app → **Ajustes → "Recordatorios garantizados (Google
   Calendar)" → "Conectar con Google Calendar"**. Google va a mostrar una
   advertencia de **"Google no verificó esta app"** — es normal y esperado
   para una app de uso personal en modo prueba: toca **"Avanzado"** →
   **"Ir a Mis Pagos (no seguro)"** y acepta el permiso que pide (crear y
   administrar calendarios y eventos que la app misma creó — nada más).

Si más adelante publicas la app en otro dominio (por ejemplo, pasas de
Netlify a GitHub Pages), tendrás que agregar ese nuevo origen en el paso 5
— si no, la conexión fallará al intentar conectar desde el dominio nuevo.

### Dos límites a tener en cuenta

- Si marcas un pago como **"Pagado"** dentro de la app, el aviso de ese
  mes en Google Calendar **de todas formas va a sonar** — Calendar no se
  entera de que ya pagaste. Bórralo ahí directamente si no lo quieres ver
  ese ciclo.
- Si un recordatorio cae en un día 29, 30 o 31, Google Calendar no ajusta
  solo los meses más cortos (a diferencia del cálculo interno de la app).
  La propia app corrige esto sola (borra y recrea el evento con el día
  correcto) la próxima vez que sincronice, así que el desfase se autocorrige
  en uno o dos ciclos como máximo, sin que tengas que hacer nada.

Puedes desconectar la integración en cualquier momento desde Ajustes, con
la opción de borrar también el calendario "Mis Pagos" de tu cuenta de
Google o sólo dejar de sincronizar (el calendario y sus eventos se quedan
como estén).

## Filtrar el listado

Arriba de la lista hay dos selectores: uno por **identificador de cuenta**
(Departamento, Casa propia, la que tú hayas creado, etc.) y otro por
**tipo de pago** (Luz, Tarjeta de crédito, etc.). Se pueden combinar los
dos a la vez, y aparece un botón "Limpiar" en cuanto hay algún filtro
activo. El resumen de arriba (vencidos/urgentes/próximos/al día) también
se ajusta a lo que esté filtrado en ese momento.

## Ver exactamente cuándo se activa cada aviso

Esto traía un par de fallas que ya están corregidas:

- Al editar una cuenta y activar "Personalizar recordatorios de esta
  cuenta", cada una de las 3 filas ahora muestra la fecha exacta en la que
  se activaría (por ejemplo "Se activará el 31 de julio"), y se actualiza
  al momento si cambias el día de corte, el día límite, o los días de
  antelación. Si desactivas una fila, dice "Desactivado" en vez de una
  fecha.
- Cada tarjeta de la lista muestra una línea "Próximo aviso: ..." con la
  fecha (o "hoy"/"mañana") de la siguiente notificación pendiente de esa
  cuenta.
- Se corrigió un cálculo interno que, en ciertas combinaciones de fecha de
  corte y fecha límite, podía emparejar mal el corte con el límite del
  ciclo equivocado — esto ya no ocurre.

## Identificadores de cuenta (departamento, casa, proyectos, etc.)

Ya no son una lista fija: los administras tú mismo, de dos formas:

- **Desde el formulario de alta**, al elegir "Identificador de cuenta" hay
  una opción **"+ Agregar nueva categoría…"** que te deja escribir un nombre
  nuevo al vuelo (por ejemplo "Auto", "Cuota del gym") y se selecciona sola.
- **Desde Ajustes → Identificadores de cuenta**, puedes renombrar cualquiera
  (escribe el nuevo nombre y toca fuera del campo) o eliminarlo con el ícono
  de bote de basura.

Dos detalles importantes:

- Si renombras un identificador, **todas las cuentas que ya lo usaban
  cambian de nombre automáticamente** (no se duplican ni se pierden).
- Un identificador **no se puede eliminar mientras alguna cuenta lo esté
  usando** — la app te avisa cuántas cuentas lo tienen y tienes que
  cambiarlas de identificador primero (editando esa cuenta) si de verdad
  quieres borrarlo.

## Configurar las 3 notificaciones

En **Ajustes → Recordatorios por defecto** puedes activar/desactivar y
ajustar cuántos días antes se dispara cada una:

1. **Aviso de corte** — días antes (o el mismo día, con 0) de la fecha de
   corte.
2. **Recordatorio 1** — días antes de la fecha límite de pago (por
   defecto, 5 días).
3. **Recordatorio 2** — días antes de la fecha límite de pago (por
   defecto, 1 día).

Estos son los valores por defecto para todas las cuentas. Si alguna
cuenta necesita algo distinto, actívale "Personalizar recordatorios de
esta cuenta" al darla de alta o editarla.

## Estructura del proyecto

```
index.html          Interfaz principal
style.css            Estilos
app.js                Lógica de UI, formularios, notificaciones
logic.js              Cálculo de fechas y ciclos (compartido con el service worker)
db.js                 Acceso a IndexedDB (compartido con el service worker)
calendar-sync.js      Integración opcional con Google Calendar (sólo en la página)
service-worker.js    Caché sin conexión + revisión en segundo plano
manifest.json        Metadatos de instalación (nombre, ícono, colores)
icons/                Íconos de la app
```

## Editar tipos de pago, colores, etc.

- Identificadores de cuenta: ya no se editan en el código — usa Ajustes →
  Identificadores de cuenta dentro de la app (ver sección arriba).
- Tipos de pago/servicio (Luz, Agua, Renta...): en `index.html`, busca
  `<select id="tipoPago">`.
- Colores y tipografía: variables al inicio de `style.css` (bloque `:root`).
