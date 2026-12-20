#!/usr/bin/env node
// neurodanza · ciclo de retroalimentación.
//   node feedback.mjs post  → PostToolUse: lint del archivo recién editado (error = se lo muestra al agente)
//   node feedback.mjs stop  → Stop: no deja terminar si lo cambiado no pasa lint, tipos, pruebas
//                             relacionadas o la definición de terminado del proyecto. La parte que
//                             bloquea corre en paralelo, con caché y con tope (retroalimentacion.topeStopSeg):
//                             lo que no alcanza se corta y pasa al fondo, junto con la suite completa
//                             (lib/fondo.mjs). Las fallas del fondo bloquean el Stop siguiente.
//   node feedback.mjs inicio → SessionStart: autoconfiguración y errores conocidos del proyecto como contexto.
//   node feedback.mjs fin    → SessionEnd: cierra la ronda del panel que haya quedado abierta.
// Todo sale de `neurodanza.config.json`; sin ese archivo no hace nada. Ver docs/05-retroalimentacion.md.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, matchesAny, repoOf } from "../lib/config.mjs";
import { autoconfigurar } from "../lib/autoconfig.mjs";
import { enWorktree, leerTareas } from "../lib/director.mjs";
import { cerrarRondaActiva } from "../panel/panel.mjs";
import { archivoDe, load as loadErrores, registrarEnProyecto, top } from "../lib/errores.mjs";
import { riesgoEnRama } from "../lib/riesgo.mjs";
import { baseDe } from "../lib/base.mjs";
import { changesInBranch, reposSinCommits } from "../lib/cambios.mjs";
import { revisoresPara } from "../lib/ciclo.mjs";
import { aplicar, diffEnRama, porteroPara, recogerAuditorias } from "../lib/portero.mjs";
import { revisionEnStop } from "../lib/revision.mjs";
import { avisoInicio as avisoNoche } from "../lib/noche.mjs";
import { leerRegistro as leerRegistroPruebas, sinRojo } from "../lib/pruebas.mjs";
import { changesOf, firmaActual, firmaCambio, fingerprint, parseStatus, repoFingerprintAsync } from "../lib/firma.mjs";
import { asegurarFondo, idTarea, leerFondo, resumen as resumenFondo, vivo } from "../lib/fondo.mjs";
import { correr } from "../lib/procesos.mjs";
import { fundidas } from "../lib/fusible.mjs";
import { limpiarViejos } from "../lib/agentes.mjs";
import { textoInicio } from "../lib/autoajuste.mjs";
import { ENCABEZADO_RELATO, mensajeRelato, registrarRelato, revisarRegistro } from "../lib/relato.mjs";
import { avisoVigencia, faltantes as faltantesVigencia, leccionesActivas, notaVigencia } from "../lib/vigencia.mjs";
import { avisoReglas } from "../lib/reglas.mjs";
import { cargar as cargarConstructos } from "../lib/constructos.mjs";

export { fingerprint, firmaActual, parseStatus };

/** Margen que el hook Stop se guarda para decidir y responder antes de su tope. */
const MARGEN_STOP_MS = 5000;
const nombrePaso = (p) => (p === "pruebas" ? "pruebas relacionadas" : p === "suite" ? "suite completa" : p);

const norm = (p) => String(p ?? "").replace(/\\/g, "/");
const tail = (s, n = 25) => String(s).split(/\r?\n/).filter((l) => l.trim()).slice(-n).join("\n");

