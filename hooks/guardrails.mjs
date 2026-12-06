#!/usr/bin/env node
// neurodanza · barreras (hook PreToolUse). Lee el evento por stdin; si la acción está prohibida
// sale con código 2 y el motivo en stderr (Claude Code la bloquea y le muestra el motivo al agente).
// Sin `neurodanza.config.json` en el proyecto no hace nada. Ver docs/04-barreras.md.
import { existsSync, readFileSync } from "node:fs";
import { basename, isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, matchesAny, repoOf } from "../lib/config.mjs";
import { enWorktree, fueraDeContrato, leerModo, leerTareas } from "../lib/director.mjs";
import { MENSAJE_CORTE, mensajeCuarentena, registrarPaso, registrarRechazo, revisarLatidos, terminar, tocaRevisar } from "../lib/agentes.mjs";
import { asociarAgente, decidirFigura, manoDe, tocaProtegido } from "../lib/figuras.mjs";
import { recordar } from "../lib/operador.mjs";
import { registrarEnProyecto } from "../lib/errores.mjs";
import { ampliaTope, topeAlcanzado } from "../lib/gasto.mjs";
import { estadoReservadoEn, MOTIVO_RESERVADO } from "../lib/incidencias.mjs";
import { comentariosProhibidos, EXTENSIONES as EXT_CODIGO, textoRechazo } from "../lib/comentarios.mjs";
import { relatoSubagente } from "../lib/relato.mjs";

const PILAS_CLI = fileURLToPath(new URL("../lib/pilas.mjs", import.meta.url)).replace(/\\/g, "/");

const CICLO_CLI = fileURLToPath(new URL("../lib/ciclo.mjs", import.meta.url)).replace(/\\/g, "/");

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);
const AI_ATTRIBUTION = /co-authored-by:|generated with \[?claude|🤖 generated/i;

const norm = (p) => String(p ?? "").replace(/\\/g, "/");

/** Texto que escribe una herramienta de edición. */
function written(input) {
  if (typeof input.content === "string") return input.content;
  if (typeof input.new_string === "string") return input.new_string;
  if (Array.isArray(input.edits)) return input.edits.map((e) => e?.new_string ?? "").join("\n");
  if (typeof input.new_source === "string") return input.new_source;
  return "";
}

/** Quita cuerpos de heredoc (texto que se escribe, no se ejecuta). */
export const withoutHeredocs = (cmd) => cmd.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s|$)/g, "<<heredoc");
/** Quita lo que va entre comillas (mensajes, echo). */
export const withoutQuotes = (cmd) => cmd.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, "''");

/** Reglas de comandos que vienen con el plugin (se pueden apagar en la configuración). */
function baseShellRules(b) {
  const rules = [];
  if (b.borradosRaiz) {
    rules.push([/\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\s+(\/|~|\/[a-z]\/?|[a-z]:[\\/]?)(\s|$)/i, "`rm -rf` sobre una ruta raíz está prohibido.", "bare"]);
    rules.push([/remove-item\b.*-recurse.*\s([a-z]:\\?|~|\/)(\s|$)/i, "Borrado recursivo de una ruta raíz está prohibido.", "bare"]);
  }
  if (b.secretos) {
    // Cualquier .env* que se lea por la terminal, salvo los permitidos (.env.example…).
    const allowed = new Set(b.secretosPermitidos.map((x) => x.toLowerCase()));
    const readsSecret = {
      test: (cmd) =>
        [...cmd.matchAll(/(?:cat|type|get-content|less|more|head|tail)\s+[^|;&]*?(\.env[\w.-]*)/gi)].some((m) => !allowed.has(m[1].toLowerCase())),
    };
    rules.push([readsSecret, "Los archivos .env tienen secretos: no se leen. Usa el .env de ejemplo.", "raw"]);
  }
  return rules;
}

/** ¿La ruta o el glob de una búsqueda apunta a un .env con secretos? */
export function secretoEnBusqueda(p, permitidos = []) {
  return norm(p)
    .split(/[/,{} ]+/)
    .some((x) => /^[*!]*[.]env([.].+|[*]+)?$/.test(x) && !x.startsWith("!") && !permitidos.includes(x));
}

