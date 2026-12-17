/*
 * Builds a Tizen .wgt (a ZIP file) with no external dependencies.
 *
 *   npm run package                 -> dist/immich-tv-<version>.wgt (unsigned)
 *   npm run package -- --sign       -> signed .wgt using Tizen Studio
 *   npm run package -- --sign --profile miperfil
 *
 * Signing requires Tizen Studio's CLI and a certificate profile created with
 * `tizen certificate` / `tizen security-profiles`. The default CLI location is
 * ~/tizen-studio/tools/ide/bin/tizen; override it with TIZEN_CLI. The profile
 * can also be set with TIZEN_CERT_PROFILE.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const shouldSign = args.includes("--sign");
const profileArgIndex = args.indexOf("--profile");
const profile = profileArgIndex >= 0 ? args[profileArgIndex + 1] : process.env.TIZEN_CERT_PROFILE || "";

const RUNTIME_EXTENSIONS = new Set([".html", ".js", ".css", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".json", ".woff", ".woff2"]);
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".tizen", "scripts", "docs"]);

/* ------------------------------------------------------------------------- */
/* ZIP writer                                                                 */
/* ------------------------------------------------------------------------- */

const CRC_TABLE = (function () {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/* Fixed timestamp keeps the output reproducible: 2024-01-01 00:00:00. */
const DOS_TIME = 0;
const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1;

function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name.replace(/\\/g, "/"), "utf8");
    const uncompressed = entry.data;
    const compressed = deflateRawSync(uncompressed, { level: 9 });
    const useDeflate = compressed.length < uncompressed.length;
    const payload = useDeflate ? compressed : uncompressed;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(uncompressed);

    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(uncompressed.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);

    localParts.push(local, payload);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(uncompressed.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centralParts.push(central);

    offset += local.length + payload.length;
  }

  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat(localParts.concat(centralParts, [end]));
}

/* ------------------------------------------------------------------------- */
/* Project files                                                              */
/* ------------------------------------------------------------------------- */

async function walk(dir) {
  const files = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      files.push(...(await walk(full)));
    } else {
      const ext = extname(entry.name).toLowerCase();
      if (RUNTIME_EXTENSIONS.has(ext)) files.push(full);
    }
  }
  return files;
}

async function readConfigVersion() {
  const xml = await readFile(resolve(root, "config.xml"), "utf8");
  const match = /<widget[^>]*\sversion="(\d+\.\d+\.\d+)"/.exec(xml);
  if (!match) throw new Error("config.xml no tiene una versión con formato x.y.z.");
  return match[1];
}

async function collectEntries() {
  const required = ["config.xml", "index.html", "icon.png"];
  const entries = [];
  for (const name of required) {
    const path = resolve(root, name);
    entries.push({ name, data: await readFile(path) });
  }

  const extras = (await walk(root))
    .filter((path) => {
      const rel = relative(root, path).replace(/\\/g, "/");
      return required.indexOf(rel) === -1;
    })
    .sort();

  for (const path of extras) {
    const name = relative(root, path).replace(/\\/g, "/");
    if (name === "package-lock.json" || name === "package.json" || name === "README.md" || name === "LICENSE") continue;
    entries.push({ name, data: await readFile(path) });
  }
  return entries;
}

/* ------------------------------------------------------------------------- */
/* Signing                                                                    */
/* ------------------------------------------------------------------------- */

function findTizenCli() {
  if (process.env.TIZEN_CLI) return process.env.TIZEN_CLI;
  const binary = process.platform === "win32" ? "tizen.bat" : "tizen";
  const candidates = [
    resolve(homedir(), "tizen-studio", "tools", "ide", "bin", binary),
    resolve("C:\\tizen-studio", "tools", "ide", "bin", binary),
    resolve("/opt/tizen-studio", "tools", "ide", "bin", binary)
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return binary;
}

function run(command, commandArgs, options) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, commandArgs, Object.assign({ stdio: "inherit", cwd: root }, options || {}));
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(command + " terminó con el código " + code));
    });
  });
}

async function signPackage(entries, version) {
  if (!profile) {
    throw new Error(
      "Falta el perfil de certificado. Crea uno con Tizen Studio y ejecuta:\n" +
        "  npm run package -- --sign --profile NOMBRE_DEL_PERFIL\n" +
        "o define TIZEN_CERT_PROFILE."
    );
  }

  const stage = resolve(root, "dist", ".signing-src");
  const outputDir = resolve(root, "dist", ".signing-out");
  await rm(stage, { recursive: true, force: true });
  await rm(outputDir, { recursive: true, force: true });
  await mkdir(stage, { recursive: true });
  await mkdir(outputDir, { recursive: true });

  for (const entry of entries) {
    const target = resolve(stage, entry.name);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, entry.data);
  }

  const cli = findTizenCli();
  console.log("Firmando con " + cli + " (perfil: " + profile + ")…");
  await run(
    cli,
    ["package", "-t", "wgt", "-s", profile, "-o", outputDir, "--", stage],
    { shell: process.platform === "win32" && /\.bat$/i.test(cli) }
  );

  const produced = (await readdir(outputDir)).filter((name) => name.endsWith(".wgt"));
  if (!produced.length) {
    throw new Error("Tizen CLI no generó ningún .wgt en " + outputDir + ".");
  }
  const signedPath = resolve(root, "dist", "immich-tv-" + version + "-signed.wgt");
  await copyFile(resolve(outputDir, produced[0]), signedPath);
  await rm(stage, { recursive: true, force: true });
  await rm(outputDir, { recursive: true, force: true });
  console.log("Paquete firmado: " + signedPath);
  console.log("Instala con: tizen install -n \"" + signedPath + "\" -s <dispositivo>");
  return signedPath;
}

/* ------------------------------------------------------------------------- */

async function main() {
  await stat(resolve(root, "config.xml"));
  const version = await readConfigVersion();
  const entries = await collectEntries();
  const zip = createZip(entries);

  await mkdir(resolve(root, "dist"), { recursive: true });
  const unsignedPath = resolve(root, "dist", "immich-tv-" + version + ".wgt");
  await writeFile(unsignedPath, zip);

  console.log("Paquete sin firmar: " + unsignedPath);
  console.log("  " + entries.length + " archivos · " + (zip.length / 1024).toFixed(1) + " KiB");

  if (shouldSign) {
    await signPackage(entries, version);
  } else {
    console.log("Para instalar en un TV necesitas firmarlo: npm run package -- --sign --profile TU_PERFIL");
  }
}

main().catch((error) => {
  console.error("");
  console.error(error.message);
  process.exit(1);
});
