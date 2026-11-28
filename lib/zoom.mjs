#!/usr/bin/env node
// neurodanza · zoom por niveles: el proyecto como una matriz de cuadrantes que se subdividen cuando son grandes.
// El agente mira primero un mapa chico y baja solo donde le hace falta, hasta el código real.
//   nivel 0  el proyecto: una línea por repo y sus cuadrantes
//   nivel 1  un cuadrante: sus subcuadrantes (o, si es chico, sus archivos)
//   nivel 2  un archivo: exportaciones con su línea, rutas, pruebas, quién lo usa y líneas sensibles
//   nivel 3  `archivo#nombre`: el código real de esa función, con números de línea
// Sin modelo: expresiones regulares y lectura de archivos. Ver docs/31-zoom.md.
//
// Los dos riesgos de un mapa por resúmenes, y cómo se cubren:
//  1. Resumen viejo: cada llamada recorre el disco. Un archivo cuyo tamaño o fecha cambió se vuelve a analizar, y
//     en el cuadrante o archivo pedido se compara además el contenido (hash), así que un cambio que deja igual el
//     tamaño y la fecha también se ve. Solo se recalcula lo que cambió.
//  2. Resumen que pierde lo importante: el mapa no muestra cuerpos ni condiciones y lo dice en cada salida. Marca
//     con ⚑ las líneas que tocan permisos o empresa (`ciclo.riesgo.permisosEnCodigo`) y los archivos sensibles
//     (`ciclo.riesgo.altos`), con su número de línea, para que no se pierdan. El último nivel es el código real.
//
// Uso (desde cualquier carpeta del proyecto):
//   node zoom.mjs                         nivel 0
//   node zoom.mjs <repo>[:<carpeta>]      nivel 1
//   node zoom.mjs <repo>:<archivo>        nivel 2
//   node zoom.mjs <repo>:<archivo>#<n>    nivel 3
//   node zoom.mjs --que "<palabras>"      una pregunta, una llamada: funciones probables con su rango de líneas
//     [--tarea <id>]                      solo los repos de esa tarea del director, con las rutas de su worktree
//     [--proyecto <carpeta>]              la raíz del proyecto, si se corre desde fuera (un worktree)
//   [--max N]                             archivos por cuadrante antes de subdividirlo (zoom.maxPorCuadrante)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, matchesAny } from "./config.mjs";
import { caminar, importsDe, reposDe, resolverImport, rutaNext, tipoDe } from "./indice.mjs";
import { escribirAtomico } from "./procesos.mjs";
import { patronPermisos } from "./riesgo.mjs";

const ANALIZABLES = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".mts", ".cts", ".prisma", ".sql"]);
const MAX_BYTES = 400_000;
const VERSION = 1;
export const AVISO = "Esto es un mapa: no muestra cuerpos ni condiciones, así que no alcanza para decidir si algo está bien. Antes de editar o juzgar, lee el código (`#nombre` o Read).";

const hash = (s) => createHash("sha1").update(s).digest("hex");
const corto = (s, n = 140) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// ───────────────────────── análisis de un archivo (puro) ─────────────────────────

