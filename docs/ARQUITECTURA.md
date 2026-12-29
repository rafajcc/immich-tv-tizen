# Arquitectura

La app es una Tizen Web Application estática: no hay bundler, framework ni módulos ES. Cada archivo JavaScript se carga con una etiqueta `<script>` y se registra en el espacio de nombres global `window.ImmichTV`. Esto mantiene la compatibilidad con el motor Chromium 63 de Tizen 5.0 y permite abrir `index.html` directamente.

## Capas

| Archivo | Responsabilidad |
| --- | --- |
| `js/config.js` | Claves de `localStorage`, valores por defecto, normalización de URLs, formato de fechas/duración y utilidades de Tizen (salir, mantener pantalla encendida) |
| `js/api.js` | Cliente XHR de Immich: autenticación, álbumes, búsqueda, URLs de miniaturas y vídeo |
| `js/focus.js` | Sistema de foco para el mando: barra de navegación, rejilla regular, filas justificadas de altura variable, lista y desplazamiento |
| `js/native-input.js` | Entrada nativa de Samsung (`<input>` enfocado) para usar el IME del televisor |
| `js/keyboard.js` | Teclado integrado de respaldo para introducir texto con el mando |
| `js/views.js` | Render de la pantalla de conexión, cronología justificada, álbumes, Explorar, Buscar, ajustes, Acerca de y estados vacíos/error |
| `js/viewer.js` | Visor a pantalla completa, presentación y controles de vídeo |
| `js/app.js` | Arranque, restauración de sesión, navegación, paginación, diálogos y enrutado de teclas |

`index.html` contiene el esqueleto fijo (barra lateral, cabecera, visor, entrada nativa, teclado integrado y diálogos) y `css/app.css` define el aspecto para 1920×1080.

## Flujo de arranque

1. `app.js` lee la conexión y las preferencias de `localStorage`.
2. Si hay token, crea el cliente y valida la sesión con `GET /api/users/me`.
3. Si la sesión es válida, carga la biblioteca; si no, muestra la pantalla de conexión con el error.
4. Al conectar, se guarda el token (nunca la contraseña) y se cargan los datos.

## Autenticación

Se admiten dos modos:

- **Cuenta:** `POST /api/auth/login` con `{ email, password }`. La respuesta incluye `accessToken`, que se envía como `Authorization: Bearer <token>`.
- **Clave API:** se envía `x-api-key: <clave>`.

Las imágenes y los vídeos se cargan con `<img>`/`<video>`, que no permiten cabeceras personalizadas. Por eso el token viaja también en la cadena de consulta:

- sesión: `?sessionKey=<token>`
- clave API: `?apiKey=<clave>`

Immich acepta ambos parámetros en su guardia de autenticación. Es una concesión práctica para un cliente de TV; implica que el token puede aparecer en registros del proxy o del servidor.

## Endpoints usados

| Uso | Endpoint |
| --- | --- |
| Login | `POST /api/auth/login` |
| Usuario actual | `GET /api/users/me` |
| Versión | `GET /api/server/version` |
| Álbumes | `GET /api/albums` |
| Detalle de álbum | `GET /api/albums/:id` |
| Cronología / favoritos / vídeos / álbumes / búsqueda | `POST /api/search/metadata` (con `isFavorite: true`, `type: 'VIDEO'`, `albumIds`, `personIds`, `city`/`country` o `query`) |
| Personas | `GET /api/people` (o `/api/person` en versiones antiguas) y `GET /api/people/:id/thumbnail` |
| Lugares | `GET /api/map/assets?bbox=-90,-180,90,180` (agrupado por ciudad y país) |
| Recuerdos | `GET /api/memories` y `GET /api/memories/:id` |
| Miniatura (carga rápida) | `GET /api/assets/:id/thumbnail?size=thumbnail` |
| Vista previa (rejilla y visor) | `GET /api/assets/:id/thumbnail?size=preview` |
| Imagen a tamaño original | `GET /api/assets/:id/thumbnail?size=fullsize` |
| Vídeo | `GET /api/assets/:id/video/playback` |

La búsqueda usa los campos planos `page`, `size` y `order`, además de `isFavorite`, `type`, `query`, `personIds` y `city`/`country` para Favoritos, Vídeos, Buscar y las colecciones de Explorar. Son los más estables entre versiones: siguen presentes en servidores actuales aunque estén marcados como obsoletos. La respuesta se normaliza desde `{ assets: { items, count, nextPage, nextCursor } }`. Si un servidor antiguo ignora los filtros, `filterAssetPage` aplica `isFavorite`/`type` en el cliente y la paginación continúa hasta agotar la biblioteca; si rechaza `query`, `fetchSearchPage` cae a un filtrado local sobre la cronología cargada.

Las secciones de Explorar cargan en paralelo y de forma independiente: si un endpoint no existe en la versión del servidor (`400`/`404`), solo esa sección muestra una nota y las demás siguen funcionando. `filterPlaceAssets` comprueba `exifInfo.city`/`country` cuando la respuesta no viene filtrada por el servidor.

