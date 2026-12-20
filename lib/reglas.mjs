#!/usr/bin/env node
// neurodanza · reglas de revisión: una sola fuente, `REVIEW.md`.
// Es el archivo que ya leen `/code-review` de Claude Code y el Code Review de GitHub. Con esto los revisores de
// neurodanza leen el mismo: el de la raíz de cada repo y los de las carpetas que tocó el cambio, de la rama base
// (así un cambio no relaja su propia revisión; si la base aún no lo tiene, el del disco). `reglas.*` de
// neurodanza.config.json sigue valiendo, como fuente antigua: `migrar` lo pasa a REVIEW.md. Ver docs/34-review-md.md.
//   node reglas.mjs [--base <rama>] [--archivos repo:ruta,repo:ruta]   las reglas que recibe un revisor
//   node reglas.mjs migrar [--escribir]                             reglas.* de la config → REVIEW.md de cada repo
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { baseEn } from "./base.mjs";
import { loadConfig } from "./config.mjs";

export const ARCHIVO = "REVIEW.md";
export const AREAS = { permisos: "Permisos", coherencia: "Coherencia entre backend y frontend", ui: "Interfaz", docs: "Documentación" };
// Los mismos topes que Claude Code para las inclusiones `@archivo` de REVIEW.md.
const MAX_INCLUSIONES = 8;
const MAX_BYTES = 150_000;

const git = (dir, args) => {
  try {
    return execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000, windowsHide: true });
  } catch {
    return null;
  }
};
const esRepo = (dir) => existsSync(join(dir, ".git"));
/**
 * Rama de la que se leen las reglas de una carpeta. null = del disco: cuando se pide así, o cuando el repo no tiene
 * ninguna rama base (leerlas de HEAD haría pasar por aprobadas las que trae el propio cambio).
 */
function baseDeReglas(cfg, dir, repo, pedida) {
  if (pedida === null) return null;
  const b = baseEn(dir, [pedida, repo?.ramaBase, cfg.retroalimentacion?.version?.ramaBase]);
  return b.origen === "ninguna" ? null : b.nombre ?? b.ref;
}

/** Un archivo del repo: de la rama base si está ahí, si no del disco. null si no existe en ninguno. */
export function leer(dir, ruta, base) {
  if (base && esRepo(dir)) {
    for (const b of [base, `origin/${base}`]) {
      const t = git(dir, ["show", `${b}:${ruta}`]);
      if (t != null) return { texto: t, origen: "base" };
    }
  }
  const f = join(dir, ruta);
  if (!existsSync(f)) return null;
  try {
    return { texto: readFileSync(f, "utf8"), origen: "disco" };
  } catch {
    return null;
  }
}