function sh(cmd, cwd, timeout = 240_000) {
  try {
    return { ok: true, out: execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout }) };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ""}${e.stderr ?? ""}`.trim() || String(e.message) };
  }
}

/** ¿Algún archivo cambiado coincide con `repo:glob` (o `glob` = cualquier repo)? */
export function changedMatching(changes, specs = []) {
  const out = [];
  for (const spec of specs) {
    const [repo, glob] = spec.includes(":") ? spec.split(/:(.+)/) : [null, spec];
    for (const [name, files] of Object.entries(changes)) {
      if (repo && repo !== name) continue;
      out.push(...files.filter((f) => matchesAny(f, [glob])).map((f) => `${name}/${f}`));
    }
  }
  return [...new Set(out)];
}

// Con ruta completa: un comando sin ella hace que el agente busque el plugin en todo el disco.
const enLib = (f) => fileURLToPath(new URL(`../lib/${f}`, import.meta.url)).replaceAll("\\", "/");
const PRUEBAS = enLib("pruebas.mjs");
const FONDO = enLib("fondo.mjs");

const quote = (files) => files.map((f) => `"${f}"`).join(" ");
const minor = (v) => String(v).split(".").slice(0, 2).join(".");
const versionOf = (json) => {
  try {
    return JSON.parse(json).version ?? "";
  } catch {
    return "";
  }
};

/** ¿Hay en `dir` un JSON de esta versión que cumpla `ok`? (evaluaciones del panel o de evals) */
export function approvedFor(dir, version, ok) {
  if (!dir || !existsSync(dir)) return false;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    try {
      const e = JSON.parse(readFileSync(join(dir, f), "utf8"));
      if (e.version === version && ok(e)) return true;
    } catch {
      continue;
    }
  }
  return false;
}

/** Riesgo del cambio en la rama (lib/riesgo.mjs), o null si no se pudo calcular. */
function riesgoActual(cfg) {
  try {
    return riesgoEnRama(cfg);
  } catch {
    return null;
  }
}

/**
 * Reglas de la definición de terminado (puras, para poder probarlas).
 * @returns {{hard: string[], soft: string[]}}
 */
export function doneProblems(cfg, changes, ctx) {
  const rf = cfg.retroalimentacion;
  const hard = [];
  const soft = [];
  const v = rf.version;
  if (v && ctx.version && ctx.baseVersion) {
    const src = changedMatching(changes, v.cambios ?? []);
    if (src.length > 0 && ctx.version === ctx.baseVersion) {
      hard.push(`${v.repo}: hay cambios de código y la versión sigue en ${ctx.version} (igual que ${ctx.ramaBase ?? v.ramaBase ?? "la rama base"}). Sube ${v.archivo} (feat → minor, fix → patch).`);
    }
    if (rf.bitacora && ctx.version !== ctx.baseVersion && !ctx.bitacoraExists(rf.bitacora.archivo.replace("{minor}", minor(ctx.version)).replace("{version}", ctx.version))) {
      hard.push(`docs: falta la bitácora de la versión ${minor(ctx.version)} en ${rf.bitacora.ruta}.`);
    }
  }
  const m = rf.migraciones;
  if (m && (changes[m.repo] ?? []).includes(m.schema) && !(changes[m.repo] ?? []).some((f) => matchesAny(f, [m.nuevas]))) {
    hard.push(`${m.repo}: cambió ${m.schema} sin una migración nueva.`);
  }
  const screens = changedMatching(changes, rf.pantallas);
  // Con la app o el navegador fundidos (fusible), el panel no se pudo hacer: queda PENDIENTE, ni aprobado ni
  // reprobado. No bloquea: lo decide el usuario.
  const sinPanel = (ctx.fundidas ?? []).filter((f) => f.capa === "app" || f.capa === "chromium");
  // Proporcionalidad: con riesgo bajo el panel no corre (ciclo.riesgo); se dice, sin bloquear.
  // `ctx.riesgo` puede ser una función: se calcula solo si hace falta (cuesta varias llamadas a git).
  const faltaPanel = screens.length > 0 && ctx.version && !ctx.panelApproved(ctx.version);
  const riesgo = faltaPanel ? (typeof ctx.riesgo === "function" ? ctx.riesgo() : ctx.riesgo) : null;
  const sinPersonas = riesgo && riesgo.plan?.personas === 0;
  if (faltaPanel && sinPersonas) soft.push(`riesgo ${riesgo.nivel} (${riesgo.motivos.join("; ")}): el panel de personas no corre para este cambio.`);
  else if (screens.length > 0 && ctx.version && !ctx.panelApproved(ctx.version)) {
    if (sinPanel.length) soft.push(`panel de personas PENDIENTE: no se pudo verificar ${sinPanel.map((f) => `${f.capa} (${f.motivo})`).join(", ")}. No cuenta como aprobado ni reprobado: pregúntale al usuario cómo sigue.`);
    else hard.push(`panel de personas: cambiaste pantallas y no hay una evaluación aprobada (promedio > ${cfg.panel.umbral}) de la versión ${ctx.version}. Sigue el paso 4 de /neurodanza-feature.`);
  }
  if (screens.length > 0 && rf.guias && changedMatching(changes, [rf.guias]).length === 0) {
    soft.push(`cambiaste pantallas (${screens.slice(0, 3).join(", ")}${screens.length > 3 ? "…" : ""}) sin tocar su guía de usuario. Si cambió lo que ve o hace el usuario, actualízala; si no, ignora este aviso.`);
  }
  // Pruebas primero (ciclo.pruebaPrimero): una prueba nueva o cambiada que nunca se vio en rojo no demuestra nada.
  const modoPrueba = cfg.ciclo?.pruebaPrimero;
  if (modoPrueba && ctx.registroPruebas) {
    const faltan = sinRojo(cfg, changes, ctx.registroPruebas);
    if (faltan.length) {
      const texto = `no se vio la prueba en rojo antes de implementar: ${faltan.slice(0, 3).join(", ")}${faltan.length > 3 ? "…" : ""}. Corre \`node "${PRUEBAS}" rojo --repo <repo> --archivo <prueba>\` con el código anterior (sin tu cambio) para ver que falla, y \`verde\` en vez de \`rojo\` con el cambio.`;
      (modoPrueba === "exigir" ? hard : soft).push(texto);
    }
  }
  const tooling = changedMatching(changes, cfg.evals.vigilar ?? []);
  if (tooling.length > 0 && ctx.version && !ctx.evalsApproved(ctx.version)) {
    soft.push(`evals: cambiaste agentes, personas o skills (${tooling.slice(0, 2).join(", ")}${tooling.length > 2 ? "…" : ""}) y no hay evals aprobadas de la versión ${ctx.version}. Corre /neurodanza-evals.`);
  }
  // Solo cuenta código (repos[].codigo); un AGENTS.md o un README no exigen docs. Los docs ya
  // commiteados en la rama (ctx.docsInBranch) también cuentan.
  const codeChanged = cfg.repos.some(
    (r) => r.nombre !== rf.docs && (changes[r.nombre] ?? []).some((f) => matchesAny(f, r.codigo ?? []) && !matchesAny(f, r.ignorar ?? [])),
  );
  if (rf.docs && codeChanged && (changes[rf.docs] ?? []).length === 0 && !ctx.docsInBranch) {
    soft.push(`docs: hay cambios de código y ninguno en ${rf.docs}. Revisa la definición de terminado.`);
  }
  return { hard, soft };
}

