# Immich TV para Samsung Tizen

Cliente **no oficial** de [Immich](https://immich.app/) para televisores Samsung con Tizen. Muestra tu fototeca y tus álbumes a pantalla completa, con presentación automática y reproducción de vídeos, todo manejado con el mando a distancia.

> Este proyecto no está afiliado ni respaldado por Immich, FUTO ni Samsung. Es un cliente de solo lectura: no sube, edita ni borra nada en tu servidor.

## Características

- Inicio de sesión con correo y contraseña de Immich, o con una clave API.
- Teclado nativo del televisor para escribir la dirección del servidor y las credenciales (con teclado integrado de respaldo).
- Cronología paginada inspirada en la web de Immich: filas justificadas que conservan la proporción de cada foto, separadores de día y de mes, e índice lateral de años con salto rápido; miniaturas que se refinan a vista previa nítida.
- Secciones **Fotos**, **Favoritos**, **Vídeos** y **Álbumes**, con tarjetas de álbum cuadradas y portada nítida, igual que en la web.
- **Explorar**: personas (con avatar circular), lugares agrupados por ciudad y país, recuerdos y «Añadidas recientemente», con acceso a las fotos de cada persona, lugar o recuerdo.
- **Buscar**: cuadro de búsqueda con el teclado del televisor para encontrar fotos, vídeos y álbumes mediante la API de Immich (`POST /api/search/metadata`).
- Vista de cada álbum y de cada colección explorada con la misma cronología justificada y salto por años.
- Sección **Acerca de** con los créditos (*Rafael Culebras & Vera Technology, 2026*), el logotipo de Vera Technology y la versión de la aplicación.
- Visor a pantalla completa con fotos en alta calidad (mejora progresiva a tamaño original) y vídeos.
- Al abrir una foto se queda quieta, como en la web de Immich; OK inicia o pausa la presentación automática (intervalo configurable de 5–60 s).
- Precarga de las fotos contiguas para cambiar rápido.
- Controles de vídeo con el mando: pausa, avance/retroceso de 10 s y 60 s.
- Interfaz en español, pensada para 1920×1080 y para navegar solo con flechas, OK y Atrás.
- Sesión y preferencias guardadas en el televisor.
- Sin dependencias ni paso de compilación; diseñada para el motor Chromium 63 de Tizen 5.0 (el manifiesto admite desde Tizen 3.0, con posibles limitaciones visuales en modelos antiguos).

## Requisitos

- Televisor Samsung con Tizen 5.0 o superior (recomendado). El manifiesto declara `required_version="3.0"`, pero en Tizen 3.0/4.0 pueden faltar funciones CSS modernas y el rendimiento puede ser menor.
- Un servidor Immich accesible desde el televisor.
- **CORS habilitado en el servidor Immich** (o un proxy inverso que lo añada). Immich solo activa CORS en desarrollo; sin esto, el televisor no podrá leer la API. Consulta [docs/CORS.md](docs/CORS.md).
- Para instalar la app: Tizen Studio con las extensiones de TV y un perfil de certificado, o una herramienta comunitaria como Apps2Samsung. Consulta [docs/TIZEN.md](docs/TIZEN.md).

El cliente usa la API pública de Immich y evita depender de una versión concreta: la cronología y la búsqueda usan `POST /api/search/metadata` con los campos `page`/`size` (compatibles con servidores antiguos y todavía aceptados por los actuales), los álbumes prueban primero `albumIds` y después `albumId`, y Explorar consulta `GET /api/people`, `GET /api/map/assets` y `GET /api/memories` (si alguna sección no existe en tu versión de Immich, se indica en pantalla sin afectar a las demás).

## Inicio rápido en el ordenador

Necesitas Node.js 18 o superior. No hay dependencias que instalar.

```sh
npm run check     # sintaxis, config.xml, icono y referencias
npm run dev       # http://localhost:5173
```

Abre `http://localhost:5173` en Chrome, Edge o Firefox y usa el teclado (flechas, Enter, Escape) o el ratón.

En el ordenador puedes evitar CORS durante el desarrollo usando el proxy del servidor de desarrollo. En la pantalla de conexión escribe una dirección como:

```text
http://localhost:5173/__proxy/http://192.168.1.10:2283
```

Sustituye `192.168.1.10:2283` por tu Immich. El proxy es **solo para desarrollo**: reenvía cualquier petición y añade cabeceras CORS permisivas. No lo publiques en internet. Para probarlo desde la propia TV, arranca con `HOST=0.0.0.0` (PowerShell: `$env:HOST="0.0.0.0"; npm run dev`) y usa la IP del ordenador; aun así, lo recomendable es configurar CORS en Immich y no depender de un PC encendido.

## Conectar el televisor

1. Instala la app (ver [docs/TIZEN.md](docs/TIZEN.md)).
2. En la pantalla inicial escribe la dirección del servidor, por ejemplo `http://192.168.1.10:2283` o `https://fotos.example.com`.
3. Elige **Cuenta** para correo y contraseña, o **Clave API** para pegar una clave.
4. Pulsa **Conectar**. La sesión se guarda en el televisor; al volver a abrir la app se restaura automáticamente.

### Permisos de la clave API

Si prefieres una clave API, créala en **Immich → Ajustes → Claves API**. El cliente solo lee datos, así que basta con estos permisos:

| Permiso | Para qué |
| --- | --- |
| `asset.read` | Cronología, búsquedas y datos de los elementos |
| `asset.view` | Miniaturas, vistas previas y reproducción de vídeo |
| `asset.download` | Imagen a tamaño original en el visor (opcional: sin él se usa la vista previa) |
| `album.read` | Lista y detalle de álbumes |
| `person.read` | Sección Personas (`GET /api/people`) |
| `map.read` | Sección Lugares (`GET /api/map/assets`) |
| `memory.read` | Sección Recuerdos (`GET /api/memories`) |
| `user.read` | Comprobar la sesión con `GET /api/users/me` |

Una clave con menos permisos conecta igualmente, pero las secciones que falten mostrarán un error de permisos. La sesión por correo y contraseña no necesita configurar permisos.

## Controles

| Pantalla | Mando |
| --- | --- |
| Navegación | Flechas para moverse, OK para entrar, Atrás para volver |
| Cronología | Flechas se mueven entre filas de distinta altura, OK abre el visor; ← en la primera columna abre el menú; **Info** abre el índice de años (↑ ↓ elegir año, OK saltar, Atrás volver) |
| Explorar y Buscar | Flechas recorren las tarjetas y la barra de búsqueda; **OK** en la barra abre el teclado del televisor para escribir la consulta; OK en una tarjeta abre sus fotos, álbum o colección; Atrás vuelve |
| Visor de fotos | ← → cambia de foto (como en la web), OK inicia/pausa la presentación, Atrás vuelve a la cuadrícula |
| Visor de vídeo | ← → ±10 s, ↑ ↓ ±60 s, OK pausa, CH+ / CH− (o AvPág/RePág) salta de elemento, Atrás sale |
| Ajustes | OK cambia el intervalo, el inicio automático o el tipo de teclado; Atrás vuelve |
| Global | Salir (Exit) pide confirmación |

En el navegador también funcionan las teclas equivalentes: flechas, Enter y Escape/Retroceso.

Al editar la dirección del servidor, el correo, la contraseña o la clave API se abre el **teclado nativo del televisor Samsung** (un `<input>` real enfocado al pulsar OK). Si en algún modelo el teclado de la TV no aparece o no confirma bien, ve a **Ajustes → Teclado en pantalla** y cambia a **Integrado** para usar el teclado propio de la app.

## Versión y actualizaciones

La versión actual es **1.2.4** y su fuente de verdad es `config.xml`:

```xml
<widget ... version="1.2.4" ...>
```

Es el valor que ve Tizen y el que lee `scripts/package.mjs` para nombrar los paquetes (`dist/immich-tv-1.2.4.wgt` y `dist/immich-tv-1.2.4-signed.wgt`). Está repetido en otros ficheros, que conviene mantener sincronizados al subir de versión:

| Fichero | Valor | Para qué |
| --- | --- | --- |
| `config.xml` | `version="1.2.4"` | **Oficial**: manifiesto y nombre del `.wgt` |
| `package.json` | `"version": "1.2.4"` | `npm run check` comprueba que coincida con `config.xml` |
| `js/config.js` | `TV.APP_VERSION = '1.2.4'` | Constante interna de la app |
| `index.html` | `<span class="nav-version">v1.2.4</span>` | Etiqueta corta visible en el menú lateral |
| `README.md`, `docs/TIZEN.md` | nombres de `.wgt` en los ejemplos | Documentación |

`required_version="3.0"` de `config.xml` **no** es la versión de la app, sino la versión mínima de Tizen declarada en el manifiesto.

Para publicar una versión nueva: cambia la versión en `config.xml` y `package.json` (y, si quieres que cuadre, en `js/config.js` y `index.html`), ejecuta `npm run check`, genera y firma el `.wgt` con el **mismo identificador** (`immichtv01.ImmichTV`) y **el mismo certificado de autor**, e instala con `tizen install` **sin desinstalar antes**. Así Tizen reemplaza la app conservando el `localStorage` (dirección del servidor, sesión y preferencias); si desinstalas o cambias de certificado, se borran los datos y hay que volver a conectar la TV.

## Empaquetar e instalar

Genera un `.wgt` sin firmar (es un ZIP estándar):

```sh
npm run package
# dist/immich-tv-1.2.4.wgt
```

Para instalarlo en un televisor hay que firmarlo con un certificado que incluya el DUID de ese televisor. Con un perfil ya creado en Tizen Studio:

```sh
npm run package -- --sign --profile NOMBRE_DEL_PERFIL
# dist/immich-tv-1.2.4-signed.wgt
```

El script busca Tizen CLI en `~/tizen-studio/tools/ide/bin/tizen`; puedes indicar otra ruta con `TIZEN_CLI` y el perfil con `TIZEN_CERT_PROFILE`. El proceso completo (modo desarrollador, SDB, certificados y `tizen install`) está en [docs/TIZEN.md](docs/TIZEN.md).

## Documentación

- [docs/CORS.md](docs/CORS.md): por qué hace falta, ejemplos para nginx, Caddy y Traefik, y cómo comprobarlo.
- [docs/TIZEN.md](docs/TIZEN.md): crear el certificado, firmar, activar el modo desarrollador e instalar en la TV.
- [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md): cómo está organizado el código y qué APIs de Immich usa.

## Estructura del proyecto

```text
index.html              Esqueleto de las pantallas y el visor
css/app.css             Estilos para TV (1920×1080)
js/config.js            Ajustes, almacenamiento y utilidades
js/api.js               Cliente REST de Immich y URLs de medios
js/focus.js             Navegación por zonas con el mando
js/native-input.js      Entrada nativa del IME de Samsung
js/keyboard.js          Teclado integrado de respaldo
js/views.js             Pantallas de conexión, rejillas, álbumes y ajustes
js/viewer.js            Visor de fotos/vídeos y presentación
js/app.js               Arranque, sesión, navegación y teclas
scripts/dev-server.mjs  Servidor estático + proxy CORS de desarrollo
scripts/package.mjs     Empaquetador .wgt sin dependencias
scripts/check.mjs       Comprobaciones básicas
scripts/make-icon.mjs   Genera icon.png (512×512)
config.xml              Manifiesto Tizen
icon.png                Icono de la app
```

## Limitaciones conocidas

- Solo lectura: no hay subida, borrado, edición, búsqueda por texto ni personas.
- No hay caché offline: si el servidor no está disponible, la app no muestra contenido.
- La reproducción de vídeo depende de los códecs del televisor. Immich sirve el vídeo en un formato compatible con navegadores; algunos formatos antiguos pueden no reproducirse en modelos concretos.
- El visor usa la vista previa de Immich (apta para 1080p) en lugar del original, para evitar HEIC y ahorrar ancho de banda.
- La clave o el token se guardan en `localStorage` del televisor y viajan en la URL de las imágenes y vídeos, porque las etiquetas `<img>`/`<video>` no permiten cabeceras personalizadas. Usa una red y un servidor de confianza.
- Los televisores OLED pueden activar su propio salvapantallas durante una presentación larga. La app intenta mantener la pantalla encendida con la API de energía de Tizen, pero no todos los modelos la respetan.

## Seguridad y privacidad

- La app no envía datos a ningún sitio salvo al servidor Immich configurado.
- No se guarda la contraseña, solo el token de sesión o la clave API.
- En el README de CORS se explica cómo limitar el origen; ten en cuenta que una app Tizen empaquetada puede enviar `Origin: null`, así que muchas instalaciones usan `Access-Control-Allow-Origin: *`. No publiques tu Immich sin autenticación.
- Usa HTTPS con un certificado de confianza si accedes fuera de la red local. Los televisores no aceptan certificados autofirmados.

## Desarrollo

```sh
npm run check      # node --check + manifiesto + icono + referencias
npm run icon       # regenera icon.png
npm run dev        # servidor de desarrollo
npm run package    # .wgt sin firmar
npm run package:sign
```

El código es JavaScript clásico (sin módulos ES) y se carga con etiquetas `<script>`, para que funcione en Chromium 63. No usa `AbortController`, optional chaining, nullish coalescing ni `gap` de CSS.

## Licencia

MIT. Consulta [LICENSE](LICENSE).

Immich forma parte de FUTO desde 2024 (FUTO es una organización que financia y desarrolla software libre para devolver el control de la tecnología a sus usuarios); este cliente solo consume su API pública y no está afiliado a Immich, FUTO ni Samsung.
