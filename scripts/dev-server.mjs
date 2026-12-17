/*
 * Local development server with a same-origin CORS proxy.
 *
 *   npm run dev
 *   open http://localhost:5173
 *
 * The Immich server URL to type in the app can use the proxy, which makes the
 * requests same-origin and avoids CORS while testing on a computer:
 *
 *   http://localhost:5173/__proxy/http://192.168.1.10:2283
 *
 * The proxy forwards any method, query string, Range requests and auth
 * headers, and adds permissive CORS headers. It is a development tool only:
 * never expose it to the internet.
 */
import http from "node:http";
import https from "node:https";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 5173);
const host = process.env.HOST || "127.0.0.1";
const proxyPrefix = "/__proxy/";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8"
};

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade"
]);

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD",
  "access-control-allow-headers": "Authorization, Content-Type, x-api-key, Range, If-Range",
  "access-control-expose-headers": "Content-Length, Content-Range, Accept-Ranges, Content-Type",
  "access-control-max-age": "86400"
};

function send(res, status, message, extra) {
  const body = Buffer.from(message + "\n", "utf8");
  res.writeHead(
    status,
    Object.assign(
      {
        "content-type": "text/plain; charset=utf-8",
        "content-length": body.length,
        "cache-control": "no-store"
      },
      extra || {}
    )
  );
  res.end(body);
}

async function serveStatic(req, res, rawPath) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    send(res, 405, "Método no permitido", { allow: "GET, HEAD" });
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(rawPath.split("?")[0]);
  } catch (error) {
    send(res, 400, "Ruta no válida");
    return;
  }

  if (pathname === "/") pathname = "/index.html";
  const filePath = resolve(root, "." + pathname);
  const rootPrefix = root.toLowerCase() + sep;
  if (filePath.toLowerCase() !== root.toLowerCase() && !filePath.toLowerCase().startsWith(rootPrefix)) {
    send(res, 403, "Acceso denegado");
    return;
  }

  let info;
  let target = filePath;
  try {
    info = await stat(filePath);
    if (info.isDirectory()) {
      target = resolve(filePath, "index.html");
      info = await stat(target);
    }
  } catch (error) {
    send(res, 404, "No encontrado");
    return;
  }

  const type = MIME[extname(target).toLowerCase()] || "application/octet-stream";
  res.writeHead(200, {
    "content-type": type,
    "content-length": info.size,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(target).pipe(res);
}

function proxyRequest(req, res, targetUrl) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  let target;
  try {
    target = new URL(targetUrl);
  } catch (error) {
    send(res, 400, "URL de destino no válida: " + targetUrl);
    return;
  }

  if (target.protocol !== "http:" && target.protocol !== "https:") {
    send(res, 400, "Solo se permiten destinos http:// o https://");
    return;
  }

  const headers = {};
  for (const name of Object.keys(req.headers)) {
    if (HOP_BY_HOP.has(name) || name === "host" || name === "origin" || name === "referer" || name === "cookie") {
      continue;
    }
    headers[name] = req.headers[name];
  }
  headers.host = target.host;

  const transport = target.protocol === "https:" ? https : http;
  const upstream = transport.request(
    {
      protocol: target.protocol,
      hostname: target.hostname.replace(/^\[|\]$/g, ""),
      port: target.port || undefined,
      path: target.pathname + target.search,
      method: req.method,
      headers,
      timeout: 120000
    },
    function (upstreamRes) {
      const outHeaders = {};
      for (const name of Object.keys(upstreamRes.headers)) {
        if (!HOP_BY_HOP.has(name)) outHeaders[name] = upstreamRes.headers[name];
      }
      Object.assign(outHeaders, CORS_HEADERS);

      if (outHeaders.location) {
        const location = String(outHeaders.location);
        if (location.indexOf(target.origin) === 0) {
          outHeaders.location = proxyPrefix + location;
        }
      }

      res.writeHead(upstreamRes.statusCode || 502, outHeaders);
      upstreamRes.pipe(res);
    }
  );

  upstream.on("timeout", function () {
    upstream.destroy(new Error("El servidor de destino no respondió a tiempo."));
  });

  upstream.on("error", function (error) {
    if (res.headersSent) {
      res.destroy(error);
      return;
    }
    send(res, 502, "No se pudo contactar con " + target.origin + ": " + error.message);
  });

  req.on("aborted", function () {
    upstream.destroy();
  });

  req.pipe(upstream);
}

const server = http.createServer(function (req, res) {
  const url = req.url || "/";
  if (url.indexOf(proxyPrefix) === 0) {
    let target;
    try {
      target = decodeURIComponent(url.slice(proxyPrefix.length));
    } catch (error) {
      send(res, 400, "URL de destino no válida");
      return;
    }
    proxyRequest(req, res, target);
    return;
  }
  serveStatic(req, res, url).catch(function (error) {
    send(res, 500, "Error interno: " + error.message);
  });
});

server.listen(port, host, function () {
  console.log("");
  console.log("Immich TV - servidor de desarrollo");
  console.log("  App:    http://localhost:" + port);
  console.log("  CORS:   http://localhost:" + port + "/__proxy/http://192.168.1.10:2283");
  console.log("  Escucha en " + host + ":" + port);
  console.log("");
  console.log("El proxy /__proxy/ es solo para desarrollo. No lo expongas a internet.");
  console.log("");
});