/**
 * ¿Una evaluación del panel cuenta como aprobada? Promedio sobre el umbral, y además: no pendiente (capa
 * fundida) y sin revisores que reprobaron durante la ronda (esa ronda se repite tras la corrección).
 */
export const panelCuenta = (umbral) => (e) => e.aprobado === true && Number(e.promedio) > umbral && e.pendiente !== true && e.revisores !== "reprobados";

/** ¿El repo de docs tiene commits en la rama actual que no están en la rama base? */
function docsCommittedInBranch(cfg) {
  const docs = cfg.repos.find((r) => r.nombre === cfg.retroalimentacion.docs);
  if (!docs) return false;
  const dir = cfg.abs(docs.ruta);
  const r = sh(`git rev-list --count ${baseDe(cfg, docs).ref}..HEAD`, dir, 10_000);
  return r.ok && Number(r.out.trim()) > 0;
}

/**
 * Lint, tipos y pruebas relacionadas de un repo, a la vez y con hora límite (`hasta`). Lo que no termina a
 * tiempo se corta (se mata su árbol) y vuelve en `cortadas`: nunca cuenta como bien. `hecho(paso)` = ya
 * pasó en segundo plano para esta misma firma, así que no se repite.
 */
async function codeChecks(cfg, repo, files, { hasta = Infinity, hecho = () => false } = {}) {
  const dir = cfg.abs(repo.ruta);
  const code = files.filter((f) => matchesAny(f, repo.codigo ?? []) && !matchesAny(f, repo.ignorar ?? []));
  const problems = [];
  const pasos = [];
  const cortadas = [];
  if (code.length === 0) return { problems, pasos, cortadas };
  const lintable = repo.lintGlobs ? code.filter((f) => matchesAny(f, repo.lintGlobs)) : code;
  const none = new RegExp(repo.sinPruebas ?? "No tests found|No test files found", "i");
  const jobs = [];
  const agregar = (paso, comando, n, sinPruebas) => {
    if (hecho(paso)) pasos.push({ repo: repo.nombre, paso, ok: true, ms: 0, fondo: true });
    else jobs.push({ paso, comando, n, sinPruebas });
  };
  if (repo.lint && lintable.length > 0) agregar("lint", repo.lint.replace("{archivos}", quote(lintable)), 25);
  if (repo.tipos) agregar("tipos", repo.tipos, 25);
  if (repo.relacionadas) agregar("pruebas", repo.relacionadas.replace("{archivos}", quote(code)), 30, none);
  const resultados = await Promise.all(
    jobs.map(async (j) => {
      const resta = hasta - Date.now();
      if (resta < 500) return { j, r: { ok: false, cortado: true, ms: 0, out: "" } };
      return { j, r: await correr(j.comando, { cwd: dir, timeoutMs: Math.min(300_000, resta) }) };
    }),
  );
  for (const { j, r } of resultados) {
    if (r.cortado) {
      cortadas.push({ repo: repo.nombre, paso: j.paso, comando: j.comando, cwd: dir });
      pasos.push({ repo: repo.nombre, paso: j.paso, ok: false, cortado: true, ms: r.ms });
      continue;
    }
    const ok = r.ok || Boolean(j.sinPruebas?.test(r.out));
    pasos.push({ repo: repo.nombre, paso: j.paso, ok, ms: r.ms });
    if (!ok) problems.push(`${repo.nombre} · ${nombrePaso(j.paso)}:\n${tail(r.out, j.n)}`);
  }
  return { problems, pasos, cortadas };
}