/** Un juez no nace de un fork: heredaría la conversación, con las conclusiones de quien hizo el cambio. */
export function forkDeJuez(input) {
  if (!/^fork$/i.test(String(input?.subagent_type ?? ""))) return null;
  const t = `${input.description ?? ""} ${input.name ?? ""} ${input.prompt ?? ""}`;
  const porNombre = /(revisor|especialista)-(coherencia|permisos|ui|docs|a11y|datos|rendimiento)|persona-evaluadora|\bcr[ií]tico del pedido\b/i.test(t) || /^(revisor|fantasma|persona evaluadora|cr[ií]tico|juez)/i.test(t.trim());
  // También sin nombre: juzgar un cambio, un plan o un pedido («revisa el diff», «evalúa si el cambio está bien»,
  // «dame tu veredicto»). Investigar («revisa los logs», «por qué falla la prueba») no es juzgar.
  const juzga = /(?<![\p{L}])(revis[aeá]\p{L}*|review\p{L}*|eval[uú]\p{L}*|califica\p{L}*|juzga\p{L}*|audita\p{L}*|critica\p{L}*|objeta\p{L}*|aprueba\p{L}*|reprueba\p{L}*)[^.\n]{0,60}?(?<![\p{L}])(cambios?|diff|implementaci[oó]n|pull request|PR|commit|plan|pedido|propuesta|soluci[oó]n|trabajo hecho)(?![\p{L}])/iu.test(t) || /(?<![\p{L}])(veredicto|segunda opini[oó]n|como juez|como cr[ií]tico|abogado del diablo)(?![\p{L}])/iu.test(t);
  if (!porNombre && !juzga) return null;
  return "neurodanza: un juez (revisor, persona, especialista, fantasma o crítico) no se lanza como fork, porque heredaría la conversación con las conclusiones de quien hizo el cambio. Usa su propio tipo de agente (p. ej. subagent_type: neurodanza:revisor-permisos) y dale el pedido textual y el cambio. Si el fork no juzga, sino que investiga, dilo así en el encargo.";
}

/** Comandos que modifican archivos o el repo (el director no los usa: delega). */
const MUTA = [
  /\bsed\s+(-[a-z]*\s+)*-[a-z]*i/i,
  /\bperl\s+-[a-z]*i/i,
  /\btee\b/i,
  /(^|[^\d&>])>{1,2}\s*(?!\/dev\/null\b|&|\$null\b|nul\b)[^\s|;&]/i,
  /\b(rm|mv|cp|del|rmdir|mkdir|touch|Remove-Item|Move-Item|Copy-Item|Set-Content|Add-Content|Out-File|New-Item)\b/i,
  /\bgit\s+(apply|am|checkout|switch|restore|reset|merge|rebase|cherry-pick|stash|clean|revert)\b/i,
  /\b(npm|pnpm|yarn|bun)\s+(add|install|i|remove|rm|uninstall|up|update|upgrade)\b/i,
  /\b(prettier|biome)\b.*--write\b|\beslint\b.*--fix\b/i,
];

/** ¿El comando modifica archivos? (sobre el comando sin comillas ni heredocs) */
export const modifica = (cmd) => MUTA.some((re) => re.test(withoutQuotes(withoutHeredocs(cmd))));

/**
 * Reglas del modo director (`lib/director.mjs`). El agente principal no edita ni corre comandos que
 * modifiquen archivos: delega. Un subagente edita solo en el worktree de su tarea y dentro de los
 * archivos de su contrato.
 */
function directorCheck(event, cfg, ctx, file, wt) {
  const tool = event?.tool_name ?? "";
  const principal = !event?.agent_id;
  // El plan y el estado (.neurodanza/) sí; los worktrees de las tareas (aunque vivan en .neurodanza/wt) no.
  const plan = (p) => {
    const r = norm(isAbsolute(p) ? relative(cfg.root, p) : p);
    return !wt && r.startsWith(".neurodanza/") && !r.startsWith(".neurodanza/wt/");
  };
  if (ctx.modo?.activo && principal) {
    if (EDIT_TOOLS.has(tool) && file && !plan(file))
      return "Modo director: el agente principal no edita código. Delega: `director.mjs preparar --tarea …` y lanza un `implementador` con el contrato (solo el plan en .neurodanza/ se edita aquí). Si el usuario pide editar a mano: `director.mjs desactivar`.";
    if (SHELL_TOOLS.has(tool)) {
      const cmd = String(event?.tool_input?.command ?? "");
      if (!/director\.mjs|ciclo\.mjs|errores\.mjs|panel\.mjs/.test(cmd) && modifica(cmd))
        return "Modo director: ese comando modifica archivos y el agente principal solo dirige. Delega la tarea en un `implementador` (o corre `director.mjs integrar` para traer su trabajo). Lint, tipos, pruebas, git status/diff/log/add/commit sí se permiten.";
    }
  }
  if (!EDIT_TOOLS.has(tool) || !file) return null;
  if (wt) {
    const fuera = fueraDeContrato(wt.repo.nombre, [wt.rel], wt.tarea.archivos ?? {});
    if (fuera.length) {
      const suyos = Object.entries(wt.tarea.archivos ?? {}).map(([r, g]) => `${r}: ${g.join(", ")}`).join(" · ");
      return `Fuera del contrato de la tarea ${wt.tarea.id}: ${wt.repo.nombre}/${wt.rel}. Tus archivos: ${suyos}. Si de verdad hace falta tocarlo, no lo hagas: dilo en «pendiente» de tu respuesta y el director decide.`;
    }
    return null;
  }
  if (ctx.modo?.activo && !principal && repoOf(cfg, file) && ctx.tareas.length)
    return "Modo director: los subagentes no editan el repo real. Trabaja en el worktree de tu tarea (la ruta está en tu contrato).";
  return null;
}

