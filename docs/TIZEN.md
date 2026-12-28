# Instalar Immich TV en un televisor Samsung

La app es un Tizen Web Application estático. El paquete final es un archivo `.wgt`, que no es más que un ZIP con `config.xml`, `index.html`, `icon.png`, `css/` y `js/`.

En un televisor normal, el `.wgt` debe estar firmado con un certificado de distribuidor de Samsung que incluya el DUID de ese televisor. Un paquete sin firmar solo sirve para inspeccionarlo, para el emulador o para herramientas comunitarias que lo firmen durante la instalación.

## 1. Requisitos

- Televisor Samsung con Tizen 5.0 o superior (recomendado). El manifiesto declara `required_version="3.0"` para permitir modelos anteriores, pero la interfaz está diseñada para el motor de Tizen 5.0.
- Tizen Studio con el **TV Extension** instalado, en un ordenador en la misma red que la TV.
- Java y las herramientas de Tizen Studio (`tizen`, `sdb`) disponibles.
- Una cuenta Samsung para crear el certificado de distribuidor.
- El DUID del televisor. Aparece en **Menú → Soporte → Contactar con Samsung**, o Certificate Manager puede leerlo de una TV conectada.

## 2. Generar el paquete

Desde la raíz del proyecto:

```sh
npm run check
npm run package
```

Se crea `dist/immich-tv-1.2.0.wgt`. Para ver su contenido:

```sh
unzip -l dist/immich-tv-1.2.0.wgt
```

## 3. Crear el perfil de certificado

La forma más sencilla es la interfaz de Tizen Studio:

1. Abre **Certificate Manager** (Tools → Certificate Manager).
2. Crea un certificado **Samsung**.
3. Indica un alias y una contraseña, y elige dónde guardar el autor.
4. Inicia sesión con tu cuenta Samsung.
5. Añade el DUID de tu televisor al certificado de distribuidor. Certificate Manager puede leerlo si la TV está conectada por SDB.
6. Anota el nombre del perfil.

Después puedes firmar con ese perfil desde el propio Tizen Studio o con el script del proyecto.

### Firmar con el script incluido

```sh
npm run package -- --sign --profile NOMBRE_DEL_PERFIL
```

El script usa `~/tizen-studio/tools/ide/bin/tizen` por defecto. Si Tizen Studio está en otra ruta:

```powershell
# PowerShell
$env:TIZEN_CLI="C:\ruta\a\tizen-studio\tools\ide\bin\tizen.bat"
$env:TIZEN_CERT_PROFILE="NOMBRE_DEL_PERFIL"
npm run package -- --sign
```

```sh
# macOS / Linux
TIZEN_CLI="$HOME/tizen-studio/tools/ide/bin/tizen" \
TIZEN_CERT_PROFILE="NOMBRE_DEL_PERFIL" \
npm run package -- --sign
```

El resultado es `dist/immich-tv-1.2.0-signed.wgt`.

### Firmar manualmente

Si prefieres usar Tizen Studio o el comando directamente:

```sh
mkdir -p .tizen/package
cd .tizen/package
unzip -o ../../dist/immich-tv-1.2.0.wgt
tizen package -t wgt -s NOMBRE_DEL_PERFIL -- .
```

Tizen genera un `.wgt` firmado en el directorio actual. El nombre puede variar; usa el archivo que aparezca.

## 4. Activar el modo desarrollador en la TV

1. En la TV, abre **Apps**.
2. Con el mando numérico, escribe `1 2 3 4 5`.
3. Activa **Developer mode**.
4. Introduce la **IP del ordenador** desde el que vas a instalar (no la IP de la TV).
5. Acepta y reinicia la TV.

El modo desarrollador puede quedarse activado; no afecta al uso normal.

## 5. Conectar por SDB

En el ordenador:

```sh
# La ruta habitual de sdb en Tizen Studio:
#   Windows: %USERPROFILE%\tizen-studio\tools\sdb.exe
#   macOS/Linux: ~/tizen-studio/tools/sdb

sdb connect <IP_DE_LA_TV>:26101
sdb devices
```

La salida muestra una línea parecida a:

```text
192.168.1.50:26101    device    QE55Q950RBTXXU
```

Usa el **nombre del target** (`QE55Q950RBTXXU`), no la IP, en los comandos de Tizen CLI.

Si la conexión se queda colgada:

```sh
sdb kill-server
sdb start-server
sdb connect <IP_DE_LA_TV>:26101
sdb devices
```

## 6. Instalar y ejecutar

Con el paquete firmado en `dist/`:

```sh
cd dist
tizen install-permit -t <TARGET>
tizen install -t <TARGET> --name immich-tv-1.2.0-signed.wgt -- .
tizen run -t <TARGET> -p immichtv01.ImmichTV
```

`install-permit` solo suele hacer falta la primera vez o si la TV ha cambiado de certificado. Si tu versión de Tizen CLI no acepta `-t`, usa `-s <serial>` con el valor que muestra `sdb devices`.

Para actualizar, genera y firma una versión nueva con el mismo `id` (`immichtv01.ImmichTV`) y **el mismo certificado de autor**, y vuelve a ejecutar `tizen install` **sin desinstalar antes**: Tizen reemplaza la app en el sitio y conserva el `localStorage` (servidor, token de sesión, correo y preferencias). Si desinstalas la app antes o cambias de certificado de autor, los datos se borran y hay que volver a conectar la TV.

Para desinstalar:

```sh
tizen uninstall -t <TARGET> -p immichtv01.ImmichTV
```

## 7. Alternativa: Apps2Samsung

[Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) es una herramienta comunitaria que firma e instala paquetes en televisores Samsung. No forma parte de este proyecto. Puede resultar más cómoda si no quieres instalar Tizen Studio, pero requiere una cuenta Samsung y sigue siendo software de terceros. Usa el `.wgt` sin firmar de `dist/` solo si la herramienta lo firma para tu propia TV; no publiques paquetes firmados con tu certificado, porque contienen tu correo y los DUID de tus televisores.

## 8. Problemas frecuentes

| Síntoma | Causa probable |
| --- | --- |
| `There is no ... target` | Usa el nombre del target que muestra `sdb devices`, no la IP |
| `install` falla con error de certificado | El perfil no incluye el DUID de esa TV, o el paquete está sin firmar |
| La app instala pero no conecta | CORS no configurado, IP incorrecta o TV en otra red (ver [CORS.md](CORS.md)) |
| Error de certificado HTTPS | La TV no confía en un certificado autofirmado; usa uno público o HTTP local |
| La app se cierra al pulsar Atrás | Es el comportamiento esperado en la pantalla principal: pide confirmación antes de salir |
| Los vídeos no se reproducen | Códec no soportado por el modelo; prueba otro vídeo o revisa la vista previa |

### Ver la consola de la TV

Con la TV en modo desarrollador puedes abrir el inspector web desde Tizen Studio (**Tools → Web Inspector**) o desde Chrome en `chrome://inspect` si la TV expone el depurador. Los errores de CORS aparecen en la consola como `blocked by CORS policy`.

## 9. Notas sobre el manifiesto

`config.xml` declara:

- perfil `tv-samsung` y `required_version="3.0"`;
- privilegios de internet, entrada de TV (`tv.inputdevice`) y energía (`power`);
- `<access origin="*" subdomains="true">` para permitir la conexión a cualquier servidor Immich;
- soporte de puntero desactivado, porque la app se maneja con el mando.

El identificador de la app es `immichtv01.ImmichTV` (paquete `immichtv01`, de 10 caracteres, requerido por algunos firmwares Samsung). Si lo cambias, actualiza también los comandos `tizen run`/`tizen uninstall` y el `id`/`package` de `config.xml` y `tizen:application` a la vez.