const cacheFile = (cfg) => join(tmpdir(), `neurodanza-cache-${createHash("sha1").update(cfg.root).digest("hex").slice(0, 12)}.json`);

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

/** Estado de la última verificación, para el mapa en vivo (`neurodanza-mapa`). No falla nunca. */
function writeEstado(cfg, estado) {
  try {
    const dir = cfg.abs(".neurodanza");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "estado.json"), JSON.stringify({ ...estado, at: new Date().toISOString() }, null, 2));
  } catch {
    /* el mapa es opcional */
  }
}

/**
 * Corre los generadores cuyas condiciones se cumplen, en orden y dentro de la hora límite. Los marcados
 * `error` bloquean si fallan; los que no alcanzan se cortan y pasan al fondo.
 */
async function regenerate(cfg, changes, hasta = Infinity) {
  const problems = [];
  const cortadas = [];
  for (const g of cfg.retroalimentacion.regenerar) {
    if (changedMatching(changes, g.cuando ?? []).length === 0) continue;
    const repo = cfg.repos.find((r) => r.nombre === g.en);
    const cwd = repo ? cfg.abs(repo.ruta) : cfg.root;
    const paso = `generador ${g.nombre ?? g.comando}`;
    const resta = hasta - Date.now();
    const r = resta < 500 ? { cortado: true } : await correr(g.comando, { cwd, timeoutMs: Math.min(240_000, resta) });
    if (r.cortado) cortadas.push({ repo: g.en ?? "raíz", paso, comando: g.comando, cwd });
    else if (!r.ok && g.error) problems.push(`${g.nombre ?? g.comando}:\n${tail(r.out)}`);
  }
  return { problems, cortadas };
}

function counter(session) {
  const file = join(tmpdir(), `neurodanza-feedback-${String(session || "x").replace(/[^\w-]/g, "")}.json`);
  let state = { n: 0, sig: "", vistos: [] };
  try {
    state = { n: 0, sig: "", vistos: [], ...JSON.parse(readFileSync(file, "utf8")) };
  } catch {
    state = { n: 0, sig: "", vistos: [] };
  }
  const guardar = () => writeFileSync(file, JSON.stringify(state));
  return {
    n: state.n,
    sig: state.sig,
    /** Cuántas veces seguidas el relato devolvió el informe en esta sesión. */
    relato: state.relato ?? 0,
    ponerRelato: (v) => {
      state.relato = v;
      guardar();
    },
    set: (v, sig = "") => {
      Object.assign(state, { n: v, sig });
      guardar();
    },
    /** Los avisos que esta sesión todavía no mostró. */
    nuevos: (avisos) => {
      const out = avisos.filter((x) => !state.vistos.includes(x));
      state.vistos = [...state.vistos, ...out].slice(-50);
      return out;
    },
  };
}

function versionContext(cfg) {
  const v = cfg.retroalimentacion.version;
  if (!v) return { version: "", baseVersion: "" };
  const repo = cfg.repos.find((r) => r.nombre === v.repo);
  if (!repo) return { version: "", baseVersion: "" };
  const dir = cfg.abs(repo.ruta);
  const file = join(dir, v.archivo);
  const version = existsSync(file) ? versionOf(readFileSync(file, "utf8")) : "";
  // Sin una rama base no hay con qué comparar la versión: no se exige subirla.
  const b = baseDe(cfg, repo, v.ramaBase);
  const base = b.origen === "ninguna" ? { ok: false } : sh(`git show ${b.nombre ?? b.ref}:${v.archivo}`, dir, 10_000);
  return { version, baseVersion: base.ok ? versionOf(base.out) : "", ramaBase: b.nombre ?? b.ref };
}

