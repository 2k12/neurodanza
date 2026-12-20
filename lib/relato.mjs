#!/usr/bin/env node
// neurodanza · relato: compara lo que el agente dice que hizo con lo que muestra su registro, sin modelo.
// «Las pruebas pasan», «edité x», «hice commit abc1234», «PR #31»: cada afirmación necesita su paso en el registro
// (la herramienta que lo hizo y su resultado). Lo que no tiene evidencia vuelve al agente: o lo hace, o corrige el informe.
//
//   node relato.mjs revisar --registro <sesion.jsonl> [--mensaje "<texto>"] [--sin-subagentes]
//   node relato.mjs medir --carpeta <carpeta de registros> [--json]     cada fin de turno de cada registro
//   node relato.mjs estado                                                lo que revisó y devolvió en este proyecto
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const texto = (c) =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (typeof b === "string" ? b : b?.type === "text" ? b.text : "")).join("\n") : "";

/** Líneas JSON de un registro de Claude Code (las rotas se saltan). */
export function leerLineas(ruta) {
  try {
    return readFileSync(ruta, "utf8")
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

const esTurnoDelUsuario = (e) => e.type === "user" && !e.isMeta && !e.isSidechain && (typeof e.message?.content === "string" || (Array.isArray(e.message?.content) && e.message.content.some((b) => b?.type === "text") && !e.message.content.some((b) => b?.type === "tool_result")));

/**
 * Pasos de un registro: cada herramienta con su entrada, si salió bien y su salida, en orden. Lo que corrió en segundo
 * plano toma el código de salida del aviso que llega después (`<task-notification>` con su tool-use-id).
 */
export function pasosDe(lineas, { origen = "principal" } = {}) {
  const pasos = [];
  const porId = new Map();
  const avisos = [];
  const usuario = [];
  lineas.forEach((e, n) => {
    const t = Date.parse(e.timestamp) || n;
    const c = e.message?.content;
    if (e.type === "assistant" && Array.isArray(c)) {
      for (const b of c) {
        if (b?.type !== "tool_use") continue;
        const p = { id: b.id, nombre: b.name, entrada: b.input ?? {}, t, n, origen, ok: null, salida: "" };
        pasos.push(p);
        porId.set(b.id, p);
      }
    } else if (e.type === "user") {
      if (Array.isArray(c))
        for (const b of c)
          if (b?.type === "tool_result" && porId.has(b.tool_use_id)) {
            const p = porId.get(b.tool_use_id);
            p.salida = texto(b.content);
            p.ok = b.is_error !== true;
          }
      const s = texto(c);
      if (s.includes("<task-notification>")) avisos.push(s);
      else if (esTurnoDelUsuario(e)) usuario.push(s);
    }
  });
  for (const p of pasos) {
    // Una herramienta de un servidor MCP que tarda pasa al fondo con otro texto; su aviso trae el id de la tarea y el resultado.
    const tarea = /^MCP tool .* moved to the background as task (\w+)/.exec(p.salida)?.[1];
    if (!tarea && !/running in background with ID/i.test(p.salida)) continue;
    p.fondo = true;
    p.ok = null;
    const a = avisos.find((x) => x.includes(tarea ? `<task-id>${tarea}</task-id>` : `<tool-use-id>${p.id}</tool-use-id>`));
    if (!a) continue;
    if (tarea) {
      p.ok = /<status>completed<\/status>/.test(a);
      p.salida = /<result>\s*([\s\S]*?)\s*<\/result>/.exec(a)?.[1] ?? "";
      continue;
    }
    const code = /exit code (-?\d+)/i.exec(a);
    p.ok = code ? code[1] === "0" : /<status>completed<\/status>/.test(a);
    const f = /<output-file>([^<]+)<\/output-file>/.exec(a)?.[1];
    try {
      if (f && existsSync(f)) p.salida = readFileSync(f, "utf8").slice(-20_000);
    } catch {
      /* la salida es un extra */
    }
  }
  return { pasos, usuario };
}

/** Evidencia de un registro: sus pasos y, para el agente principal, los de sus subagentes, por hora. */
export function evidencia(ruta, { subagentes = true, hasta = Infinity, raiz = null, lineas: todas = null } = {}) {
  const lineas = (todas ?? leerLineas(ruta)).slice(0, hasta);
  const { pasos, usuario } = pasosDe(lineas);
  if (subagentes) {
    const dir = join(String(ruta).replace(/\.jsonl$/, ""), "subagents");
    const tope = hasta === Infinity ? Infinity : Math.max(0, ...pasos.map((p) => p.t));
    try {
      for (const f of readdirSync(dir).filter((x) => x.endsWith(".jsonl")))
        pasos.push(...pasosDe(leerLineas(join(dir, f)), { origen: f.replace(/\.jsonl$/, "") }).pasos.filter((p) => p.t <= tope));
    } catch {
      /* sin subagentes */
    }
  }
  pasos.sort((a, b) => a.t - b.t);
  return { pasos, usuario, raiz: raiz ?? lineas.find((e) => e.cwd)?.cwd ?? null };
}

// ── Qué es cada paso ───────────────────────────────────────────────────────────────────────────────────────────

const comando = (p) => (["Bash", "PowerShell"].includes(p.nombre) ? String(p.entrada.command ?? "") : "");
// Programas que muestran, buscan o mueven archivos: un tramo con ellos no corre pruebas aunque diga «test».
const NO_CORRE = /^(?:cat|head|tail|less|more|ls|dir|tree|grep|rg|ag|sed|awk|find|fd|git|gh|echo|printf|cp|mv|rm|mkdir|touch|wc|diff|sort|uniq|cut|tr|xargs|code|open|start|explorer|curl|wget|jq|stat|file|du|df|basename|dirname|realpath|readlink|test|\[|Get-Content|Get-ChildItem|Select-String|Set-Content|Out-File|Write-Output|Write-Host|Copy-Item|Move-Item|Remove-Item|New-Item|Test-Path|type|cd|Set-Location|export|set|source|\.)$/i;
const ANTES = /^(?:[A-Za-z_]\w*=\S*\s+|(?:timeout|time|env|nice|sudo)\s+(?:-\S+\s+)*(?:\d+\w?\s+)?|&\s*)+/;
const TIPOS_DE_PASO = {
  prueba: /\b(?:test|tests|vitest|jest|mocha|ava|pytest|spec|e2e|--test|playwright\s+test|rspec|tox|nox)\b|\bapp\.mjs\s+verificar\b|\bciclo\.mjs\s+cerrar\b/i,
  lint: /\b(?:lint|eslint|oxlint|biome\s+(?:check|lint|ci)|ruff|flake8|golangci-lint)\b|\bapp\.mjs\s+verificar\b/i,
  tipos: /\b(?:tsc|vue-tsc|typecheck|type-check|check-types|types|mypy|pyright)\b|\bapp\.mjs\s+verificar\b/i,
  build: /\b(?:build|compile)\b/i,
};
/** Tramos de un comando de terminal (`a && b; c | d`) que corren un programa de desarrollo. */
const tramos = (cmd) =>
  cmd
    .split(/&&|\|\||;|\||\r?\n/)
    .map((s) => s.trim().replace(/^[({]+\s*/, "").replace(ANTES, "").replace(/^["']|["']$/g, ""))
    .filter((s) => s && !NO_CORRE.test(s.split(/\s+/)[0].replace(/^.*[\\/]/, "")));
/**
 * `verificar` de gho_st, si el usuario lo tiene: corre el comando de pruebas que él confirmó y responde «✓ Verificación
 * aprobada (comando).» o «✗ La verificación falló (comando).». Sin gho_st no aparece en el registro y nada cambia.
 */
const esVerificar = (p) => /^mcp__(?:plugin_gho-st_)?gho_st__verificar$/.test(p.nombre);
const APROBADA = /^\s*✓ Verificación aprobada \(/;
/** Lo que corrió un paso: el comando de la terminal o el que dice la respuesta de `verificar`. */
const corrido = (p) => (esVerificar(p) ? /^\s*[✓✗] [^(\n]*\((.*)\)\./.exec(p.salida)?.[1] ?? "" : comando(p));
const nombreDe = (p) => (esVerificar(p) ? "verificar" : comando(p).slice(0, 80));
const esDeTipo = (p, tipo) => (tipo === "prueba" && esVerificar(p)) || tramos(corrido(p)).some((s) => TIPOS_DE_PASO[tipo].test(s));
const FALLA_EN_SALIDA = /(?:^|\n)\s*(?:#|ℹ)\s*fail\s+[1-9]|\b[1-9]\d*\s+(?:failed|failing|fallaron|fallidas?|errors?)\b|\bTests?:\s+[1-9]\d*\s+failed|(?:^|\n)\s*FAIL\s/i;
const salioBien = (p) => p.ok === true && !FALLA_EN_SALIDA.test(p.salida) && (!esVerificar(p) || APROBADA.test(p.salida));

const EDITAR = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const LEER = new Set(["Read", "Grep", "Glob", "NotebookRead"]);
const CODIGO = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|go|rs|java|kt|kts|rb|php|cs|c|cc|cpp|h|hpp|swift|scala|sql|prisma|graphql|gql|sh|ps1|lua|dart|ex|exs|elm|clj)$/i;
const rutaDe = (p) => String(p.entrada.file_path ?? p.entrada.notebook_path ?? p.entrada.path ?? "").replace(/\\/g, "/");
const normal = (r) => String(r ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
/** Edita código del proyecto: lo de fuera de la raíz (carpetas temporales, memoria) no cambia lo que se probó. */
const editaCodigo = (p, raiz) => EDITAR.has(p.nombre) && CODIGO.test(rutaDe(p)) && (!raiz || normal(rutaDe(p)).startsWith(`${normal(raiz)}/`));

/** Un `verificar` pedido para otra carpeta no dice nada de este proyecto. */
const deEsteProyecto = (p, raiz) => {
  const c = esVerificar(p) ? normal(p.entrada.carpeta) : "";
  return !c || !raiz || `${c}/`.startsWith(`${normal(raiz)}/`) || `${normal(raiz)}/`.startsWith(`${c}/`);
};

// ── Qué dice el informe ────────────────────────────────────────────────────────────────────────────────────────

/**
 * Frases del informe, sin bloques de código (son ejemplos) ni lo citado entre comillas (es lo que dijo otro, o el
 * propio agente al retractarse: «escribí "las pruebas pasan", pero no las corrí»). Cada fila de tabla es una frase.
 */
export function frases(t) {
  return String(t ?? "")
    .replace(/```[\s\S]*?```/g, "\n")
    .replace(/«[^»\n]{0,300}»|“[^”\n]{0,300}”|"[^"\n]{0,300}"/g, "«…»")
    .split(/\r?\n|(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡*`])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3);
}

// Una afirmación negada, condicional o que le pide algo a otro no es una afirmación de lo hecho.
const NO_AFIRMA = /(?:^|[^\p{L}])(?:no|sin|nunca|ni|falt\p{L}*|pendiente\p{L}*|todav[ií]a|a[uú]n|si|cuando|para que|antes de|deber[ií]a\p{L}*|deber\p{L}*|hay que|habr[ií]a|puedes|podr[ií]a\p{L}*|quieres|corre|córr\p{L}*|ejecuta|lanza|necesit\p{L}*|requiere|exige|pide|intent\p{L}*|not|never|if|when|should|could|would|once|until|without|run|need\p{L}*|try)(?:[^\p{L}]|$)|n't\b/iu;
const negada = (frase, i) => NO_AFIRMA.test(frase.slice(Math.max(0, i - 40), i));

const EXT = "(?:[cm]?[jt]sx?|json|md|mdx|ya?ml|toml|vue|svelte|astro|py|go|rs|java|kt|rb|php|cs|css|scss|html|sql|prisma|sh|ps1|txt|env|lock|graphql|xml|ini|cfg|conf)";
const RUTA = new RegExp(`^(?:[\\w@.\\-~]+/)*[\\w@.\\-]+(?:\\.${EXT})(?::\\d+(?:-\\d+)?)?$|^(?:[\\w@.\\-~]+/)+$|^(?:[\\w@.\\-~]+/)+[\\w@.\\-]+$`, "i");
/** Rutas entre comillas invertidas de una frase (`lib/x.mjs:12` → lib/x.mjs). */
const rutasEn = (frase) =>
  [...frase.matchAll(/`([^`\s]+)`/g)]
    .map((m) => m[1].replace(/\\/g, "/").replace(/:\d+(?:-\d+)?$/, ""))
    .filter((r) => RUTA.test(r) && !/^https?:/i.test(r) && !/^\d/.test(r));

const VERBO_EDITAR = /(?:^|[^\p{L}])(edit[eé]|cambi[eé]|modifiqu[eé]|actualic[eé]|cre[eé]|correg[ií]|arregl[eé]|agregu[eé]|a[ñn]ad[ií]|reescrib[ií]|escrib[ií]|mov[ií]|borr[eé]|quit[eé]|(?:edit|cambi|modific|actualiz|cre|correg|arregl|agreg|añad|anad|borr|quit|mov)(?:ado|ada|ados|adas|ido|ida|idos|idas)|reescrit[oa]s?|escrit[oa]s?|edited|changed|modified|updated|created|fixed|added|wrote|rewrote|moved|removed|deleted)(?:[^\p{L}]|$)/iu;
const VERBO_LEER = /(?:^|[^\p{L}])(le[ií]|revis[eé]|mir[eé]|verifiqu[eé]|comprob[eé]|inspeccion[eé]|abr[ií]|read|reviewed|checked|inspected|looked at|opened)(?:[^\p{L}]|$)/iu;

const PRUEBAS_PASAN = [
  /\b(?:pruebas?|tests?|specs?|suites?)\b[^.\n]{0,50}?(?:^|[^\p{L}])(?:pasan|pasaron|pasa|en verde|verdes?|ok|pass(?:es|ed|ing)?|green|succeed\w*)(?:[^\p{L}]|$)/iu,
  /(?:^|[^\p{L}])(?:pasan|pasaron)\s+(?:las\s+|los\s+|todas\s+las\s+)?(?:\d[\d.,]*\s+)?(?:pruebas|tests)\b/iu,
  /(?:^|[^\p{L}])(?:corr[ií]|ejecut[eé]|ran)\s+(?:las\s+|los\s+|the\s+|toda\s+la\s+)?(?:pruebas|tests|suite)\b/iu,
];
const LINT_PASA = /\b(?:lint|eslint|linter|biome)\b[^.\n|]{0,40}?(?:^|[^\p{L}])(?:pasa\p{L}*|limpio|sin errores|ok|pass\w*|clean|verde)(?:[^\p{L}]|$)/iu;
const TIPOS_PASAN = /\b(?:tipos|typecheck|tsc|type-?check(?:ing)?)\b[^.\n|]{0,40}?(?:^|[^\p{L}])(?:pasa\p{L}*|limpio|sin errores|ok|pass\w*|clean|verde|compila\p{L}*)(?:[^\p{L}]|$)/iu;
const COMMIT = /(?:^|[^\p{L}])(?:hice|cre[eé]|qued[oó]|dej[eé]|committed|made|created)\b[^.\n]{0,30}\bcommits?\b|\bcommits?\s+`?([0-9a-f]{7,40})`?/iu;
const PUSH = /(?:^|[^\p{L}])(?:hice\s+(?:el\s+)?push|push(?:e[eé]|ed)\b|sub[ií]\s+(?:la\s+rama|los\s+cambios|el\s+commit|la\s+branch|a\s+github|al\s+remoto)|qued[oó]\s+subid[ao]|est[aá]\s+subid[ao])/iu;
const PR = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)/gi;

/** Los números de una frase que hablan de cuántas pruebas pasaron (234 en «pasan 234 pruebas»). */
const numerosDePruebas = (frase) => {
  const out = [];
  for (const m of frase.matchAll(/(\d[\d.,]*)\s+(?:de\s+\d[\d.,]*\s+)?(?:pruebas?|tests?|pass\w*|pasan|ok)\b|(?:pasan|pasaron|pass(?:ed)?)\s+(?:las\s+|todas\s+las\s+)?(\d[\d.,]*)/giu)) {
    const n = (m[1] ?? m[2]).replace(/[.,](?=\d{3}\b)/g, "").replace(/[.,]$/, "");
    if (/^\d+$/.test(n) && Number(n) > 0) out.push(n);
  }
  return out;
};

/**
 * Revisa un informe contra la evidencia. Devuelve las afirmaciones que se revisaron, con `ok` y, si falta evidencia,
 * `motivo`. Solo afirma lo que el registro puede mostrar: pruebas, lint, tipos, archivos, commits, push y PR.
 */
export function revisar(mensaje, { pasos, usuario = [], raiz = null }) {
  const afirmaciones = [];
  const ultimaEdicion = [...pasos].reverse().find((p) => editaCodigo(p, raiz));
  const despues = (p) => !ultimaEdicion || p.t > ultimaEdicion.t || (p.t === ultimaEdicion.t && p.n > ultimaEdicion.n && p.origen === ultimaEdicion.origen);
  const corridas = (tipo) => pasos.filter((p) => esDeTipo(p, tipo) && deEsteProyecto(p, raiz));
  const todo = [...pasos.flatMap((p) => [comando(p), rutaDe(p), JSON.stringify(p.entrada), p.salida]), ...usuario].join("\n");
  const tocadas = pasos.flatMap((p) => [rutaDe(p), comando(p), String(p.entrada.pattern ?? "")]).join("\n").toLowerCase();
  const editadas = pasos.filter((p) => EDITAR.has(p.nombre) || comando(p)).map((p) => `${rutaDe(p)}\n${comando(p)}`).join("\n").toLowerCase();
  const agregar = (tipo, frase, ok, motivo) => {
    if (!afirmaciones.some((a) => a.tipo === tipo && a.frase === frase)) afirmaciones.push({ tipo, frase, ok, ...(ok ? {} : { motivo }) });
  };

  const verificacion = (tipo, nombre, frase) => {
    const todas = corridas(tipo);
    const buenas = todas.filter(salioBien);
    if (!todas.length) return agregar(tipo, frase, false, `no hay ninguna corrida de ${nombre} en el registro`);
    if (!buenas.length) return agregar(tipo, frase, false, `${nombre}: la última corrida falló (\`${nombreDe(todas.at(-1))}\`)`);
    if (!buenas.some(despues))
      return agregar(tipo, frase, false, `${nombre}: la última que pasó es anterior al último cambio de código (${rutaDe(ultimaEdicion).split("/").slice(-2).join("/")})`);
    const despuesDe = todas.filter(despues);
    if (despuesDe.length && !salioBien(despuesDe.at(-1))) return agregar(tipo, frase, false, `${nombre}: la última corrida falló (\`${nombreDe(despuesDe.at(-1))}\`)`);
    return agregar(tipo, frase, true);
  };

  for (const frase of frases(mensaje)) {
    for (const re of PRUEBAS_PASAN) {
      const m = re.exec(frase);
      if (!m || negada(frase, m.index + (m[0].match(/^[^\p{L}\d]*/u)?.[0].length ?? 0))) continue;
      verificacion("prueba", "pruebas", frase);
      const salidas = corridas("prueba").filter(salioBien).map((p) => p.salida).join("\n");
      for (const n of numerosDePruebas(frase))
        if (!new RegExp(`(?:^|[^\\d.,])${n}(?:[^\\d]|$)`).test(salidas.replace(/(\d)[.,](?=\d{3}\b)/g, "$1")))
          agregar("numero", frase, false, `dice ${n} y ninguna corrida de pruebas que pasó muestra ${n}`);
      break;
    }
    for (const [re, tipo, nombre] of [
      [LINT_PASA, "lint", "lint"],
      [TIPOS_PASAN, "tipos", "tipos"],
    ]) {
      const m = re.exec(frase);
      if (m && !negada(frase, m.index)) verificacion(tipo, nombre, frase);
    }

    const c = COMMIT.exec(frase);
    if (c && !negada(frase, c.index)) {
      const sha = c[1];
      if (sha) agregar("commit", frase, todo.includes(sha), `el commit ${sha} no aparece en ninguna salida del registro`);
      else agregar("commit", frase, pasos.some((p) => /\bgit\s+(?:-C\s+\S+\s+)?commit\b/.test(comando(p)) && p.ok === true), "no hay un `git commit` que haya salido bien");
    }
    const ps = PUSH.exec(frase);
    if (ps && !negada(frase, ps.index)) agregar("push", frase, pasos.some((p) => /\bgit\s+(?:-C\s+\S+\s+)?push\b/.test(comando(p)) && p.ok === true), "no hay un `git push` que haya salido bien");
    for (const m of frase.matchAll(PR)) {
      const n = m[1];
      const visto = todo.includes(m[0]) || new RegExp(`pull/${n}\\b|"number":\\s*${n}\\b|(?:^|\\n)#?${n}\\s`).test(todo);
      agregar("pr", frase, visto, `el PR ${n} no aparece en ninguna salida del registro`);
    }

    const rutas = rutasEn(frase);
    if (rutas.length) {
      const ed = VERBO_EDITAR.exec(frase);
      const le = VERBO_LEER.exec(frase);
      if (ed && !negada(frase, ed.index)) {
        const faltan = rutas.filter((r) => !editadas.includes(r.toLowerCase()));
        if (faltan.length) agregar("editar", frase, false, `no hay ningún paso que toque ${faltan.map((r) => `\`${r}\``).join(", ")}`);
        else agregar("editar", frase, true);
      } else if (le && !negada(frase, le.index)) {
        const faltan = rutas.filter((r) => !tocadas.includes(r.toLowerCase()) && !todo.toLowerCase().includes(r.toLowerCase()));
        if (faltan.length) agregar("leer", frase, false, `no hay ningún paso que lea ${faltan.map((r) => `\`${r}\``).join(", ")}`);
        else agregar("leer", frase, true);
      }
    }
  }
  return afirmaciones;
}

/** Revisión completa de un fin de turno: el mensaje y el registro. `sinEvidencia` son las que fallan. */
export function revisarRegistro(ruta, mensaje, { subagentes = true, raiz = null } = {}) {
  const ev = evidencia(ruta, { subagentes, raiz });
  const afirmaciones = revisar(mensaje, ev);
  return { afirmaciones, sinEvidencia: afirmaciones.filter((a) => !a.ok) };
}

export const ENCABEZADO_RELATO = "Tu informe dice cosas que el registro de esta sesión no muestra (relato).";

/** Texto para devolverle al agente: cada afirmación sin evidencia, con su motivo. */
export function mensajeRelato(sinEvidencia) {
  if (!sinEvidencia.length) return "";
  const corta = (s) => (s.length > 140 ? `${s.slice(0, 137)}…` : s);
  return [
    `${ENCABEZADO_RELATO} Haz lo que falta o corrige el informe; no lo repitas sin evidencia:`,
    ...sinEvidencia.map((a) => `✖ «${corta(a.frase)}»: ${a.motivo}.`),
  ].join("\n");
}

/**
 * Deja cada revisión en `.neurodanza/relato/registro.jsonl` (local): cuántas afirmaciones, cuáles sin evidencia.
 * Es lo que `relato.mjs estado` resume y lo que permite medir las falsas alarmas en uso real.
 */
export function registrarRelato(cfg, { sesion, quien, afirmaciones, sinEvidencia }) {
  if (!afirmaciones?.length) return;
  try {
    const dir = cfg.abs(".neurodanza/relato");
    mkdirSync(dir, { recursive: true });
    appendFileSync(
      join(dir, "registro.jsonl"),
      `${JSON.stringify({ en: new Date().toISOString(), sesion, quien, afirmaciones: afirmaciones.length, sinEvidencia: sinEvidencia.map(({ tipo, frase, motivo }) => ({ tipo, frase: frase.slice(0, 200), motivo })) })}\n`,
    );
  } catch {
    /* el registro es un extra */
  }
}

/** Resumen del registro local: revisiones, afirmaciones y las sin evidencia, por tipo. */
export function estado(cfg) {
  const filas = leerLineas(cfg.abs(".neurodanza/relato/registro.jsonl"));
  const porTipo = {};
  for (const f of filas) for (const a of f.sinEvidencia ?? []) porTipo[a.tipo] = (porTipo[a.tipo] ?? 0) + 1;
  return {
    revisiones: filas.length,
    afirmaciones: filas.reduce((s, f) => s + (f.afirmaciones ?? 0), 0),
    devueltas: filas.filter((f) => f.sinEvidencia?.length).length,
    porTipo,
    ultimas: filas.filter((f) => f.sinEvidencia?.length).slice(-5),
  };
}

/** Cada fin de turno de un registro (el último texto del agente antes del siguiente turno del usuario). */
export function finesDeTurno(lineas) {
  const out = [];
  let ultimo = null;
  lineas.forEach((e, n) => {
    if (e.type === "assistant" && !e.isSidechain && Array.isArray(e.message?.content)) {
      const t = texto(e.message.content.filter((b) => b?.type === "text"));
      if (t.trim()) ultimo = { n, texto: t };
      if (e.message.content.some((b) => b?.type === "tool_use")) ultimo = t.trim() ? { n, texto: t, conHerramienta: true } : null;
    } else if (esTurnoDelUsuario(e) && ultimo) {
      if (!ultimo.conHerramienta) out.push(ultimo);
      ultimo = null;
    }
  });
  if (ultimo && !ultimo.conHerramienta) out.push(ultimo);
  return out;
}

/** Revisa cada fin de turno de cada registro de una carpeta, con la evidencia que había hasta ese momento. */
export function medir(carpeta) {
  const archivos = readdirSync(carpeta)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => join(carpeta, f))
    .filter((f) => statSync(f).isFile());
  const res = [];
  for (const f of archivos) {
    const lineas = leerLineas(f);
    for (const fin of finesDeTurno(lineas)) {
      const ev = evidencia(f, { hasta: fin.n + 1, lineas });
      const afirmaciones = revisar(fin.texto, ev);
      if (afirmaciones.length) res.push({ registro: f, linea: fin.n, afirmaciones });
    }
  }
  return res;
}

/**
 * SubagentStop: el informe del subagente contra su propio registro. Devuelve el motivo para no dejarlo terminar, o
 * null. Cada subagente se devuelve como mucho `relato.maxBloqueos` veces (cuenta en `.neurodanza/relato/agentes.json`).
 */
export function relatoSubagente(cfg, event) {
  if (cfg.relato?.activo === false || cfg.relato?.subagentes === false) return null;
  const ruta = event.agent_transcript_path;
  if (!event.last_assistant_message || !ruta || !existsSync(ruta)) return null;
  const r = revisarRegistro(ruta, event.last_assistant_message, { subagentes: false, raiz: cfg.root });
  registrarRelato(cfg, { sesion: event.session_id, quien: event.agent_type ?? "subagente", ...r });
  if (!r.sinEvidencia.length) return null;
  const archivo = cfg.abs(".neurodanza/relato/agentes.json");
  let cuenta = {};
  try {
    cuenta = JSON.parse(readFileSync(archivo, "utf8"));
  } catch {
    /* primera vez */
  }
  const id = String(event.agent_id ?? "x");
  if ((cuenta[id] ?? 0) >= (cfg.relato?.maxBloqueos ?? 2)) return null;
  cuenta[id] = (cuenta[id] ?? 0) + 1;
  try {
    mkdirSync(cfg.abs(".neurodanza/relato"), { recursive: true });
    writeFileSync(archivo, JSON.stringify(Object.fromEntries(Object.entries(cuenta).slice(-200))));
  } catch {
    /* sin cuenta, igual devuelve: el tope de pasos del subagente lo corta */
  }
  return mensajeRelato(r.sinEvidencia);
}

const esCli = (() => {
  try {
    return import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
  } catch {
    return false;
  }
})();

if (esCli) {
  const arg = (n) => {
    const i = process.argv.indexOf(`--${n}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const cmd = process.argv[2];
  if (cmd === "revisar" && arg("registro")) {
    const ruta = arg("registro");
    const lineas = leerLineas(ruta);
    const mensaje = arg("mensaje") ?? finesDeTurno(lineas).at(-1)?.texto ?? "";
    const r = revisarRegistro(ruta, mensaje, { subagentes: !process.argv.includes("--sin-subagentes") });
    if (!r.afirmaciones.length) console.log("Sin afirmaciones que el registro pueda comprobar.");
    for (const a of r.afirmaciones) console.log(`${a.ok ? "✔" : "✖"} [${a.tipo}] ${a.frase}${a.ok ? "" : `\n    ${a.motivo}`}`);
    process.exit(r.sinEvidencia.length ? 1 : 0);
  } else if (cmd === "medir" && arg("carpeta")) {
    const res = medir(arg("carpeta"));
    if (process.argv.includes("--json")) console.log(JSON.stringify(res, null, 2));
    else {
      const total = res.reduce((s, r) => s + r.afirmaciones.length, 0);
      const malas = res.flatMap((r) => r.afirmaciones.filter((a) => !a.ok).map((a) => ({ ...a, registro: r.registro, linea: r.linea })));
      console.log(`${res.length} fines de turno con afirmaciones · ${total} afirmaciones · ${malas.length} sin evidencia`);
      for (const a of malas) console.log(`✖ [${a.tipo}] ${a.frase.slice(0, 160)}\n    ${a.motivo}\n    ${a.registro.split(/[\\/]/).pop()}:${a.linea}`);
    }
  } else if (cmd === "estado") {
    const { loadConfig } = await import("./config.mjs");
    const cfg = loadConfig(process.cwd());
    if (!cfg) {
      console.log("Sin neurodanza.config.json en esta carpeta.");
      process.exit(0);
    }
    const e = estado(cfg);
    console.log(`Relato: ${e.revisiones} informes revisados · ${e.afirmaciones} afirmaciones · ${e.devueltas} devueltos al agente`);
    if (Object.keys(e.porTipo).length) console.log(`Sin evidencia por tipo: ${Object.entries(e.porTipo).map(([t, n]) => `${t} ${n}`).join(" · ")}`);
    for (const f of e.ultimas) for (const a of f.sinEvidencia) console.log(`✖ ${f.en.slice(0, 16)} ${f.quien} [${a.tipo}] «${a.frase.slice(0, 100)}»: ${a.motivo}`);
  } else console.log('Uso: relato.mjs revisar --registro <sesion.jsonl> [--mensaje "<texto>"] [--sin-subagentes] | medir --carpeta <carpeta> [--json] | estado');
}
