# CORS en Immich

La app hace peticiones a la API de Immich desde el navegador del televisor con cabeceras `Authorization` o `x-api-key`. Eso obliga al navegador a pedir permiso al servidor mediante CORS. **Immich solo activa CORS en desarrollo**, así que una instalación de producción normalmente rechazará las peticiones de la TV hasta que un proxy inverso añada las cabeceras.

Los síntomas típicos son:

- «No se pudo conectar con el servidor» al pulsar Conectar.
- La TV muestra la pantalla de conexión aunque el servidor funcione en el móvil.
- El log del navegador muestra `blocked by CORS policy` o `No 'Access-Control-Allow-Origin' header`.

## Qué cabeceras hacen falta

```http
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, POST, OPTIONS
Access-Control-Allow-Headers: Authorization, Content-Type, x-api-key, Range, If-Range
Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges
```

`Range` e `If-Range` son necesarios para que el visor pueda buscar dentro de los vídeos. `Content-Range` y `Accept-Ranges` permiten al reproductor conocer el tamaño y la posición.

El cliente no usa cookies, así que `Access-Control-Allow-Origin: *` es compatible con `Authorization`. Si quieres restringirlo, ten en cuenta que una app Tizen empaquetada puede enviar `Origin: null`; en ese caso el servidor tendría que responder `Access-Control-Allow-Origin: null`, no `*`. Por su sencillez, la mayoría de instalaciones domésticas usan `*` y protegen Immich con autenticación y una red de confianza.

## nginx

Añade estas cabeceras al `location` que ya reenvía a Immich. El ejemplo asume que Immich escucha en `immich-server:2283`.

```nginx
server {
    listen 443 ssl http2;
    server_name fotos.example.com;

    location / {
        # Responder al preflight sin llegar a Immich.
        if ($request_method = OPTIONS) {
            return 204;
        }

        proxy_pass http://immich-server:2283;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Range $http_range;
        proxy_set_header If-Range $http_if_range;

        # Vídeos grandes: evita que nginx acumule la respuesta.
        proxy_buffering off;
        client_max_body_size 0;

        add_header Access-Control-Allow-Origin "*" always;
        add_header Access-Control-Allow-Methods "GET, POST, OPTIONS" always;
        add_header Access-Control-Allow-Headers "Authorization, Content-Type, x-api-key, Range, If-Range" always;
        add_header Access-Control-Expose-Headers "Content-Length, Content-Range, Accept-Ranges" always;
        add_header Access-Control-Max-Age "86400" always;
    }
}
```

Si tu configuración ya tiene otros `add_header` en ese `location`, nginx sustituye los heredados: inclúyelos todos en el mismo bloque.

Comprueba la configuración y recarga:

```sh
sudo nginx -t && sudo systemctl reload nginx
```

## Caddy

```caddyfile
fotos.example.com {
    @preflight method OPTIONS
    respond @preflight 204

    header {
        Access-Control-Allow-Origin "*"
        Access-Control-Allow-Methods "GET, POST, OPTIONS"
        Access-Control-Allow-Headers "Authorization, Content-Type, x-api-key, Range, If-Range"
        Access-Control-Expose-Headers "Content-Length, Content-Range, Accept-Ranges"
        Access-Control-Max-Age "86400"
    }

    reverse_proxy 192.168.1.10:2283
}
```

## Traefik

Con el proveedor Docker, añade un middleware al servicio de Immich:

```yaml
labels:
  - "traefik.http.middlewares.immich-cors.headers.accessControlAllowOriginList=*"
  - "traefik.http.middlewares.immich-cors.headers.accessControlAllowMethods=GET,POST,OPTIONS"
  - "traefik.http.middlewares.immich-cors.headers.accessControlAllowHeaders=Authorization,Content-Type,x-api-key,Range,If-Range"
  - "traefik.http.middlewares.immich-cors.headers.accessControlExposeHeaders=Content-Length,Content-Range,Accept-Ranges"
  - "traefik.http.middlewares.immich-cors.headers.accessControlMaxAge=86400"
  - "traefik.http.middlewares.immich-cors.headers.addVaryHeader=true"
  - "traefik.http.routers.immich.middlewares=immich-cors@docker"
```

## Probar que funciona

Sustituye la URL y el origen por los tuyos. Un preflight correcto devuelve `204` o `200` con las cabeceras CORS:

```sh
curl -i -X OPTIONS https://fotos.example.com/api/users/me \
  -H "Origin: http://localhost:5173" \
  -H "Access-Control-Request-Method: GET" \
  -H "Access-Control-Request-Headers: authorization,x-api-key"
```

También puedes probar una petición real:

```sh
curl -i https://fotos.example.com/api/server/ping \
  -H "Origin: http://localhost:5173"
```

Si el preflight funciona pero las imágenes no cargan, revisa que el proxy no esté eliminando la cadena de consulta (`?apiKey=…` o `?sessionKey=…`). Si los vídeos no permiten avanzar, revisa `Range`, `If-Range` y `Accept-Ranges`.

## Proxy de desarrollo incluido

`npm run dev` levanta un servidor en `http://localhost:5173` con un proxy same-origin:

```text
http://localhost:5173/__proxy/http://192.168.1.10:2283
```

Ese proxy añade las cabeceras CORS y reenvía `Range`, pero **no es una solución de producción**: requiere un ordenador encendido, no tiene autenticación propia y acepta cualquier destino. Úsalo solo para desarrollo. Para la TV, configura CORS en Immich o en tu proxy inverso.

## Alternativa: HTTPS y certificados

CORS y TLS son cosas distintas. Aunque las cabeceras sean correctas, el televisor rechazará un certificado HTTPS autofirmado. Usa un certificado de una autoridad pública (por ejemplo, Let's Encrypt) o accede por `http://` dentro de la red local. Evita exponer Immich directamente a internet sin autenticación y mantén el servidor actualizado.