async function stop(cfg, event) {
  const t0 = Date.now();
  // Hora límite de la parte que bloquea: lo que no termine antes se corta y pasa al fondo.
  const tope = (cfg.retroalimentacion.topeStopSeg ?? 90) * 1000;
  const hasta = t0 + tope - MARGEN_STOP_MS;
  // La ronda en vivo NO se cierra aquí: las personas corren en segundo plano y siguen probando
  // después de que termina el turno principal. Se cierra con `calificar`, con otra ronda, al terminar
  // la sesión (`fin`) o tras 20 minutos sin mensajes.
  const changes = changesOf(cfg);
  const c = counter(event.session_id);
  const relato = relatoDelTurno(cfg, event, c);
  if (Object.values(changes).every((f) => f.length === 0)) {
    writeEstado(cfg, { fase: "sin cambios", pasos: [], problemas: relato.problema ? 1 : 0, ms: Date.now() - t0 });
    if (!relato.problema) {
      if (relato.nota) process.stdout.write(JSON.stringify({ systemMessage: `neurodanza: ${relato.nota}` }));
      return c.set(0);
    }
    return responder(cfg, event, c, [relato.problema], [], []);
  }

  const touched = cfg.repos.filter((r) => (changes[r.nombre] ?? []).length > 0);
  // Firmas de todos los repos a la vez (git en paralelo): misma firma = mismo resultado.
  const firmas = Object.fromEntries(await Promise.all(touched.map(async (r) => [r.nombre, await repoFingerprintAsync(cfg, r, changes[r.nombre])])));
  const firma = firmaCambio(firmas);
  const hard = [];
  const notas = [];

  // 1. Lo que verificó el fondo para ESTE cambio: sus fallas bloquean; lo que ya pasó no se repite.
  const previo = leerFondo(cfg);
  const antes = resumenFondo(previo, firma, vivo(previo?.pid));
  for (const t of antes.fallas) hard.push(`${t.repo} · ${nombrePaso(t.paso)} (en segundo plano)${t.estado === "cortada" ? ": se acabó el tiempo del fondo" : ""}:\n${t.salida ?? ""}`);
  const okFondo = new Set(antes.ok.map((t) => idTarea(t.repo, t.paso)));

  // 2. Parte bloqueante: generadores, y lint, tipos y pruebas relacionadas en paralelo por repo, con caché.
  const gen = await regenerate(cfg, changes, hasta);
  hard.push(...gen.problems);
  const useCache = cfg.retroalimentacion.cache !== false;
  const cache = useCache ? readJson(cacheFile(cfg), {}) : {};
  const results = await Promise.all(
    touched.map(async (repo) => {
      const sig = firmas[repo.nombre];
      const prev = cache[repo.nombre];
      if (useCache && prev?.sig === sig) return { problems: prev.problems, pasos: prev.pasos.map((p) => ({ ...p, cache: true })), cortadas: [] };
      const r = await codeChecks(cfg, repo, changes[repo.nombre], { hasta, hecho: (paso) => okFondo.has(idTarea(repo.nombre, paso)) });
      // Solo se guarda un resultado completo: lo cortado no se sabe si pasa.
      if (useCache && r.cortadas.length === 0) cache[repo.nombre] = { sig, problems: r.problems, pasos: r.pasos };
      return r;
    }),
  );
  const pasos = results.flatMap((r) => r.pasos);
  hard.push(...results.flatMap((r) => r.problems));
  if (useCache) {
    try {
      writeFileSync(cacheFile(cfg), JSON.stringify(cache));
    } catch {
      /* sin caché sigue funcionando */
    }
  }

  // 3. Fondo: la suite completa de cada repo tocado y lo que no alcanzó a correr.
  const cortadas = [...gen.cortadas, ...results.flatMap((r) => r.cortadas)];
  const suites = touched
    .filter((r) => r.suite && (changes[r.nombre] ?? []).some((f) => matchesAny(f, r.codigo ?? []) && !matchesAny(f, r.ignorar ?? [])))
    .map((r) => ({ repo: r.nombre, paso: "suite", comando: r.suite, cwd: cfg.abs(r.ruta) }));
  let fondo = previo;
  if (suites.length || cortadas.length) {
    try {
      fondo = asegurarFondo(cfg, firma, [...suites, ...cortadas]);
    } catch (e) {
      notas.push(`no pude lanzar el segundo plano: ${e.message}`);
    }
  }
  const ahora = resumenFondo(fondo, firma, vivo(fondo?.pid));
  if (cortadas.length) notas.push(`no alcanzó a correr dentro del tope de ${Math.round(tope / 1000)} s: ${cortadas.map((t) => `${t.repo} · ${nombrePaso(t.paso)}`).join(", ")}. Sigue en segundo plano; si falla, bloquea el próximo Stop.`);
  if (!antes.fallas.length && ahora.pendientes.length) notas.push(`en segundo plano (no bloquea): ${ahora.pendientes.map((t) => `${t.repo} · ${nombrePaso(t.paso)}`).join(", ")}. Antes de cerrar el ciclo: \`node "${FONDO}" esperar\`.`);

  const { version, baseVersion, ramaBase } = versionContext(cfg);
  const umbral = cfg.panel.umbral;
  const capasFundidas = fundidas(cfg);
  for (const f of capasFundidas) notas.push(`no se pudo verificar: ${f.capa} (${f.motivo}). No se reintenta en este ciclo.`);
  // Un repo sin commits muestra todo como nuevo: sin base no se le exigen panel, versión ni evals (se avisa una vez).
  const sinCommits = reposSinCommits(cfg);
  const cambiosFin = Object.fromEntries(Object.entries(changes).filter(([repo]) => !sinCommits.includes(repo)));
  const done = doneProblems(cfg, cambiosFin, {
    version,
    baseVersion,
    ramaBase,
    bitacoraExists: (name) => existsSync(join(cfg.abs(cfg.retroalimentacion.bitacora.ruta), name)),
    panelApproved: (ver) => approvedFor(cfg.abs(cfg.panel.evaluaciones), ver, panelCuenta(umbral)),
    evalsApproved: (ver) => approvedFor(cfg.abs(cfg.evals.informes), ver, (e) => e.informe?.aprobado === true),
    docsInBranch: docsCommittedInBranch(cfg),
    fundidas: capasFundidas,
    riesgo: () => riesgoActual(cfg),
    registroPruebas: leerRegistroPruebas(cfg),
  });
  hard.push(...done.hard);
  const sinBase = touched.filter((r) => !sinCommits.includes(r.nombre) && existsSync(join(cfg.abs(r.ruta), ".git")) && baseDe(cfg, r).origen === "ninguna").map((r) => r.nombre);
  if (sinBase.length) done.soft.push(`${sinBase.join(", ")}: no encontré una rama base (develop, main, la principal del remoto…), así que reviso solo lo que no está en commit. Si usas otra, dila en repos[].ramaBase.`);
  if (sinCommits.length) done.soft.push(`${sinCommits.join(", ")}: sin commits todavía, así que todo aparece como nuevo y no hay con qué comparar. El panel, la versión y las evals no se exigen ahí hasta el primer commit (lint, tipos y pruebas sí corren).`);
  // Portero (ciclo.portero.activo): lo que encontraron sus auditorías se corrige; si el cambio pasa todo, decide si
  // el revisor de un cambio medio hace falta. Revisión en el Stop (ciclo.revisionEnStop.activo): después corre los
  // revisores que quedaron y los espera mientras haya tiempo. Si no hay tiempo de sobra, no decide ni revisa.
  const conPortero = !!cfg.ciclo?.portero?.activo;
  const conRevision = !!cfg.ciclo?.revisionEnStop?.activo;
  if (conPortero) {
    const aud = recogerAuditorias(cfg);
    hard.push(...aud.problemas);
    if (aud.aviso) notas.push(aud.aviso);
  }
  if ((conPortero || conRevision) && !hard.length && hasta - Date.now() > 15_000) {
    try {
      const r0 = riesgoEnRama(cfg, null, { revisores: revisoresPara(cfg, changesInBranch(cfg)).lanzar });
      const diff = diffEnRama(cfg);
      const p = conPortero ? await porteroPara(cfg, r0, { diff, timeoutMs: Math.min(60_000, hasta - Date.now() - 5000) }) : null;
      if (p?.decision === "omitir" && !p.guardada) notas.push(`portero: este cambio medio no lleva revisor (${String(p.motivo).replace(/\.$/, "")})${p.auditoria ? "; se audita en segundo plano" : ""}.`);
      if (conRevision) {
        const rv = await revisionEnStop(cfg, aplicar(r0, p), { diff, hasta: hasta - 2000 });
        hard.push(...rv.problemas);
        notas.push(...rv.notas);
      }
    } catch {
      /* sin portero ni revisión en el Stop, el agente lanza los revisores */
    }
  }
  // El relato va al final: con un problema antes, el portero y la revisión no corren; el relato no los frena.
  if (relato.problema) hard.push(relato.problema);
  if (relato.nota) notas.push(relato.nota);
  writeEstado(cfg, { fase: "verificar", pasos, problemas: hard.length, avisos: done.soft.length, cortadas: cortadas.length, fondo: { firma, estado: ahora.estado, pendientes: ahora.pendientes.length }, ms: Date.now() - t0 });
  // Los avisos son para el usuario: van en systemMessage, una vez por sesión. Con decision "block" obligaban al
  // agente a dar otra vuelta en cada turno (ver docs/27-costo.md).
  return responder(cfg, event, c, hard, notas, c.nuevos(done.soft));
}