/** Reemplaza cada línea `@ruta` por el contenido de ese archivo (relativo a la raíz del repo), con los topes de Claude Code. */
export function incluir(texto, dir, base, { cuenta = { n: 0, bytes: 0 } } = {}) {
  return texto.replace(/^@(\S+)[ \t]*$/gm, (linea, ruta) => {
    if (cuenta.n >= MAX_INCLUSIONES || /^(\/|[A-Za-z]:|~)/.test(ruta) || ruta.split(/[\\/]/).includes("..")) return linea;
    const r = leer(dir, ruta.replace(/^\.\//, ""), base);
    if (!r || cuenta.bytes + r.texto.length > MAX_BYTES) return linea;
    cuenta.n++;
    cuenta.bytes += r.texto.length;
    return r.texto.trimEnd();
  });
}

/** Carpetas (posix, relativas al repo) desde la de cada archivo hasta la raíz, sin la raíz. */
function carpetasDe(archivos) {
  const out = new Set();
  for (const a of archivos) {
    let d = posix.dirname(a.replace(/\\/g, "/"));
    while (d && d !== "." && d !== "/") {
      out.add(d);
      d = posix.dirname(d);
    }
  }
  return [...out].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
}

/** `repo:ruta` o `repo/ruta` (como en el diff de la rama) → { repo, ruta }. Con un solo repo, la ruta sola vale. */
function separar(cfg, a) {
  const repos = cfg.repos ?? [];
  const m = /^([^:]+):(.+)$/.exec(a);
  if (m && repos.some((r) => r.nombre === m[1])) return { repo: m[1], ruta: m[2] };
  const r = repos.find((x) => a.startsWith(`${x.nombre}/`));
  if (r) return { repo: r.nombre, ruta: a.slice(r.nombre.length + 1) };
  return repos.length === 1 ? { repo: repos[0].nombre, ruta: a } : null;
}

/** Archivos que nombra un diff de la rama (`+++ b/<repo>/<ruta>`). */
export const archivosDelDiff = (diff) => [...new Set([...(diff ?? "").matchAll(/^(?:\+\+\+ b|--- a)\/(\S+)/gm)].map((m) => m[1]))];

/**
 * Las reglas que aplican a un cambio: REVIEW.md de la raíz del proyecto (si no es un repo de la lista), de la raíz de
 * cada repo y de las carpetas de los archivos tocados, más `reglas.*` de la config (antiguas).
 * Devuelve { fuentes: [{ nombre, origen, texto }], legado: { area: [reglas] } }.
 */
export function reglasDe(cfg, { base, archivos = [] } = {}) {
  const fuentes = [];
  const repos = (cfg.repos ?? []).map((r) => ({ nombre: r.nombre, dir: cfg.abs(r.ruta), base: baseDeReglas(cfg, cfg.abs(r.ruta), r, base) }));
  const add = (nombre, { dir, base: b }, ruta) => {
    const r = leer(dir, ruta, b);
    if (!r || !r.texto.trim()) return;
    fuentes.push({ nombre, origen: r.origen, texto: incluir(r.texto, dir, b).trim() });
  };
  if (!repos.some((r) => r.dir === cfg.root)) add(ARCHIVO, { dir: cfg.root, base: baseDeReglas(cfg, cfg.root, null, base) }, ARCHIVO);
  const porRepo = new Map();
  for (const a of archivos) {
    const s = separar(cfg, a);
    if (s) porRepo.set(s.repo, [...(porRepo.get(s.repo) ?? []), s.ruta]);
  }
  for (const r of repos) {
    const pref = repos.length === 1 && r.dir === cfg.root ? "" : `${r.nombre}/`;
    add(`${pref}${ARCHIVO}`, r, ARCHIVO);
    for (const d of carpetasDe(porRepo.get(r.nombre) ?? [])) add(`${pref}${d}/${ARCHIVO}`, r, `${d}/${ARCHIVO}`);
  }
  const legado = Object.fromEntries(Object.keys(AREAS).map((k) => [k, (Array.isArray(cfg.reglas?.[k]) ? cfg.reglas[k] : cfg.reglas?.[k] ? [cfg.reglas[k]] : []).filter(Boolean)]).filter(([, v]) => v.length));
  return { fuentes, legado };
}

/** ¿Algún REVIEW.md tiene una sección de documentación? (entonces el revisor de docs tiene contra qué revisar) */
export function pideDocs(cfg) {
  if (typeof cfg?.abs !== "function") return false;
  return reglasDe(cfg).fuentes.some((f) => /^#{1,6}\s*(documentaci[oó]n|docs?|documentation)\b/im.test(f.texto));
}

/** Bloque de texto para el pedido de un revisor. "" si el proyecto no tiene reglas de revisión. */
export function bloqueReglas(cfg, opciones = {}) {
  const { fuentes, legado } = reglasDe(cfg, opciones);
  if (!fuentes.length && !Object.keys(legado).length) return "";
  const L = ["Reglas de revisión del proyecto. Son la fuente de verdad: aplícalas junto con las tuyas; si una dice que algo no se reporta o que su gravedad es otra, obedécela. Cada archivo vale para su carpeta; el de una carpeta más adentro manda sobre el de afuera."];
  for (const f of fuentes) L.push(`--- ${f.nombre}${f.origen === "disco" ? " (aún no está en la rama base)" : ""} ---\n${f.texto}`);
  if (Object.keys(legado).length) L.push(`--- neurodanza.config.json → reglas ---\n${Object.entries(legado).map(([k, v]) => `${AREAS[k]}:\n${v.map((x) => `- ${x}`).join("\n")}`).join("\n")}`);
  return L.join("\n\n");
}

/** Aviso al iniciar la sesión si las reglas siguen en la config y ningún repo tiene REVIEW.md. "" si no. */
export function avisoReglas(cfg) {
  const { fuentes, legado } = reglasDe(cfg);
  if (fuentes.length || !Object.keys(legado).length) return "";
  return `neurodanza · reglas: las reglas de revisión de este proyecto están en neurodanza.config.json → reglas, y ahora la fuente única es REVIEW.md (lo leen también /code-review y el Code Review de GitHub). Díselo al usuario en una línea al empezar y, con su visto bueno, pásalas: node "${fileURLToPath(new URL("./reglas.mjs", import.meta.url))}" migrar --escribir.`;
}

/** Texto de REVIEW.md con las reglas de la config, por área. */
export function textoMigrado(legado) {
  const L = ["# Reglas de revisión", "", "Fuente única de las reglas de revisión de este repo: las leen `/code-review`, el Code Review de GitHub y los revisores de neurodanza.", ""];
  for (const [k, v] of Object.entries(legado)) L.push(`## ${AREAS[k]}`, "", ...v.map((x) => `- ${x}`), "");
  return L.join("\n");
}

/** Pasa `reglas.*` de la config a REVIEW.md en la raíz de cada repo que no lo tenga. Sin `escribir`, solo dice qué haría. */
export function migrar(cfg, { escribir = false } = {}) {
  const { legado } = reglasDe(cfg, { base: null });
  if (!Object.keys(legado).length) return { hecho: [], omitido: [], mensaje: "neurodanza.config.json no tiene reglas que pasar." };
  const texto = textoMigrado(legado);
  const hecho = [];
  const omitido = [];
  const dirs = (cfg.repos ?? []).map((r) => ({ nombre: r.nombre, dir: cfg.abs(r.ruta) }));
  for (const r of dirs.length ? dirs : [{ nombre: ".", dir: cfg.root }]) {
    const f = join(r.dir, ARCHIVO);
    if (existsSync(f)) {
      omitido.push({ repo: r.nombre, motivo: `ya tiene ${ARCHIVO}: agrega a mano lo que falte` });
      continue;
    }
    if (escribir) writeFileSync(f, texto);
    hecho.push({ repo: r.nombre, archivo: f });
  }
  const pasos = escribir
    ? `Escrito. Revísalo, haz commit en la rama base de cada repo y después borra "reglas" de neurodanza.config.json para que haya una sola fuente.`
    : "Sin cambios. Con --escribir lo crea.";
  return { hecho, omitido, texto, mensaje: pasos };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (n) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : undefined);
  const cfg = loadConfig();
  if (!cfg) {
    console.log("No hay neurodanza.config.json en esta carpeta ni en las de arriba.");
    process.exit(0);
  }
  if (process.argv[2] === "migrar") {
    const r = migrar(cfg, { escribir: process.argv.includes("--escribir") });
    for (const h of r.hecho) console.log(`✔ ${h.repo}: ${h.archivo}`);
    for (const o of r.omitido) console.log(`· ${o.repo}: ${o.motivo}`);
    if (r.texto && !process.argv.includes("--escribir")) console.log(`\n${r.texto}`);
    console.log(r.mensaje);
  } else {
    const t = bloqueReglas(cfg, { base: arg("base"), archivos: (arg("archivos") ?? "").split(",").filter(Boolean) });
    console.log(t || `Sin reglas de revisión: el proyecto no tiene ${ARCHIVO} ni reglas en neurodanza.config.json.`);
  }
}