/**
 * Decide si una llamada de herramienta se permite.
 * @param {object} event evento de Claude Code ({ tool_name, tool_input, agent_id? })
 * @param {object} cfg configuración cargada (loadConfig)
 * @param {(p: string) => boolean} [exists]
 * @param {{ modo: { activo: boolean }, tareas: object[] }} [ctx] estado del modo director (por defecto, se lee del proyecto)
 * @returns {string | null} motivo del bloqueo, o null si se permite
 */
export function check(event, cfg, exists = existsSync, ctx = null) {
  const b = cfg.barreras;
  const tool = event?.tool_name ?? "";
  const input = event?.tool_input ?? {};
  ctx ??= { modo: leerModo(cfg), tareas: leerTareas(cfg) };
  const file = input.file_path ?? input.notebook_path ?? input.path;
  // Un archivo en el worktree de una tarea se juzga como su par en el repo real.
  const wt = file && ctx.tareas.length ? enWorktree(ctx.tareas, file) : null;
  const realRepo = wt ? cfg.repos.find((r) => r.nombre === wt.repo.nombre) : null;
  const real = wt && realRepo ? join(cfg.abs(realRepo.ruta), wt.rel) : file;
  const rel = real ? norm(isAbsolute(real) ? relative(cfg.root, real) : real) : "";

  const director = directorCheck(event, cfg, ctx, file, wt);
  if (director) return director;
  const isSecret = (p) => /^\.env(\..+)?$/.test(basename(norm(p))) && !b.secretosPermitidos.includes(basename(norm(p)));
  const exempt = (p) => matchesAny(norm(p), b.exentos ?? []);

  if (b.secretos && tool === "Read" && file && isSecret(file)) return `${basename(norm(file))} tiene secretos: no se lee.`;

  if (b.secretos && tool === "Grep" && [input.path, input.glob].some((p) => p && secretoEnBusqueda(p, b.secretosPermitidos))) return "Los archivos .env tienen secretos: no se buscan con Grep.";
  if (tool === "Agent" || tool === "Task") return forkDeJuez(input);

  if (EDIT_TOOLS.has(tool) && file) {
    if (b.secretos && isSecret(file)) return `${basename(norm(file))} tiene secretos: no se edita desde Claude. Pídele el cambio al usuario.`;
    for (const r of b.rutasProtegidas) {
      if (matchesAny(rel, [r.glob ?? r])) return r.motivo ?? `${rel} está protegido en neurodanza.config.json (barreras.rutasProtegidas).`;
    }
    if (b.migracionesInmutables && matchesAny(rel, [b.migracionesInmutables]) && exists(file)) {
      return "Esa migración ya existe (puede estar aplicada): no se edita. Crea una migración nueva.";
    }
    if (b.firmasIA && !exempt(rel) && AI_ATTRIBUTION.test(written(input))) return "Atribución de IA (Co-Authored-By / «Generated with Claude»): no va en el código.";
    // Comentarios nuevos que no van (barreras.comentarios): se comparan con lo que ya había.
    if (b.comentarios && tool !== "NotebookEdit" && EXT_CODIGO.test(rel) && !exempt(rel)) {
      const modo = b.comentarios === true ? "estricto" : b.comentarios;
      let antes = "";
      if (tool === "Write") {
        try {
          antes = exists(file) ? readFileSync(file, "utf8") : "";
        } catch {
          antes = "";
        }
      } else antes = typeof input.old_string === "string" ? input.old_string : (input.edits ?? []).map((e) => e?.old_string ?? "").join("\n");
      const malos = comentariosProhibidos(antes, written(input), modo);
      if (malos.length) return textoRechazo(malos, modo);
    }
  }

  if (SHELL_TOOLS.has(tool)) {
    const cmd = String(input.command ?? "");
    if (b.firmasIA && /\bgit\b.*\bcommit\b/.test(cmd) && AI_ATTRIBUTION.test(cmd)) return "El commit lleva atribución de IA (Co-Authored-By): quítala.";
    const raw = withoutHeredocs(cmd);
    const bare = withoutQuotes(raw);
    const project = b.comandosProhibidos.map((c) => [new RegExp(c.patron, "i"), c.motivo, c.alcance ?? "bare"]);
    for (const [re, why, scope] of [...baseShellRules(b), ...project]) if (re.test(scope === "raw" ? raw : bare)) return why;
    const largo = comandoLargo(bare, input, cfg);
    if (largo) return largo;
  }
  return null;
}