/**
 * Relato (lib/relato.mjs): lo que el informe final afirma sin evidencia en el registro de la sesión. Devuelve el
 * problema para el agente, o una nota cuando ya se devolvió `relato.maxBloqueos` veces seguidas (no insiste más).
 */
function relatoDelTurno(cfg, event, c) {
  if (cfg.relato?.activo === false || !event.last_assistant_message || !event.transcript_path) return {};
  try {
    const r = revisarRegistro(event.transcript_path, event.last_assistant_message, { raiz: cfg.root });
    registrarRelato(cfg, { sesion: event.session_id, quien: "principal", ...r });
    if (!r.sinEvidencia.length) {
      if (c.relato) c.ponerRelato(0);
      return {};
    }
    const max = cfg.relato?.maxBloqueos ?? 2;
    if (c.relato >= max) return { nota: `relato: el informe sigue con ${r.sinEvidencia.length} afirmación(es) sin evidencia en el registro tras ${max} intentos; revísalas a mano.` };
    c.ponerRelato(c.relato + 1);
    return { problema: mensajeRelato(r.sinEvidencia) };
  } catch {
    return {};
  }
}

/** Responde al Stop: bloquea con los problemas (hasta `maxBloqueos` seguidos iguales) o deja terminar con las notas. */
function responder(cfg, event, c, hard, notas, avisos) {
  const max = cfg.retroalimentacion.maxBloqueos;
  const info = notas.length || avisos.length ? `neurodanza: ${[...notas, ...avisos].join(" · ")}` : "";
  if (hard.length === 0) {
    if (info) process.stdout.write(JSON.stringify({ systemMessage: info }));
    return c.set(0);
  }
  // Los mismos problemas seguidos suman intentos; si cambian, se empieza de nuevo.
  const sig = hard.join("\n");
  const n = sig === c.sig ? c.n : 0;
  if (hard.length > 0 && n >= max) {
    // Tras `maxBloqueos` intentos con los mismos problemas, deja terminar (avisa una sola vez)
    // hasta que cambien. Antes volvía a 0 y bloqueaba otra vez sin fin.
    if (n === max) process.stdout.write(JSON.stringify({ systemMessage: `neurodanza: siguen ${hard.length} problema(s) tras ${max} intentos; revisa a mano.` }));
    c.set(max + 1, sig);
    return;
  }
  c.set(hard.length > 0 ? n + 1 : n, sig);
  // El relato no va a errores conocidos: cada informe es distinto y no tiene una solución que recordar.
  const deRelato = hard.filter((h) => h.startsWith(ENCABEZADO_RELATO));
  const reason = ["Antes de terminar, corrige esto (neurodanza):", ...registrarEnProyecto(cfg, hard.filter((h) => !deRelato.includes(h)), event.session_id).map((h) => `✖ ${h}`), ...deRelato, ...notas.map((x) => `ℹ ${x}`)].join("\n\n");
  process.stdout.write(JSON.stringify({ decision: "block", reason, ...(avisos.length ? { systemMessage: `neurodanza: ${avisos.join(" · ")}` } : {}) }));
}