const DECL = /^\s*export\s+(?:declare\s+)?(?:default\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/;
const RUTA_EXPRESS = /\b(?:router|app|r|api|rutas|routes)\.(get|post|put|patch|delete|all)\(\s*['"`](\/[^'"`]*)['"`]/;
const RUTA_NEST = /@(Get|Post|Put|Patch|Delete|All)\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/;
const RUTA_OBJETO = /\bmetodo\s*:\s*['"`](get|post|put|patch|delete)['"`]\s*,\s*ruta\s*:\s*['"`](\/[^'"`]*)['"`]/i;

/** Lo que el mapa sabe de un archivo, con el número de línea de cada cosa. `patron`: líneas sensibles. */
export function analizar(src, rel, patron = null) {
  const lineas = src.split(/\r?\n/);
  const exporta = [];
  const rutas = [];
  const sensibles = [];
  const prefijo = src.match(/@Controller\(\s*['"`]([^'"`]*)['"`]/)?.[1] ?? "";
  lineas.forEach((l, i) => {
    const n = i + 1;
    const d = l.match(DECL);
    if (d) exporta.push({ nombre: d[1], linea: n, firma: corto(l.trim()) });
    else if (/^\s*export\s*\{/.test(l)) for (const p of (l.match(/\{([^}]*)\}/)?.[1] ?? "").split(",")) {
      const nombre = p.trim().split(/\s+as\s+/).pop()?.trim();
      if (nombre && /^[\w$]+$/.test(nombre)) exporta.push({ nombre, linea: n, firma: corto(l.trim()) });
    }
    else if (/^\s*export\s+default\b/.test(l)) exporta.push({ nombre: "default", linea: n, firma: corto(l.trim()) });
    if (rel.endsWith(".prisma")) {
      const m = l.match(/^\s*model\s+(\w+)\s*\{/);
      if (m) exporta.push({ nombre: m[1], linea: n, firma: corto(l.trim()) });
    }
    const e = l.match(RUTA_EXPRESS) ?? l.match(RUTA_OBJETO);
    if (e) rutas.push({ metodo: e[1].toUpperCase(), ruta: e[2], linea: n });
    const s = l.match(RUTA_NEST);
    if (s && prefijo !== null && /@Controller/.test(src)) rutas.push({ metodo: s[1].toUpperCase(), ruta: `/${[prefijo, s[2] ?? ""].map((x) => x.replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/")}`, linea: n });
    if (patron && !/^\s*(\/\/|\*|\/\*)/.test(l)) {
      const m = l.match(patron);
      if (m) sensibles.push({ linea: n, que: m[0] });
    }
  });
  const nx = rutaNext(rel);
  return { tipo: tipoDe(rel), lineas: lineas.length, exporta, importa: /\.(prisma|sql)$/.test(rel) ? [] : importsDe(src), rutas, pantalla: nx?.tipo === "pantalla" ? nx.ruta : null, sensibles: sensibles.slice(0, 30), masSensibles: Math.max(0, sensibles.length - 30) };
}

/**
 * Código real de una exportación: desde su línea hasta que cierran sus llaves (o el `;` de una línea), con números.
 * Tope de `max` líneas, avisado.
 */
export function codigoDe(src, nombre, max = 150) {
  const lineas = src.split(/\r?\n/);
  const ini = lineas.findIndex((l) => {
    const d = l.match(DECL);
    return d ? d[1] === nombre : /^\s*(?:async\s+)?(?:function\*?|class|const|let|var)\s+/.test(l) && new RegExp(`^\\s*(?:async\\s+)?(?:function\\*?|class|const|let|var)\\s+${nombre.replace(/\$/g, "\\$")}\\b`).test(l);
  });
  if (ini < 0) return null;
  let prof = 0;
  let abrio = false;
  let fin = ini;
  for (let i = ini; i < lineas.length; i++) {
    const sin = lineas[i].replace(/(["'`])(?:\\.|(?!\1).)*\1/g, "").replace(/\/\/.*$/, "");
    for (const c of sin) {
      if (c === "{" || c === "(" || c === "[") {
        prof++;
        abrio = true;
      } else if (c === "}" || c === ")" || c === "]") prof--;
    }
    fin = i;
    if ((abrio && prof <= 0) || (!abrio && /;\s*$/.test(sin))) break;
  }
  const hasta = Math.min(fin, ini + max - 1);
  const ancho = String(hasta + 1).length;
  const texto = lineas.slice(ini, hasta + 1).map((l, k) => `${String(ini + k + 1).padStart(ancho)}  ${l}`).join("\n");
  return { desde: ini + 1, hasta: hasta + 1, cortado: hasta < fin, texto };
}

// ───────────────────────── caché incremental, siempre comprobada contra el disco ─────────────────────────

const carpetaZoom = (cfg) => cfg.abs(join(".neurodanza", "zoom"));
// Una caché por carpeta: el repo real y el worktree de una tarea tienen el mismo nombre pero no el mismo contenido.
const archivoCache = (cfg, repo) => join(carpetaZoom(cfg), `${String(repo.nombre).replace(/[^\w.-]+/g, "-")}-${hash(cfg.abs(repo.ruta).replace(/\\/g, "/").toLowerCase()).slice(0, 8)}.json`);

/**
 * Pone al día el mapa de un repo y lo devuelve. Recorre el disco en cada llamada:
 * - archivo nuevo, o con otro tamaño o fecha: se lee; si el contenido cambió, se vuelve a analizar;
 * - archivo de `verificar` (el cuadrante o archivo que se va a mostrar): se compara el contenido siempre;
 * - archivo que ya no está: sale del mapa.
 */
export function actualizar(cfg, repo, { verificar = () => false } = {}) {
  const dir = cfg.abs(repo.ruta);
  const file = archivoCache(cfg, repo);
  let cache = { version: VERSION, archivos: {} };
  try {
    const c = JSON.parse(readFileSync(file, "utf8"));
    if (c.version === VERSION) cache = c;
  } catch {
    /* primera vez */
  }
  const patron = patronPermisos(cfg);
  const altos = cfg.ciclo?.riesgo?.altos ?? [];
  const nuevo = {};
  const cuenta = { leidos: 0, reanalizados: 0, verificados: 0, quitados: 0 };
  const vivos = caminar(dir).filter((r) => ANALIZABLES.has(extname(r)));
  const set = new Set(vivos);
  for (const rel of vivos) {
    let st;
    try {
      st = statSync(join(dir, rel));
    } catch {
      continue;
    }
    const viejo = cache.archivos[rel];
    const comprobar = verificar(rel);
    if (viejo && viejo.size === st.size && viejo.mtimeMs === st.mtimeMs && !comprobar) {
      nuevo[rel] = viejo;
      continue;
    }
    const src = st.size <= MAX_BYTES ? readFileSync(join(dir, rel), "utf8") : "";
    cuenta.leidos++;
    if (comprobar) cuenta.verificados++;
    const h = hash(src);
    if (viejo && viejo.hash === h) {
      nuevo[rel] = { ...viejo, size: st.size, mtimeMs: st.mtimeMs };
      continue;
    }
    cuenta.reanalizados++;
    const a = analizar(src, rel, patron);
    a.importa = a.importa.map((s) => resolverImport(rel, s, set)).filter(Boolean);
    nuevo[rel] = { size: st.size, mtimeMs: st.mtimeMs, hash: h, ...a, sensible: matchesAny(rel, altos), grande: st.size > MAX_BYTES };
  }
  cuenta.quitados = Object.keys(cache.archivos).filter((r) => !nuevo[r]).length;
  if (cuenta.leidos || cuenta.quitados || !existsSync(file)) {
    mkdirSync(carpetaZoom(cfg), { recursive: true });
    escribirAtomico(file, JSON.stringify({ version: VERSION, archivos: nuevo }));
  }
  return { repo: repo.nombre, dir, archivos: nuevo, cuenta };
}

// ───────────────────────── cuadrantes (puro) ─────────────────────────

const bajo = (carpeta, rel) => !carpeta || rel.startsWith(`${carpeta}/`);

/**
 * Hijos de una carpeta: si tiene más de `max` archivos, se subdivide en sus subcarpetas (cuadrantes) y sus
 * archivos sueltos; si no, sus archivos. Una carpeta con una sola subcarpeta y nada más se salta (src/ → src/x).
 */
export function hijos(archivos, carpeta, max = 12) {
  const dentro = Object.keys(archivos).filter((r) => bajo(carpeta, r)).sort();
  if (dentro.length <= max) return { tipo: "archivos", carpeta, archivos: dentro };
  const grupos = new Map();
  const sueltos = [];
  for (const r of dentro) {
    const resto = carpeta ? r.slice(carpeta.length + 1) : r;
    const i = resto.indexOf("/");
    if (i < 0) sueltos.push(r);
    else {
      const sub = carpeta ? `${carpeta}/${resto.slice(0, i)}` : resto.slice(0, i);
      if (!grupos.has(sub)) grupos.set(sub, []);
      grupos.get(sub).push(r);
    }
  }
  if (!sueltos.length && grupos.size === 1) return hijos(archivos, [...grupos.keys()][0], max);
  if (!grupos.size) return { tipo: "archivos", carpeta, archivos: dentro };
  return { tipo: "cuadrantes", carpeta, cuadrantes: [...grupos].map(([c, fs]) => ({ carpeta: c, archivos: fs })), sueltos };
}

/** Huella de un grupo de archivos: cambia si cambia el contenido de cualquiera. */
export const huella = (archivos, rels) => hash(rels.map((r) => `${r}:${archivos[r]?.hash}`).join("\n")).slice(0, 8);

const unicos = (xs) => [...new Set(xs)];
const lista = (xs, n) => (xs.length > n ? `${xs.slice(0, n).join(", ")} y ${xs.length - n} más` : xs.join(", "));

/** Una línea por cuadrante: tamaño, tipos, qué expone, rutas, pantallas, ⚑ y de qué cuadrantes depende. */
function lineaCuadrante(m, q, hermanos) {
  const fs = q.archivos;
  const tipos = unicos(fs.map((r) => m.archivos[r].tipo));
  const ex = fs.filter((r) => m.archivos[r].tipo !== "prueba").flatMap((r) => m.archivos[r].exporta.map((e) => e.nombre));
  const rutas = fs.flatMap((r) => m.archivos[r].rutas.map((x) => `${x.metodo} ${x.ruta}`));
  const pant = fs.map((r) => m.archivos[r].pantalla).filter(Boolean);
  const sens = fs.filter((r) => m.archivos[r].sensibles.length || m.archivos[r].sensible);
  const de = (r) => hermanos.find((h) => h.archivos.includes(r))?.carpeta;
  const usa = unicos(fs.flatMap((r) => m.archivos[r].importa.map(de)).filter((c) => c && c !== q.carpeta));
  const partes = [`- ${q.carpeta}/ · ${fs.length} archivo${fs.length > 1 ? "s" : ""} (${lista(tipos, 4)})`];
  if (ex.length) partes.push(`exporta ${lista(unicos(ex), 5)}`);
  if (rutas.length) partes.push(`rutas ${lista(unicos(rutas), 3)}`);
  if (pant.length) partes.push(`pantallas ${lista(unicos(pant), 3)}`);
  if (usa.length) partes.push(`usa ${lista(usa, 3)}`);
  if (sens.length) partes.push(`⚑ permisos o empresa en ${sens.length}`);
  return `${partes.join(" · ")} · huella ${huella(m.archivos, fs)}`;
}

/** Quién importa a un archivo y qué pruebas lo cubren (por lo que importan o por nombre). */
function relaciones(m, rel) {
  const base = posix.basename(rel).replace(/\.[^.]+$/, "");
  const usan = [];
  const pruebas = [];
  for (const [r, a] of Object.entries(m.archivos)) {
    if (r === rel) continue;
    const importa = a.importa.includes(rel);
    if (a.tipo === "prueba" && (importa || posix.basename(r).replace(/\.(test|spec)\.[^.]+$/, "") === base)) pruebas.push(r);
    else if (importa) usan.push(r);
  }
  return { usan, pruebas };
}

/** Bloque de un archivo para los niveles 1 (cuadrante chico) y 2 (`detalle`). */
function bloqueArchivo(m, rel, { detalle = false, src = "" } = {}) {
  const a = m.archivos[rel];
  const L = [`- ${rel} (${a.tipo}, ${a.lineas} líneas)${a.sensible ? " ⚑ archivo sensible (ciclo.riesgo.altos)" : ""}${a.grande ? " · demasiado grande: no se analizó" : ""}`];
  const ex = detalle ? a.exporta : a.exporta.slice(0, 6);
  for (const e of ex) L.push(`    L${e.linea}  ${e.firma}`);
  if (a.exporta.length > ex.length) L.push(`    … y ${a.exporta.length - ex.length} exportaciones más`);
  for (const r of a.rutas) L.push(`    ruta ${r.metodo} ${r.ruta} (L${r.linea})`);
  if (a.pantalla) L.push(`    pantalla ${a.pantalla}`);
  if (a.sensibles.length) {
    if (detalle && src) {
      const ls = src.split(/\r?\n/);
      L.push("    ⚑ permisos o empresa:", ...a.sensibles.map((s) => `      L${s.linea}  ${corto(ls[s.linea - 1]?.trim() ?? s.que, 120)}`));
    } else L.push(`    ⚑ permisos o empresa en L${a.sensibles.slice(0, 8).map((s) => s.linea).join(", L")}${a.sensibles.length > 8 ? "…" : ""} (${unicos(a.sensibles.map((s) => s.que)).slice(0, 3).join(", ")})`);
    if (a.masSensibles) L.push(`      … y ${a.masSensibles} líneas más`);
  }
  if (detalle) {
    const { usan, pruebas } = relaciones(m, rel);
    if (a.importa.length) L.push(`    importa ${lista(a.importa, 6)}`);
    L.push(usan.length ? `    lo usan ${lista(usan, 6)}` : "    nadie del repo lo importa");
    L.push(pruebas.length ? `    pruebas ${lista(pruebas, 4)}` : "    sin pruebas que lo importen o se llamen igual");
  }
  return L;
}

/** Reglas de AGENTS.md o CLAUDE.md que nombran este cuadrante (una palabra de su carpeta). */
function reglasQueNombran(cfg, repoDir, carpeta) {
  const palabra = posix.basename(carpeta ?? "").toLowerCase().replace(/s$/, "");
  if (palabra.length < 4) return [];
  const out = [];
  for (const f of unicos([cfg.abs("AGENTS.md"), cfg.abs("CLAUDE.md"), join(repoDir, "AGENTS.md"), join(repoDir, "CLAUDE.md")])) {
    let t;
    try {
      t = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    for (const l of t.split(/\r?\n/)) if (/^\s*[-*]/.test(l) && l.toLowerCase().includes(palabra)) out.push(`${basename(f)}: ${corto(l.trim().replace(/^[-*]\s*/, ""), 160)}`);
  }
  return unicos(out).slice(0, 3);
}

// ───────────────────────── niveles ─────────────────────────

const pie = (cuenta) => `Al día: comprobado contra el disco ahora (${cuenta.reanalizados} reanalizado${cuenta.reanalizados === 1 ? "" : "s"}, ${cuenta.verificados} comparado${cuenta.verificados === 1 ? "" : "s"} por contenido).`;

/** Nivel 0: una línea por repo con sus cuadrantes de primer nivel. */
export function nivel0(cfg, { max = 12 } = {}) {
  const L = ["Proyecto por niveles. Baja con `zoom.mjs <repo>:<carpeta>`, luego un archivo y luego `archivo#nombre`."];
  let total = { reanalizados: 0, verificados: 0 };
  for (const repo of reposDe(cfg)) {
    const m = actualizar(cfg, repo);
    total = { reanalizados: total.reanalizados + m.cuenta.reanalizados, verificados: total.verificados + m.cuenta.verificados };
    const h = hijos(m.archivos, "", max);
    const n = Object.keys(m.archivos).length;
    const rutas = Object.values(m.archivos).reduce((s, a) => s + a.rutas.length, 0);
    const pant = Object.values(m.archivos).filter((a) => a.pantalla).length;
    const sens = Object.values(m.archivos).filter((a) => a.sensibles.length || a.sensible).length;
    const cuad = h.tipo === "cuadrantes" ? `cuadrantes: ${lista(h.cuadrantes.map((q) => `${q.carpeta} (${q.archivos.length})`), 10)}${h.sueltos.length ? ` y ${h.sueltos.length} sueltos` : ""}` : `${h.archivos.length} archivos sin subdividir`;
    L.push(`- ${repo.nombre} · ${n} archivos · ${rutas} rutas · ${pant} pantallas · ⚑ ${sens} · ${cuad}`);
  }
  L.push(pie(total));
  return L.join("\n");
}

/** Nivel 1 (carpeta) o 2 (archivo) o 3 (`archivo#nombre`) de un repo. */
export function ver(cfg, repo, objetivo = "", { max = 12 } = {}) {
  const [ruta, nombre] = String(objetivo).replace(/\\/g, "/").replace(/^\.?\/+|\/+$/g, "").split("#");
  const esArchivo = ANALIZABLES.has(extname(ruta ?? ""));
  const m = actualizar(cfg, repo, { verificar: (r) => (esArchivo ? r === ruta : bajo(ruta, r)) });
  if (esArchivo) {
    if (!m.archivos[ruta]) return `No está en el mapa de ${repo.nombre}: ${ruta}. Prueba con \`zoom.mjs ${repo.nombre}:${posix.dirname(ruta)}\`.`;
    const src = readFileSync(join(m.dir, ruta), "utf8");
    if (nombre) {
      const c = codigoDe(src, nombre);
      if (!c) return `${ruta} no declara «${nombre}». Exporta: ${m.archivos[ruta].exporta.map((e) => e.nombre).join(", ") || "nada"}.`;
      return [`Nivel 3 · ${repo.nombre}:${ruta}#${nombre} · código real, líneas ${c.desde}-${c.hasta}${c.cortado ? " (cortado: sigue más abajo)" : ""}`, c.texto, pie(m.cuenta)].join("\n");
    }
    return [`Nivel 2 · ${repo.nombre}:${ruta} · huella ${m.archivos[ruta].hash.slice(0, 8)}`, ...bloqueArchivo(m, ruta, { detalle: true, src }), `Código de una exportación: \`zoom.mjs ${repo.nombre}:${ruta}#<nombre>\`.`, AVISO, pie(m.cuenta)].join("\n");
  }
  const h = hijos(m.archivos, ruta, max);
  const dentro = h.tipo === "archivos" ? h.archivos : [...h.cuadrantes.flatMap((q) => q.archivos), ...h.sueltos];
  if (!dentro.length) return `No hay archivos de código en ${repo.nombre}:${ruta || "."}.`;
  const L = [`Nivel 1 · ${repo.nombre}:${h.carpeta || "."} · ${dentro.length} archivos · huella ${huella(m.archivos, dentro)}`];
  const reglas = reglasQueNombran(cfg, m.dir, h.carpeta);
  if (reglas.length) L.push("Reglas que lo nombran:", ...reglas.map((r) => `  ${r}`));
  if (h.tipo === "cuadrantes") {
    L.push(`Se subdivide en ${h.cuadrantes.length} cuadrante${h.cuadrantes.length > 1 ? "s" : ""}:`);
    for (const q of h.cuadrantes) L.push(lineaCuadrante(m, q, h.cuadrantes));
    if (h.sueltos.length) L.push("Archivos sueltos:", ...h.sueltos.flatMap((r) => bloqueArchivo(m, r)));
  } else L.push(...h.archivos.flatMap((r) => bloqueArchivo(m, r)));
  L.push(AVISO, pie(m.cuenta));
  return L.join("\n");
}

// ───────────────────────── una pregunta, una llamada ─────────────────────────

const VACIAS = new Set(["como", "cuando", "donde", "para", "porque", "pero", "sale", "esta", "este", "esto", "debe", "deberia", "debería", "otra", "otras", "otro", "otros", "algo", "todo", "todos", "sobre", "entre", "desde", "hasta", "corrigelo", "corrígelo", "arreglalo", "arréglalo", "falla", "error", "vez", "ver", "que", "con", "sin", "los", "las", "una", "uno", "del", "por", "muestra", "usuario", "the", "and", "when", "should"]);
const sinTildes = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Palabras del lenguaje: no cuentan como coincidencia (si no, «exportación» coincide con cada `export`).
const sinClaves = (s) => s.replace(/\b(export|import|from|function|const|let|var|return|default|async|await|class|new|this|true|false|null|undefined)\b/g, " ");

/** Raíces de las palabras de una pregunta (puro): sin tildes, sin palabras vacías, los primeros 5 caracteres. */
export function raices(pregunta) {
  const out = new Set();
  for (const w of sinTildes(pregunta).split(/[^a-z0-9_]+/)) if (w.length >= 3 && !VACIAS.has(w) && !/^\d+$/.test(w)) out.add(w.slice(0, 5));
  return [...out];
}

/**
 * Responde una pregunta en una sola llamada: las funciones más probables de todo el proyecto, cada una con su
 * archivo, su rango de líneas para leer solo eso (`Read` con offset y limit), por qué coincide, qué la llama y sus ⚑.
 * Puntaje por función: cada raíz pesa más cuanto menos archivos la tienen; en el nombre vale 3, en la ruta 2 y en el
 * cuerpo 1. Lee los archivos del disco en cada llamada, así que nunca responde con código viejo.
 */
export function preguntar(cfg, pregunta, { candidatos = 5, repos = null } = {}) {
  const rs = raices(pregunta);
  if (!rs.length) return "La pregunta no tiene palabras para buscar: di qué hace o cómo se llama lo que buscas.";
  const fuentes = [];
  const cuenta = { reanalizados: 0, verificados: 0 };
  for (const repo of repos ?? reposDe(cfg)) {
    const m = actualizar(cfg, repo);
    cuenta.reanalizados += m.cuenta.reanalizados;
    for (const [rel, a] of Object.entries(m.archivos)) {
      if (a.tipo === "prueba" || a.grande || /\.(prisma|sql)$/.test(rel)) continue;
      let src;
      try {
        src = readFileSync(join(m.dir, rel), "utf8");
      } catch {
        continue;
      }
      fuentes.push({ repo, m, rel, a, src, bajo: sinClaves(sinTildes(src)), ruta: sinTildes(rel) });
    }
  }
  const df = Object.fromEntries(rs.map((r) => [r, fuentes.filter((f) => f.bajo.includes(r) || f.ruta.includes(r)).length]));
  const peso = (r) => (df[r] ? 1 / Math.log2(1 + df[r]) : 0);
  const hallados = [];
  for (const f of fuentes) {
    if (!rs.some((r) => f.bajo.includes(r) || f.ruta.includes(r))) continue;
    const lineas = f.src.split(/\r?\n/);
    const enRuta = rs.filter((r) => f.ruta.includes(r));
    for (const e of f.a.exporta) {
      const c = codigoDe(f.src, e.nombre, 5000);
      if (!c) continue;
      const cuerpo = sinClaves(sinTildes(lineas.slice(c.desde - 1, c.hasta).join("\n")));
      const nombre = sinTildes(e.nombre);
      let p = 0;
      const por = [];
      for (const r of rs) {
        const w = peso(r);
        if (nombre.includes(r)) (p += 3 * w), por.push(`«${r}» en el nombre`);
        else if (cuerpo.includes(r)) (p += w), por.push(`«${r}» en el código`);
        if (enRuta.includes(r)) (p += 2 * w), por.push(`«${r}» en la ruta`);
      }
      // Una constante de una línea pesa la mitad que una función: casi nunca es ahí donde se corrige.
      if (p > 0) hallados.push({ ...f, e, c, p: c.hasta === c.desde ? p / 2 : p, por: unicos(por) });
    }
  }
  if (!hallados.length) return `Nada coincide con «${rs.join(", ")}». Prueba con otras palabras o baja por niveles: \`zoom.mjs\`.`;
  hallados.sort((x, y) => y.p - x.p || x.rel.localeCompare(y.rel));
  // Como mucho 2 funciones por archivo, para que los candidatos cubran más de un lugar.
  const porArchivo = {};
  const top = hallados.filter((h) => (porArchivo[h.rel] = (porArchivo[h.rel] ?? 0) + 1) <= 2).slice(0, candidatos);
  const L = [`Pregunta: «${pregunta}» · raíces ${rs.join(", ")} · ${top.length} de ${hallados.length} funciones que coinciden`];
  top.forEach((h, i) => {
    const largo = h.c.hasta - h.c.desde + 1;
    L.push(`${i + 1}. ${h.repo.nombre}:${h.rel}#${h.e.nombre} · líneas ${h.c.desde}-${h.c.hasta} de ${h.a.lineas} · ${h.por.join(", ")}`);
    L.push(`   ${h.e.firma}`);
    L.push(`   Leer solo eso: Read ${join(h.m.dir, h.rel).replace(/\\/g, "/")} con offset ${h.c.desde} y limit ${largo}`);
    const sens = h.a.sensibles.filter((s) => s.linea >= h.c.desde && s.linea <= h.c.hasta);
    if (sens.length) L.push(`   ⚑ permisos o empresa en L${sens.map((s) => s.linea).join(", L")}`);
    // Quién la llama: archivos que importan el suyo y nombran la función, con la línea.
    const llaman = [];
    for (const [rel, a] of Object.entries(h.m.archivos)) {
      if (rel === h.rel || !a.importa.includes(h.rel)) continue;
      let src;
      try {
        src = readFileSync(join(h.m.dir, rel), "utf8");
      } catch {
        continue;
      }
      const n = src.split(/\r?\n/).findIndex((l) => new RegExp(`\\b${h.e.nombre.replace(/\$/g, "\\$")}\\s*\\(`).test(l) && !/^\s*import\b/.test(l));
      if (n >= 0) llaman.push(`${rel}:${n + 1}`);
    }
    if (llaman.length) L.push(`   La llaman: ${lista(llaman, 4)}`);
    // A qué funciones de otros archivos llama, con su rango: el error suele estar un paso más abajo.
    const cuerpo = h.src.split(/\r?\n/).slice(h.c.desde - 1, h.c.hasta).join("\n");
    const llama = [];
    for (const dep of h.a.importa) {
      const d = h.m.archivos[dep];
      if (!d || d.tipo === "prueba") continue;
      for (const e of d.exporta) {
        if (!new RegExp(`\\b${e.nombre.replace(/\$/g, "\\$")}\\s*\\(`).test(cuerpo)) continue;
        let src;
        try {
          src = readFileSync(join(h.m.dir, dep), "utf8");
        } catch {
          continue;
        }
        const c = codigoDe(src, e.nombre, 5000);
        if (c) llama.push(`${dep}#${e.nombre} (offset ${c.desde}, limit ${c.hasta - c.desde + 1})`);
      }
    }
    if (llama.length) L.push(`   Llama a: ${lista(llama, 4)}`);
    const usa = h.a.importa.filter((x) => h.m.archivos[x] && h.m.archivos[x].tipo !== "prueba");
    if (usa.length) L.push(`   Su archivo usa: ${lista(usa, 4)}`);
  });
  L.push("Lee solo los rangos que necesites, varios en la misma vuelta: Claude Code deja editar después de leer un rango. Si ninguno es, baja por niveles con `zoom.mjs`.");
  L.push(pie(cuenta));
  return L.join("\n");
}

/**
 * Repos de una tarea del director con la ruta de su worktree, para que el implementador reciba rutas de su worktree
 * y nunca del repo real. null si la tarea no existe.
 */
export async function reposDeTarea(cfg, id) {
  const { leerTareas } = await import("./director.mjs");
  const t = leerTareas(cfg).find((x) => x.id === id);
  if (!t) return null;
  return (t.repos ?? []).filter((r) => existsSync(r.ruta)).map((r) => ({ nombre: r.nombre, ruta: r.ruta }));
}

/** Interpreta `<repo>:<ruta>`; con un solo repo, el repo se puede omitir. */
export function resolver(cfg, texto = "") {
  const repos = reposDe(cfg);
  const [a, ...resto] = String(texto).split(":");
  const porNombre = repos.find((r) => r.nombre === a || r.ruta === a);
  if (porNombre) return { repo: porNombre, objetivo: resto.join(":") };
  if (repos.length === 1) return { repo: repos[0], objetivo: texto };
  return { error: `repo desconocido: ${a} (repos: ${repos.map((r) => r.nombre).join(", ")})` };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const valor = (n) => {
    const i = process.argv.indexOf(`--${n}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  // Desde un worktree (fuera del proyecto) no se encuentra la configuración subiendo: --proyecto la indica.
  const cfg = loadConfig(valor("proyecto") ?? process.cwd());
  if (!cfg) {
    console.error("No hay neurodanza.config.json en esta carpeta ni en las de arriba (usa --proyecto <carpeta>).");
    process.exit(2);
  }
  const max = Number(valor("max") ?? cfg.zoom?.maxPorCuadrante ?? 12);
  const conValor = new Set(["--max", "--que", "--tarea", "--proyecto"]);
  const objetivo = process.argv.slice(2).find((x, i, xs) => !x.startsWith("--") && !conValor.has(xs[i - 1]));
  if (valor("que") !== undefined || process.argv.includes("--que")) {
    let repos = null;
    if (valor("tarea")) {
      repos = await reposDeTarea(cfg, valor("tarea"));
      if (!repos) {
        console.error(`No hay una tarea abierta «${valor("tarea")}» en el director.`);
        process.exit(2);
      }
    }
    console.log(preguntar(cfg, valor("que") ?? "", { repos }));
  } else if (!objetivo) console.log(nivel0(cfg, { max }));
  else {
    const r = resolver(cfg, objetivo);
    if (r.error) {
      console.error(r.error);
      process.exit(2);
    }
    console.log(ver(cfg, r.repo, r.objetivo, { max }));
  }
}