/** ¿El comando ya trae un límite? (timeout de la herramienta acotado, segundo plano o envuelto en `timeout`) */
export function acotado(cmd, input, maxSeg) {
  const t = Number(input?.timeout);
  if (Number.isFinite(t) && t > 0 && t <= maxSeg * 1000) return true;
  if (input?.run_in_background === true) return true;
  // `timeout [opciones] <duración> <comando>` (GNU coreutils, también en Git Bash) o `-Timeout N` en PowerShell.
  return /^\s*(timeout|gtimeout)\b[^|;&]*?\s\d+(\.\d+)?[smhd]?\s+\S/.test(cmd) || /-Timeout(Sec)?\s+\d+/i.test(cmd);
}

/**
 * Comando que puede no terminar (servidor, modo watch, suite completa) sin límite: devuelve el motivo
 * del rechazo con la forma exacta de correrlo, o null.
 */
export function comandoLargo(cmd, input, cfg) {
  const tc = cfg.barreras.timeoutComandos;
  if (!tc?.activo) return null;
  const hit = (tc.largos ?? []).find((l) => {
    try {
      return new RegExp(l.patron ?? l, "i").test(cmd);
    } catch {
      return false;
    }
  });
  if (!hit || acotado(cmd, input, tc.maxSeg)) return null;
  const ms = tc.maxSeg * 1000;
  const levantar = cfg.app?.levantar;
  const tipo = hit.tipo ?? "largo";
  if (tipo === "servidor")
    return `neurodanza: «${cmd.trim().slice(0, 80)}» es un servidor y no termina. La app la levanta el ciclo una sola vez${levantar ? ` (app.levantar: \`${levantar}\`)` : " (app.levantar)"}; no la levantes desde un comando suelto. Si de verdad necesitas otro servidor, córrelo con run_in_background: true.`;
  if (tipo === "watch")
    return `neurodanza: «${cmd.trim().slice(0, 80)}» está en modo watch y no termina. Quita --watch/-w (p. ej. \`vitest run\`, \`tsc --noEmit\`) o córrelo con run_in_background: true.`;
  if (tipo === "suite") {
    const rel = cfg.repos.find((r) => r.relacionadas)?.relacionadas;
    return `neurodanza: «${cmd.trim().slice(0, 80)}» corre la suite completa y puede tardar mucho. Corre solo las pruebas relacionadas con filtro de archivos${rel ? ` (\`${rel}\`)` : ""}, o la suite con timeout: ${ms} en la llamada (o run_in_background: true). La suite completa ya corre en segundo plano al terminar el turno (hook Stop).`;
  }
  return `neurodanza: «${cmd.trim().slice(0, 80)}» puede no terminar. Córrelo con timeout: ${ms} en la llamada, o con run_in_background: true.`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // Una barrera que se cae no deja pasar la acción: un error inesperado rechaza (exit 2) con el motivo. Sin esto,
  // Claude Code la ejecuta igual (docs/25). `onFailure: "block"` en hooks.json cubre el tiempo agotado y no arrancar.
  const caida = (e) => {
    // Al terminar un subagente (SubagentStop) no hay acción que frenar: un exit 2 lo haría seguir.
    if (process.argv[2] === "fin-agente") process.exit(0);
    process.stderr.write(`neurodanza: la barrera falló (${String(e?.message ?? e).split("\n")[0].slice(0, 200)}) y, por seguridad, no deja pasar esta acción. Reintenta; si se repite, es un error de neurodanza.\n`);
    process.exit(2);
  };
  process.on("uncaughtException", caida);
  process.on("unhandledRejection", caida);
  let event = {};
  try {
    event = JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    process.exit(0);
  }
  let cfg = null;
  try {
    cfg = loadConfig(event.cwd ?? process.cwd());
  } catch (e) {
    process.stderr.write(`neurodanza: ${e.message}\n`);
    process.exit(0);
  }
  if (!cfg) process.exit(0);
  // SubagentStop: el subagente terminó; ya no cuenta para latidos ni cortes.
  if (process.argv[2] === "fin-agente") {
    // Relato: si el informe del subagente afirma algo que su registro no muestra, sigue trabajando (no termina).
    let devolver = null;
    try {
      devolver = relatoSubagente(cfg, event);
    } catch {
      /* el relato nunca frena por un error propio */
    }
    if (devolver) {
      process.stdout.write(JSON.stringify({ decision: "block", reason: devolver }));
      process.exit(0);
    }
    if (event.agent_id) terminar(cfg, event.agent_id);
    process.exit(0);
  }
  const ahora = Date.now();
  let aviso = "";
  const conFiguras = cfg.figuras?.activo === true;
  /** Rechaza: cuenta para la cuarentena del subagente (con figuras activas) y sale con 2. */
  const rechazar = (motivo) => {
    let texto = motivo;
    if (conFiguras && event.agent_id) {
      try {
        const r = registrarRechazo(cfg, event.agent_id, motivo, cfg.figuras?.cuarentena ?? 3, ahora);
        if (r.entra) {
          // Cada cuarentena va a errores conocidos: la próxima vez el mensaje trae cómo se resolvió.
          const [conocido] = registrarEnProyecto(cfg, [`cuarentena:\n${String(event.agent_type ?? "subagente").replace(/^neurodanza:/, "")}: ${(r.agente.rechazos ?? []).map((x) => x.motivo).join(" · ")}`], event.session_id);
          texto = `${motivo}\n${mensajeCuarentena(r.agente)}${conocido.includes("↳") ? `\n${conocido.split("\n").slice(-1)[0]}` : ""}`;
        }
      } catch {
        /* el registro es una ayuda */
      }
    }
    process.stderr.write(`${texto.startsWith("neurodanza") ? "" : "Barrera (neurodanza): "}${texto}\n`);
    process.exit(2);
  };
  // Corte por tiempo y cuarentena (solo subagentes: el agente principal nunca queda bloqueado por esto).
  if (event.agent_id) {
    try {
      const r = registrarPaso(cfg, event, ahora);
      if (conFiguras && r.agente.cuarentena) {
        process.stderr.write(`${mensajeCuarentena(r.agente)}\n`);
        process.exit(2);
      }
      if (r.corte) {
        process.stderr.write(`${MENSAJE_CORTE}\n`);
        process.exit(2);
      }
      aviso = r.aviso ?? "";
      // Línea de avance cada `pilas.avanceCada` pasos: se le pide al subagente, sin bloquear.
      const cada = cfg.pilas?.activo === false ? 0 : cfg.pilas?.avanceCada ?? 10;
      if (cada > 0 && r.agente.pasos % cada === 0) aviso = [aviso, `neurodanza: llevas ${r.agente.pasos} pasos. Anota tu avance en una línea (qué hiciste, qué falta): node "${PILAS_CLI}" avance --texto "<qué hice, qué falta>"`].filter(Boolean).join("\n");
    } catch {
      /* el registro es una ayuda: si falla, la barrera sigue */
    }
  }
  try {
    if (tocaRevisar(cfg, ahora)) revisarLatidos(cfg, ahora, event.agent_id);
  } catch {
    /* idem */
  }
  // La tabla de figuras y el registro de agentes no los escribe ningún agente.
  if (tocaProtegido(cfg, event)) rechazar("neurodanza: .neurodanza/figuras.json, .neurodanza/gasto.json y .neurodanza/agentes/ los escriben solo el director y las barreras; ningún agente puede modificarlos.");
  // CLI de la app: una macro se juzga por el comando que de verdad corre (barreras y figuras).
  let evento = event;
  let app = null;
  if (SHELL_TOOLS.has(event.tool_name)) {
    try {
      app = await import("../lib/app.mjs");
      const cmd = String(event.tool_input?.command ?? "");
      const real = app.comandoDeMacro(cfg, cmd);
      if (real) evento = { ...event, tool_input: { ...event.tool_input, command: `${cmd} ; ${real}` } };
    } catch {
      /* la CLI es una ayuda */
    }
  }
  // Figuras: la acción debe estar en la mano del agente; si no, ◇ y ✕ se preguntan al usuario y lo demás se rechaza.
  let pregunta = "";
  if (conFiguras) {
    if (event.agent_id && ["Agent", "Task"].includes(event.tool_name)) rechazar("neurodanza: solo el agente principal lanza subagentes (re-enfundar o reemplazar a un agente lo hace el director).");
    const file = event.tool_input?.file_path ?? event.tool_input?.notebook_path;
    if (event.agent_id && file) {
      const w = enWorktree(leerTareas(cfg), file);
      if (w) asociarAgente(cfg, event.agent_id, w.tarea.id);
    }
    const d = decidirFigura(evento, cfg, manoDe(cfg, event));
    if (d?.decision === "deny") rechazar(d.motivo);
    if (d?.decision === "ask") pregunta = d.motivo;
  }
  const why = check(evento, cfg);
  if (why) rechazar(why);
  // Tope de gasto del ciclo: no se lanza otro subagente sin que el usuario lo amplíe.
  let tope = null;
  try {
    tope = topeAlcanzado(cfg, event, CICLO_CLI);
  } catch {
    /* sin medida no hay tope */
  }
  if (tope) {
    process.stderr.write(`${tope}\n`);
    process.exit(2);
  }
  if (ampliaTope(evento)) {
    if (event.agent_id) rechazar("neurodanza: el tope de gasto del ciclo lo amplía el usuario, no un subagente.");
    pregunta = pregunta || `neurodanza: seguir gastando en este ciclo, con otro tope de ${cfg.ciclo?.maxTokens ?? 0} (ciclo.maxTokens). ¿Lo apruebas?`;
  }
  // Incidencias: «Verificada», «Cerrada» y «Descartada» las decide el responsable.
  const reservado = estadoReservadoEn(cfg, evento);
  if (reservado === "deny" || (reservado && event.agent_id)) rechazar(MOTIVO_RESERVADO);
  if (reservado) pregunta = pregunta || "neurodanza: poner una incidencia como verificada, cerrada o descartada (solo lo decide el responsable). ¿Lo apruebas?";
  if (app) {
    const cmd = String(event.tool_input?.command ?? "");
    // Guardar o borrar una macro cambia lo que todo el equipo puede correr: lo decide el usuario.
    // Un ajuste del autoajuste cambia la configuración del equipo: también lo decide el usuario.
    if (/autoajuste\.mjs["']?\s+(aplicar|revertir)\b/.test(cmd)) pregunta = pregunta || `neurodanza: ${/\baplicar\b/.test(cmd) ? "aplicar un ajuste propuesto por el autoajuste (cambia neurodanza.config.json o queda registrado en .claude/neurodanza-ajustes.json)" : "revertir un ajuste del autoajuste"}. ¿Lo apruebas?`;
    if (/app\.mjs["']?\s+(aceptar|borrar)\b/.test(cmd)) pregunta = pregunta || `neurodanza: ${/\baceptar\b/.test(cmd) ? "guardar un comando como macro del proyecto (queda en git y cualquiera la puede correr)" : "borrar una macro del proyecto"}. ¿Lo apruebas?`;
    try {
      const extra = [app.contarRepetido(cfg, cmd), app.pistaApp(cfg, event)].filter(Boolean).join("\n");
      if (extra) aviso = [aviso, extra].filter(Boolean).join("\n");
    } catch {
      /* la CLI es una ayuda */
    }
  }
  // Operador: la lección cuyos activadores coinciden con el archivo que el subagente lee o edita, una sola vez
  // por lección y agente (va como contexto junto al resultado de la herramienta).
  if (event.agent_id) {
    try {
      const recuerdo = recordar(cfg, event);
      if (recuerdo) aviso = [aviso, recuerdo].filter(Boolean).join("\n");
    } catch {
      /* el operador es una ayuda */
    }
  }
  // Segunda llave: el usuario aprueba en la ventana de permisos. El aviso, si hay, va como contexto.
  if (pregunta) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: pregunta, ...(aviso ? { additionalContext: aviso } : {}) } }));
  // Aviso al 80 % del tiempo: contexto junto al resultado de la herramienta, sin decidir permisos
  // (devolver "allow" se saltaría los permisos del usuario).
  else if (aviso) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: aviso } }));
}