async function post(cfg, event) {
  if (!cfg.retroalimentacion.lintAlEditar) return;
  const file = norm(event?.tool_input?.file_path ?? event?.tool_input?.notebook_path ?? "");
  let at = file ? repoOf(cfg, file) : null;
  if (!at && file) {
    // Archivo en el worktree de una tarea del modo director: lint con la configuración de su repo, ahí mismo.
    const w = enWorktree(leerTareas(cfg), file);
    const repo = w && cfg.repos.find((r) => r.nombre === w.repo.nombre);
    if (repo) at = { repo, dir: w.repo.ruta, rel: w.rel };
  }
  if (!at || !at.repo.lint) return;
  const { repo, rel } = at;
  if (!matchesAny(rel, repo.codigo ?? []) || matchesAny(rel, repo.ignorar ?? [])) return;
  if (repo.lintGlobs && !matchesAny(rel, repo.lintGlobs)) return;
  const r = await correr(repo.lint.replace("{archivos}", `"${rel}"`), { cwd: at.dir, timeoutMs: 50_000 });
  if (r.cortado) return; // el lint de un archivo no debería tardar tanto: el Stop lo vuelve a correr
  if (!r.ok) {
    const [msg] = registrarEnProyecto(cfg, [`${repo.nombre} · lint:\n${tail(r.out)}`], event.session_id);
    process.stderr.write(`Lint de ${repo.nombre}/${rel}:\n${msg.split("\n").slice(1).join("\n")}\n`);
    process.exit(2);
  }
}

/** Contexto de inicio con los errores conocidos más útiles (vacío si no hay). */
export function contextoErrores(list, viejas = {}) {
  if (!list.length) return "";
  const lines = list.map((e) => `- [${e.firma}] ${e.categoria} (${e.veces}×): ${e.patron.slice(0, 140)}${e.solucion ? `\n  Solución: ${e.solucion}${notaVigencia(viejas[e.firma])}` : " (sin solución anotada)"}`);
  return ["neurodanza · errores conocidos de este proyecto (si aparece uno, aplica su solución antes de investigar de cero):", ...lines].join("\n");
}

/**
 * Lecciones activas (a prueba o aprobadas) del agente principal, que nacen de la telemetría (autoajuste): los
 * subagentes las reciben por el operador; el principal, al iniciar.
 */
export function leccionesPrincipal(cfg) {
  try {
    const data = JSON.parse(readFileSync(cfg.abs(join(cfg.constructos?.carpeta ?? ".neurodanza/constructos", "constructos.json")), "utf8"));
    const ls = (data.constructos?.principal?.lecciones ?? []).filter((l) => l.estado === "a prueba" || l.estado === "aprobada").slice(0, 5);
    const viejas = ls.length ? faltantesVigencia(cfg) : {};
    return ls.length ? ["neurodanza · lecciones de este proyecto (salen de lo que pasó en sesiones anteriores):", ...ls.map((l) => `- ${l.texto}${notaVigencia(viejas[`principal:${l.etiqueta}`])}`)].join("\n") : "";
  } catch {
    return "";
  }
}