Para los álbumes se intenta primero `albumIds: [id]` y, si el servidor responde `400`/`422`, se reintenta con `albumId: id`. En versiones antiguas, el detalle del álbum ya incluye `assets`, y se usa directamente sin paginar.

## Paginación

- Tamaño de página: 100 elementos.
- Se piden más páginas al acercar el foco al final de la rejilla.
- El visor también puede pedir más páginas al llegar al último elemento (`onNeedMore`).
- `addUnique` evita duplicados por `id` si el servidor cambia entre páginas.

## Foco y teclas

`focus.js` mantiene dos zonas: `nav` (barra lateral) y `content` (cronología justificada, rejilla de álbumes o lista de ajustes). En la cronología, las filas tienen alturas distintas y se navega por el índice `rows` calculado en `views.js`: ↑ ↓ elige el elemento más cercano en horizontal de la fila siguiente, y ← en el primer elemento entra en la navegación. El foco se refleja con la clase `.focused`, no con el foco nativo del navegador, para controlar el aspecto en la TV.

El desplazamiento vertical del contenido no usa `scrollIntoView` (Chromium 63 ignora sus opciones y coloca el elemento enfocado arriba, haciendo desaparecer filas): `ensureContentVisible` ajusta `scrollTop` solo lo justo para que la fila enfocada quede visible, de modo que las filas ya en pantalla se mantienen hasta que la nueva fila no cabe.

La tecla **Info** (código 457, también 73 en algunos mandos) abre el índice lateral de años, gestionado en `app.js`: ↑ ↓ selecciona año, OK desplaza a la primera foto de ese año y Atrás devuelve el foco a la cronología.

Códigos de tecla relevantes:

- flechas: 37–40
- OK: 13
- Atrás: 10009 (y 461 en algunos entornos)
- Salir: 10182
- Reproducir/pausar: 415, 179, 10252
- Detener: 413
- Avance/retroceso: 417 / 412
- Canal +/−: 427 / 428 (saltar de elemento en el visor)
- AvPág/RePág: 34 / 33 (equivalente a Canal +/− en el visor)
- IME de Samsung: Done 65376, Cancel 65385, composición 229

`keydown` se captura en `document`; los códigos usados se `preventDefault()` para que el navegador de la TV no desplace la página. Con el `<input>` nativo abierto **no** se llama a `preventDefault()`, porque Samsung lo desaconseja para no romper la escritura del IME.

## Visor

- Fotos: carga rápida con `preview` y mejora progresiva a `fullsize` (tamaño original codificado para web, con vuelta a `preview` si el servidor no lo ofrece). Al abrir una foto no arranca la presentación: OK la inicia o la pausa.
- Vídeos: `<video>` con `video/playback`; se envían `Range` al servidor para permitir la búsqueda.
- Presentación: temporizador con barra de progreso; se pausa al abrir el teclado o al cerrar el visor.
- Precarga: se crean objetos `Image` para las fotos contiguas.
- Errores: se muestran en el visor y OK reintenta.

## Persistencia

Se guarda en `localStorage`:

- `immichtv.connection.v1`: URL, modo, token, tipo de token, correo, nombre, id de usuario y versión del servidor.
- `immichtv.preferences.v1`: intervalo de presentación, si debe iniciarse automáticamente (No por defecto) y tipo de teclado.

No se guarda la contraseña. «Cerrar sesión» borra la conexión y vuelve a la pantalla inicial.

## Decisiones de compatibilidad

- Sin módulos ES ni `import`/`export`.
- Sin optional chaining, nullish coalescing, `AbortController` ni `gap` de CSS.
- XHR en lugar de `fetch` para controlar timeouts en Tizen.
- `IntersectionObserver` con degradación a carga directa si no existe.
- Rejillas y cronología justificada con flexbox y tamaños calculados en JS a partir de `width`/`height`, sin depender de CSS Grid (Tizen 3.0 no lo soporta y mostraba una foto por fila). Las fechas se agrupan por día y mes usando `localDateTime` sin conversión de zona horaria.
- Mejora progresiva de calidad: `thumbnail` → `preview` en la rejilla y `preview` → `fullsize` en el visor.
- Variables CSS y márgenes en lugar de `gap`, compatibles con Chromium 63.
- Sin dependencias de npm: el empaquetado y el servidor de desarrollo usan solo módulos de Node.

## Empaquetado

`scripts/package.mjs` escribe un ZIP válido (cabeceras locales, directorio central y EOCD) con compresión deflate de Node. Incluye `config.xml`, `index.html`, `icon.png`, `css/` y `js/`. Con `--sign` copia los archivos a un directorio temporal y delega en `tizen package`, que añade las firmas del perfil.

`scripts/check.mjs` comprueba la sintaxis con `node --check`, valida el manifiesto, el tamaño del icono y que las referencias de `index.html` existan.

## Ideas para ampliar

- Búsqueda avanzada con filtros por tipo, fecha o persona.
- Mapa interactivo de lugares.
- Precarga de vídeos y selección de calidad.
- Caché de miniaturas en IndexedDB.
- Modo ambiental con reloj y fotos.
- Descarga del original para fotos panorámicas.
