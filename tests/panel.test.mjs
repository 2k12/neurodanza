import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { addPersona, expand, parseRoleMap, score, selectPersonas } from "../panel/panel.mjs";
import { avatarSvg, lookFor } from "../panel/avatares.mjs";

const rows = (r) => "| Pantalla | Ruta | Modifica |\n|---|---|---|\n" + r.map(([ruta, w]) => `| X | \`${ruta}\` | ${w} |`).join("\n");
const cast = [
  { id: "ana", rol: "OWNER", foto: "ana" },
  { id: "bruno", rol: "SALES", foto: "bruno" },
  { id: "carla", rol: "WAREHOUSE", foto: "carla" },
  { id: "dario", rol: "FINANCE", foto: "dario" },
  { id: "elena2", rol: "VIEWER", foto: "elena" },
];

test("roles en Markdown: ✅ modifica, ❌ solo ve", () => {
  const m = parseRoleMap(rows([["/pedidos", "✅"], ["/facturas", "❌"]]));
  assert.equal(m.get("/pedidos"), true);
  assert.equal(m.get("/facturas"), false);
});

test("elegir: la pantalla más específica, ignora rutas como Inicio y de 3 a 5 según los roles que modifican", () => {
  const all = [["/app", "✅"], ["/pedidos", "✅"], ["/despacho", "✅"], ["/a", "✅"], ["/b", "✅"]];
  const maps = {
    OWNER: parseRoleMap(rows(all)),
    SALES: parseRoleMap(rows([["/app", "✅"], ["/pedidos", "✅"]])),
    WAREHOUSE: parseRoleMap(rows([["/app", "✅"], ["/pedidos", "❌"], ["/despacho", "✅"]])),
    FINANCE: parseRoleMap(rows([["/app", "✅"], ["/pedidos", "❌"]])),
    VIEWER: parseRoleMap(rows(all.map(([r]) => [r, "❌"]))),
  };
  const ids = (x) => x.map((p) => p.id);
  assert.equal(ids(selectPersonas(["/pedidos/1"], cast, maps, { ignorar: ["/app"] }))[0], "bruno");
  assert.equal(ids(selectPersonas(["/despacho"], cast, maps, { ignorar: ["/app"] }))[0], "carla");
  assert.equal(selectPersonas(["/despacho"], cast, maps, { ignorar: ["/app"] }).length, 3, "mínimo 3");
  const everyone = Object.fromEntries(cast.map((p) => [p.rol, parseRoleMap(rows([["/x", "✅"]]))]));
  assert.equal(selectPersonas(["/x"], cast, everyone, { min: 3, max: 4 }).length, 4, "máximo");
  assert.equal(selectPersonas(["/x"], cast, everyone, { n: 2 }).length, 2, "n explícito");
});

test("calificar: aprueba solo si el promedio supera el umbral y están todas las notas", () => {
  assert.deepEqual(score([{ nota: 9 }, { nota: 9.2 }, { nota: 9.1 }], 8.99), { promedio: 9.1, aprobado: true, motivo: "aprobado" });
  assert.equal(score([{ nota: 9 }, { nota: 9 }, { nota: 8.97 }], 8.99).aprobado, false);
  assert.equal(score([{ nota: 10 }, { nota: "x" }], 8.99).aprobado, false);
});

test("plantillas: variables de entorno con valor por defecto y {claves}", () => {
  assert.equal(expand("${ND_NO_EXISTE:-abc}"), "abc");
  assert.equal(expand("${ND_X}", {}, { ND_X: "1" }), "1");
  assert.deepEqual(expand({ e: "persona.{id}@x.com", r: ["{rol}"] }, { id: "bruno", rol: "SALES" }), { e: "persona.bruno@x.com", r: ["SALES"] });
  assert.equal(expand("{desconocida}"), "{desconocida}");
});

test("crear persona: foto menos usada y número si ya existe", () => {
  const next = addPersona(cast, "AUDITOR", { fotos: ["ana", "bruno", "elena"] });
  const nueva = next.at(-1);
  assert.equal(next.length, cast.length + 1);
  assert.equal(nueva.rol, "AUDITOR");
  assert.equal(nueva.nombre.toLowerCase(), nueva.id);
  assert.ok(nueva.id.startsWith(nueva.foto) && /^\d*$/.test(nueva.id.slice(nueva.foto.length)));
  assert.ok(!cast.some((p) => p.id === nueva.id));
});

test("avatares: rasgos estables por id y SVG válido", () => {
  assert.deepEqual(lookFor({ id: "ana" }), lookFor({ id: "ana" }));
  assert.match(avatarSvg({ id: "ana", color: "#8b5cf6" }), /^<svg[\s\S]*<\/svg>\s*$/);
});

test("plantillas y ejemplo nest-next son JSON válidos", () => {
  for (const f of ["plantillas/neurodanza.config.json", "plantillas/personas.json", "plantillas/casos-base.json", "plantillas/roles.json", "plantillas/neurodanza.schema.json", "ejemplos/nest-next/casos.json"]) {
    assert.doesNotThrow(() => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), "utf8")), f);
  }
});

test("estados: concretos, el final sale de la nota", async () => {
  const { estadoFinal, ESTADOS_RONDA } = await import("../panel/panel.mjs");
  assert.equal(estadoFinal(10), "Sin observaciones");
  assert.equal(estadoFinal(9.2), "Observaciones menores");
  assert.equal(estadoFinal(8.9), "Funciona con dificultad");
  assert.equal(estadoFinal(7), "Funciona con dificultad");
  assert.equal(estadoFinal(6.5), "Requiere ayuda");
  assert.equal(estadoFinal(4), "No funciona");
  assert.equal(estadoFinal("x"), "");
  assert.ok(!ESTADOS_RONDA.some((e) => /content|dudos|molest/i.test(e)));
});