/** Fin de la sesión (SessionEnd): una ronda del panel que quedó abierta ya no la sigue nadie. */
function fin(cfg) {
  try {
    if (cerrarRondaActiva(cfg.root, "terminó la sesión")) process.stderr.write("neurodanza: cerré la ronda del panel que quedó abierta.\n");
  } catch {
    /* el panel es opcional */
  }
}

/** Resultado del fondo para el cambio actual, al iniciar la sesión (vacío si no hay nada que decir). */
function informeFondoInicio(cfg) {
  try {
    const e = leerFondo(cfg);
    if (!e) return "";
    const r = resumenFondo(e, firmaActual(cfg), vivo(e.pid));
    if (r.estado === "falla") return `neurodanza · en segundo plano falló para el cambio actual (el próximo Stop lo bloquea):\n${r.fallas.map((t) => `✖ ${t.repo} · ${nombrePaso(t.paso)}:\n${t.salida ?? ""}`).join("\n")}`;
    if (r.estado === "corriendo") return `neurodanza · sigue en segundo plano: ${r.pendientes.map((t) => `${t.repo} · ${nombrePaso(t.paso)}`).join(", ")} (no bloquea).`;
    return "";
  } catch {
    return "";
  }
}

/**
 * Una línea al iniciar (se paga en cada vuelta, por eso corta): cómo ubicarse con una sola pregunta y leer solo
 * rangos. Medido en docs/31: −38 % y −55 % de USD con 12 de 12 arreglos. `zoom.pregunta: false` la quita.
 */
export function avisoZoom(cfg) {
  if (cfg.zoom?.pregunta === false) return "";
  return `neurodanza · para ubicarte en el código, antes de Grep o Read amplios: \`node "${enLib("zoom.mjs")}" --que "<palabras del pedido>"\`. En una llamada da las funciones probables con su rango de líneas y a qué llaman. Lee solo esos rangos (Read con offset y limit, varios a la vez): alcanza para editar.`;
}

function inicio(cfg, event) {
  // Deja el proyecto listo (.gitignore, aviso de permisos) y carga los errores conocidos.
  const auto = autoconfigurar(cfg, event?.cwd ?? process.cwd());
  limpiarViejos(cfg);
  const errores = cfg.errores?.activo === false ? "" : contextoErrores(top(loadErrores(archivoDe(cfg)), cfg.errores?.alIniciar ?? 5), faltantesVigencia(cfg));
  // Vigencia: lo que la memoria nombra y ya no existe, desde la última revisión (si cambió algo, revisa en el fondo).
  let vigencia = "";
  try {
    vigencia = avisoVigencia(cfg, { lecciones: leccionesActivas(cargarConstructos(cfg)), errores: Object.values(loadErrores(archivoDe(cfg)).errores ?? {}) });
  } catch {
    /* la vigencia es una ayuda */
  }
  // Reglas de revisión todavía en la config: proponer pasarlas a REVIEW.md (la fuente única).
  let reglas = "";
  try {
    reglas = avisoReglas(cfg);
  } catch {
    /* es una ayuda */
  }
  // Autoajuste: la pasada del día corre en segundo plano (no demora el inicio); aquí solo se leen sus propuestas.
  let ajuste = "";
  try {
    ajuste = textoInicio(cfg);
  } catch {
    /* el autoajuste es una ayuda */
  }
  // Turno de noche: el resumen de la última noche, una sola vez.
  let noche = "";
  try {
    noche = avisoNoche(cfg);
  } catch {
    /* el turno de noche es una ayuda */
  }
  const contexto = [auto.contexto, avisoZoom(cfg), informeFondoInicio(cfg), vigencia, reglas, errores, leccionesPrincipal(cfg), ajuste, noche].filter(Boolean).join("\n\n");
  const out = {};
  if (auto.mensaje) out.systemMessage = auto.mensaje;
  if (contexto) out.hookSpecificOutput = { hookEventName: "SessionStart", additionalContext: contexto };
  if (Object.keys(out).length) process.stdout.write(JSON.stringify(out));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let event = {};
  try {
    event = JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    event = {};
  }
  let cfg = null;
  try {
    cfg = loadConfig(event.cwd ?? process.cwd());
  } catch (e) {
    process.stderr.write(`neurodanza: ${e.message}\n`);
    process.exit(0);
  }
  if (!cfg) process.exit(0);
  if (process.argv[2] === "post") await post(cfg, event);
  else if (process.argv[2] === "stop") await stop(cfg, event);
  else if (process.argv[2] === "inicio") inicio(cfg, event);
  else if (process.argv[2] === "fin") fin(cfg);
}
