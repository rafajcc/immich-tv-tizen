/*
 * Lightweight sanity checks: JavaScript syntax, Tizen manifest basics and
 * local asset references. Run with: npm run check
 */
import { readFile, stat } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readdir } from "node:fs/promises";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];

async function walk(dir, extensions) {
  const found = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) continue;
      found.push(...(await walk(full, extensions)));
    } else if (extensions.has(extname(entry.name).toLowerCase())) {
      found.push(full);
    }
  }
  return found;
}

const scripts = (await walk(join(root, "js"), new Set([".js"]))).concat(
  await walk(join(root, "scripts"), new Set([".mjs", ".js"]))
);

for (const file of scripts) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) {
    problems.push("Sintaxis en " + relative(root, file) + ":\n" + (result.stderr || result.stdout));
  }
}

const config = await readFile(resolve(root, "config.xml"), "utf8");
for (const required of [
  '<tizen:profile name="tv-samsung"',
  'http://tizen.org/privilege/internet',
  'http://tizen.org/privilege/tv.inputdevice',
  '<content src="index.html"',
  '<access origin="*" subdomains="true"'
]) {
  if (config.indexOf(required) === -1) problems.push("config.xml no contiene: " + required);
}
if (!/<widget[^>]*\sversion="\d+\.\d+\.\d+"/.test(config)) {
  problems.push("config.xml no tiene una versión x.y.z.");
}

const html = await readFile(resolve(root, "index.html"), "utf8");
const references = [];
const scriptPattern = /<script[^>]+src="([^"]+)"/g;
const linkPattern = /<link[^>]+href="([^"]+)"/g;
let match;
while ((match = scriptPattern.exec(html))) references.push(match[1]);
while ((match = linkPattern.exec(html))) references.push(match[1]);
for (const reference of references) {
  if (/^https?:/i.test(reference)) continue;
  try {
    await stat(resolve(root, reference));
  } catch (error) {
    problems.push("index.html referencia un archivo inexistente: " + reference);
  }
}

try {
  const icon = await readFile(resolve(root, "icon.png"));
  const signature = icon.subarray(0, 8).toString("hex");
  if (signature !== "89504e470d0a1a0a") problems.push("icon.png no es un PNG válido.");
  if (icon.length < 24) {
    problems.push("icon.png está truncado.");
  } else {
    const width = icon.readUInt32BE(16);
    const height = icon.readUInt32BE(20);
    if (width !== 512 || height !== 512) problems.push("icon.png debería ser 512x512 (es " + width + "x" + height + ").");
  }
} catch (error) {
  problems.push("Falta icon.png (ejecuta npm run icon).");
}

const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
if (pkg.version !== (/<widget[^>]*\sversion="(\d+\.\d+\.\d+)"/.exec(config) || [])[1]) {
  problems.push("package.json y config.xml tienen versiones distintas.");
}

if (problems.length) {
  console.error("Se encontraron " + problems.length + " problema(s):\n");
  for (const problem of problems) console.error("- " + problem);
  process.exit(1);
}
console.log("Todo correcto: " + scripts.length + " scripts, config.xml, icon.png y referencias de index.html.");