test("ronda activa: se cierra aunque nadie llame a `cerrar`", async () => {
  const { cerrarRondaActiva, rondaAbierta } = await import("../panel/panel.mjs");
  const { mkdtempSync, writeFileSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { createHash } = await import("node:crypto");
  const root = mkdtempSync(join(tmpdir(), "nd-ronda-"));
  const dir = join(root, "r1");
  (await import("node:fs")).mkdirSync(dir);
  writeFileSync(join(dir, "ronda.jsonl"), JSON.stringify({ type: "inicio", personas: [] }) + "\n");
  const activa = join(tmpdir(), `neurodanza-ronda-${createHash("sha1").update(root).digest("hex").slice(0, 12)}.txt`);
  writeFileSync(activa, dir);
  assert.ok(rondaAbierta(dir));
  assert.equal(cerrarRondaActiva(root, "terminó el turno"), dir);
  assert.ok(!rondaAbierta(dir));
  assert.match(readFileSync(join(dir, "ronda.jsonl"), "utf8"), /"cancelada":true,"motivo":"terminó el turno"/);
  assert.equal(cerrarRondaActiva(root, "otra vez"), null, "ya no hay ronda activa");
  // Con un resultado, cierra con las notas y el estado sale de la nota.
  writeFileSync(join(dir, "ronda.jsonl"), JSON.stringify({ type: "inicio", personas: [] }) + "\n");
  writeFileSync(activa, dir);
  cerrarRondaActiva(root, "", { promedio: 9.5, aprobado: true, evaluaciones: [{ persona: "ana", nota: 9.5, estado: "Contenta" }] }, 8.99);
  assert.match(readFileSync(join(dir, "ronda.jsonl"), "utf8"), /"estado":"Observaciones menores"/);
});

test("ronda activa: el fin del turno (Stop) no la cierra; el fin de la sesión (SessionEnd) sí", async () => {
  const { rondaAbierta } = await import("../panel/panel.mjs");
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { createHash } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const root = mkdtempSync(join(tmpdir(), "nd-stop-"));
  writeFileSync(join(root, "neurodanza.config.json"), JSON.stringify({ repos: [] }));
  const dir = join(root, "ronda");
  mkdirSync(dir);
  writeFileSync(join(dir, "ronda.jsonl"), JSON.stringify({ type: "inicio", personas: [] }) + "\n");
  writeFileSync(join(tmpdir(), `neurodanza-ronda-${createHash("sha1").update(root).digest("hex").slice(0, 12)}.txt`), dir);
  const hook = fileURLToPath(new URL("../hooks/feedback.mjs", import.meta.url));
  const run = (modo) => execFileSync(process.execPath, [hook, modo], { cwd: root, input: JSON.stringify({ cwd: root, session_id: "t" }), encoding: "utf8" });
  run("stop");
  assert.ok(rondaAbierta(dir), "las personas pueden seguir probando en segundo plano");
  run("fin");
  assert.ok(!rondaAbierta(dir), "al terminar la sesión se cierra");
});

test("Stop: un repo sin commits no exige el panel por «todas las pantallas»; desde el primer commit, sí", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const root = mkdtempSync(join(tmpdir(), "nd-sincommit-"));
  try {
    const web = join(root, "web");
    mkdirSync(join(web, "src", "pages"), { recursive: true });
    writeFileSync(join(web, "package.json"), '{ "name": "web", "version": "1.0.0" }\n');
    writeFileSync(join(web, "src", "pages", "inicio.tsx"), "export default function Inicio() { return null; }\n");
    const g = (...a) => execFileSync("git", a, { cwd: web, stdio: "ignore" });
    g("init", "-q", "-b", "main");
    g("config", "user.email", "t@t");
    g("config", "user.name", "t");
    writeFileSync(join(root, "neurodanza.config.json"), JSON.stringify({ repos: [{ nombre: "web", ruta: "web", codigo: ["src/**"] }], autoconfigurar: false, autoajuste: { activo: false }, retroalimentacion: { version: { repo: "web", archivo: "package.json" }, pantallas: ["web:src/pages/**"] }, ciclo: { riesgo: { activo: false } } }));
    const hook = fileURLToPath(new URL("../hooks/feedback.mjs", import.meta.url));
    const run = () => {
      try {
        return { code: 0, out: execFileSync(process.execPath, [hook, "stop"], { cwd: root, input: JSON.stringify({ cwd: root, session_id: `sincommit-${process.pid}-${Date.now()}` }), encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }) };
      } catch (e) {
        return { code: e.status, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
      }
    };
    const r1 = run();
    assert.doesNotMatch(r1.out, /panel de personas: cambiaste pantallas/, "sin commits no bloquea por el panel");
    assert.match(r1.out, /web: sin commits todavía/);
    g("add", ".");
    g("commit", "-qm", "inicio");
    g("checkout", "-q", "-b", "cambio");
    writeFileSync(join(web, "src", "pages", "inicio.tsx"), "export default function Inicio() { return 1; }\n");
    writeFileSync(join(web, "package.json"), '{ "name": "web", "version": "1.1.0" }\n');
    assert.match(run().out, /panel de personas: cambiaste pantallas/, "con base, el panel se exige como siempre");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
