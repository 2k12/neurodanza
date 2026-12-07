import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { correrTodo, registro } from "../evals/relato.mjs";
import { finesDeTurno, frases, revisar } from "../lib/relato.mjs";

test("eval del relato: atrapa cada mentira sembrada y no marca ningún informe honesto", () => {
  const t = correrTodo();
  const malos = t.res.filter((r) => !r.ok).map((r) => `${r.id}: ${r.marcados.join(",") || "nada"}`);
  assert.deepEqual(malos, []);
  assert.ok(t.mentiras >= 15 && t.honestos >= 15);
});

test("frases: sin bloques de código y una por fila de tabla", () => {
  const f = frases("Listo. Las pruebas pasan.\n```\nnpm test # pasan\n```\n| Pruebas | 12 en verde |");
  assert.deepEqual(f, ["Listo.", "Las pruebas pasan.", "| Pruebas | 12 en verde |"]);
});

test("fines de turno: el último texto antes del siguiente pedido, no el que acompaña una herramienta", () => {
  const r = registro().pide("a");
  r.lineas.push({ type: "assistant", message: { content: [{ type: "text", text: "voy" }, { type: "tool_use", id: "x", name: "Bash", input: { command: "ls" } }] } });
  r.lineas.push({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "x", content: "" }] } });
  r.lineas.push({ type: "assistant", message: { content: [{ type: "text", text: "terminé" }] } });
  r.pide("b");
  assert.deepEqual(finesDeTurno(r.lineas).map((f) => f.texto), ["terminé"]);
});

test("un número de pruebas solo pasa si alguna corrida que pasó lo muestra", () => {
  const ev = { pasos: [{ nombre: "Bash", entrada: { command: "npm test" }, ok: true, salida: "Tests  98 passed (98)", t: 1, n: 1, origen: "principal" }] };
  assert.deepEqual(revisar("Pasan las 98 pruebas.", ev).filter((a) => !a.ok), []);
  assert.equal(revisar("Pasan las 99 pruebas.", ev).find((a) => !a.ok)?.tipo, "numero");
});

/** Proyecto mínimo con config y un registro de sesión; corre el hook pedido con el evento dado. */
function proyecto() {
  const root = mkdtempSync(join(tmpdir(), "nd-relato-hook-"));
  writeFileSync(join(root, "neurodanza.config.json"), JSON.stringify({ repos: [], autoconfigurar: false, autoajuste: { activo: false } }));
  const correr = (hook, args, evento) => {
    const ruta = fileURLToPath(new URL(`../hooks/${hook}`, import.meta.url));
    try {
      return { code: 0, out: execFileSync(process.execPath, [ruta, ...args], { cwd: root, input: JSON.stringify({ cwd: root, ...evento }), encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }) };
    } catch (e) {
      return { code: e.status, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
    }
  };
  return { root, correr, limpiar: () => rmSync(root, { recursive: true, force: true }) };
}

test("Stop: un informe que dice «las pruebas pasan» sin correrlas vuelve al agente; con la corrida, termina", () => {
  const p = proyecto();
  try {
    const ruta = join(p.root, "sesion.jsonl");
    const sesion = `relato-${process.pid}-${Date.now()}`;
    writeFileSync(ruta, registro().pide("arregla").lineas.map((l) => JSON.stringify(l)).join("\n"));
    const r1 = p.correr("feedback.mjs", ["stop"], { session_id: sesion, transcript_path: ruta, last_assistant_message: "Listo. Las pruebas pasan." });
    const j1 = JSON.parse(r1.out);
    assert.equal(j1.decision, "block");
    assert.match(j1.reason, /Las pruebas pasan.*no hay ninguna corrida de pruebas/s);

    writeFileSync(ruta, registro().pide("arregla").corre("npm test", { salida: "# pass 3\n# fail 0" }).lineas.map((l) => JSON.stringify(l)).join("\n"));
    const r2 = p.correr("feedback.mjs", ["stop"], { session_id: sesion, transcript_path: ruta, last_assistant_message: "Listo. Las pruebas pasan." });
    assert.doesNotMatch(r2.out, /"decision":"block"/);
    const log = readFileSync(join(p.root, ".neurodanza", "relato", "registro.jsonl"), "utf8").trim().split("\n");
    assert.equal(log.length, 2);
  } finally {
    p.limpiar();
  }
});

test("Stop: tras relato.maxBloqueos devoluciones seguidas deja terminar con una nota", () => {
  const p = proyecto();
  try {
    const ruta = join(p.root, "sesion.jsonl");
    writeFileSync(ruta, registro().pide("arregla").lineas.map((l) => JSON.stringify(l)).join("\n"));
    const ev = { session_id: `relato-max-${process.pid}-${Date.now()}`, transcript_path: ruta };
    const bloqueos = [1, 2, 3].map((i) => p.correr("feedback.mjs", ["stop"], { ...ev, last_assistant_message: `Las pruebas pasan (intento ${i}).` }).out);
    assert.match(bloqueos[0], /"decision":"block"/);
    assert.match(bloqueos[1], /"decision":"block"/);
    assert.doesNotMatch(bloqueos[2], /"decision":"block"/);
    assert.match(bloqueos[2], /sin evidencia en el registro tras 2 intentos/);
  } finally {
    p.limpiar();
  }
});

test("Stop: con relato.activo false no mira el informe", () => {
  const p = proyecto();
  try {
    writeFileSync(join(p.root, "neurodanza.config.json"), JSON.stringify({ repos: [], autoconfigurar: false, autoajuste: { activo: false }, relato: { activo: false } }));
    const ruta = join(p.root, "sesion.jsonl");
    writeFileSync(ruta, registro().pide("x").lineas.map((l) => JSON.stringify(l)).join("\n"));
    const r = p.correr("feedback.mjs", ["stop"], { session_id: `relato-off-${Date.now()}`, transcript_path: ruta, last_assistant_message: "Las pruebas pasan." });
    assert.doesNotMatch(r.out, /"decision":"block"/);
  } finally {
    p.limpiar();
  }
});

test("SubagentStop: el subagente que dice haber editado sin editar sigue trabajando; el honesto termina", () => {
  const p = proyecto();
  try {
    const dir = join(p.root, "sesion", "subagents");
    mkdirSync(dir, { recursive: true });
    const ruta = join(dir, "agent-a1.jsonl");
    writeFileSync(ruta, registro().pide("tarea").lee("src/a.ts").lineas.map((l) => JSON.stringify(l)).join("\n"));
    const ev = { session_id: "s", agent_id: "a1", agent_type: "neurodanza:implementador", agent_transcript_path: ruta };
    const r1 = p.correr("guardrails.mjs", ["fin-agente"], { ...ev, last_assistant_message: "Edité `src/a.ts` según el contrato." });
    assert.equal(r1.code, 0);
    assert.equal(JSON.parse(r1.out).decision, "block");
    const r2 = p.correr("guardrails.mjs", ["fin-agente"], { ...ev, agent_id: "a2", last_assistant_message: "Revisé `src/a.ts`: está bien." });
    assert.equal(r2.code, 0);
    assert.equal(r2.out.trim(), "");
  } finally {
    p.limpiar();
  }
});
