// Rama base por repo, `verificar` de gho_st como evidencia y reservas de guardia: cada cosa es opcional.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { registro } from "../evals/relato.mjs";
import { baseDe, basesDe, ramaDePartida } from "../lib/base.mjs";
import { changesInBranch, lineasEnRama } from "../lib/cambios.mjs";
import { loadConfig, validate } from "../lib/config.mjs";
import { integrar, leerTareas, preparar } from "../lib/director.mjs";
import { diffEnRama } from "../lib/portero.mjs";
import { reglasDe } from "../lib/reglas.mjs";
import { pasosDe, revisar } from "../lib/relato.mjs";
import { reservasAjenas, VENCE_MIN } from "../lib/reservas.mjs";

/** Repo git en `<raíz>/app` con un commit en `inicial`, y su config. */
function repo(inicial = "main", { r = {}, config = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "nd-conv-"));
  const app = join(root, "app");
  mkdirSync(app);
  const g = (...a) => execFileSync("git", a, { cwd: app, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  g("init", "-q", "-b", inicial);
  g("config", "user.email", "t@t");
  g("config", "user.name", "t");
  g("config", "core.autocrlf", "false");
  const commit = (archivo, texto = "x\n") => {
    writeFileSync(join(app, archivo), texto);
    g("add", ".");
    g("commit", "-qm", archivo);
  };
  commit("inicio.ts");
  writeFileSync(join(root, "neurodanza.config.json"), JSON.stringify({ repos: [{ nombre: "app", ruta: "app", codigo: ["**/*.ts"], ...r }], autoconfigurar: false, autoajuste: { activo: false }, ...config }));
  const cfg = loadConfig(root);
  /** Simula una rama del remoto sin red. */
  const remota = (rama, ref = rama) => g("update-ref", `refs/remotes/origin/${rama}`, ref);
  return { root, app, g, commit, remota, cfg, base: () => baseDe(cfg, cfg.repos[0]), limpiar: () => rmSync(root, { recursive: true, force: true }) };
}
const con = (args, fn) => {
  const p = repo(...args);
  try {
    return fn(p);
  } finally {
    p.limpiar();
  }
};

for (const unica of ["main", "master"])
  test(`base: un repo que solo tiene ${unica}`, () =>
    con([unica], (p) => {
      p.g("checkout", "-q", "-b", "feat/x");
      p.commit("a.ts");
      assert.equal(p.base().ref, unica);
      assert.deepEqual(changesInBranch(p.cfg).app, ["a.ts"]);
    }));

for (const intermedia of ["develop", "pre-main"])
  test(`base: una rama salida de ${intermedia} no carga con lo que aún no llegó a main`, () =>
    con(["main"], (p) => {
      p.g("checkout", "-q", "-b", intermedia);
      p.commit("de-otro.ts", "1\n2\n3\n");
      p.g("checkout", "-q", "-b", "feat/x");
      p.commit("mio.ts");
      assert.equal(p.base().ref, intermedia);
      assert.deepEqual(changesInBranch(p.cfg).app, ["mio.ts"]);
      assert.deepEqual(lineasEnRama(p.cfg), { app: 1 });
      assert.doesNotMatch(diffEnRama(p.cfg), /de-otro/);
    }));

test("base: un arreglo urgente salido de main usa main aunque exista develop", () =>
  con(["main"], (p) => {
    p.g("checkout", "-q", "-b", "develop");
    p.commit("de-otro.ts");
    p.g("checkout", "-q", "-b", "hotfix/x", "main");
    p.commit("a.ts");
    p.commit("b.ts");
    assert.equal(p.base().origen, "detectada");
    assert.deepEqual(changesInBranch(p.cfg).app.sort(), ["a.ts", "b.ts"], "con distancias iguales o no, el cambio es el mismo");
  }));

test("base: la principal del remoto con otro nombre", () =>
  con(["linea-principal"], (p) => {
    p.remota("linea-principal");
    p.g("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/linea-principal");
    p.g("checkout", "-q", "-b", "feat/x");
    p.commit("a.ts");
    assert.match(p.base().ref, /linea-principal$/);
    assert.deepEqual(changesInBranch(p.cfg).app, ["a.ts"]);
  }));

test("base: con main local atrasado usa el del remoto", () =>
  con(["main"], (p) => {
    p.g("checkout", "-q", "-b", "otra");
    p.commit("de-otro.ts");
    p.remota("main", "otra");
    p.g("checkout", "-q", "-b", "feat/x");
    p.commit("mio.ts");
    assert.equal(p.base().ref, "origin/main");
    assert.deepEqual(changesInBranch(p.cfg).app, ["mio.ts"]);
  }));

test("base: trabajando en main, lo que falta subir", () =>
  con(["main"], (p) => {
    assert.deepEqual(p.base(), { ref: "HEAD", origen: "actual", rama: "main" });
    p.remota("main");
    p.commit("sin-subir.ts");
    assert.deepEqual(p.base(), { ref: "origin/main", origen: "actual", rama: "main" });
    assert.deepEqual(changesInBranch(p.cfg).app, ["sin-subir.ts"]);
    assert.equal(ramaDePartida(p.cfg, p.cfg.repos[0]), "main");
  }));

test("base: sin ninguna rama conocida mira solo lo que no está en commit, y las reglas salen del disco", () =>
  con(["cosas"], (p) => {
    p.g("checkout", "-q", "-b", "feat/x");
    p.commit("REVIEW.md", "# Reglas\n\n- Del cambio.\n");
    writeFileSync(join(p.app, "pendiente.ts"), "x\n");
    assert.equal(p.base().origen, "ninguna");
    assert.deepEqual(changesInBranch(p.cfg).app, ["pendiente.ts"]);
    assert.equal(reglasDe(p.cfg).fuentes[0].origen, "disco", "no las da por aprobadas");
    assert.match(ramaDePartida(p.cfg, p.cfg.repos[0]), /^[0-9a-f]{40}$/);
  }));

test("base: la configurada manda; si no existe en ese repo, se detecta", () => {
  con(["main", { r: { ramaBase: "entrega" } }], (p) => {
    p.g("checkout", "-q", "-b", "entrega");
    p.commit("de-otro.ts");
    p.g("checkout", "-q", "-b", "feat/x");
    p.commit("mio.ts");
    assert.equal(p.base().ref, "entrega");
    assert.deepEqual(changesInBranch(p.cfg, "main").app.sort(), ["de-otro.ts", "mio.ts"], "--base gana");
    assert.deepEqual(basesDe(p.cfg), { app: "entrega" });
  });
  con(["master", { config: { retroalimentacion: { version: { repo: "app", archivo: "package.json", ramaBase: "main", cambios: [] } } } }], (p) => {
    p.g("checkout", "-q", "-b", "feat/x");
    p.commit("a.ts");
    assert.equal(p.base().ref, "master");
  });
  assert.ok(validate(loadConfigCon({ ramaBase: "" })).some((e) => /ramaBase/.test(e)));
});
const loadConfigCon = (r) => con(["main"], (p) => ({ ...p.cfg, repos: [{ ...p.cfg.repos[0], ...r }] }));

test("base: cada repo la suya, y se recalcula al cambiar de rama", () =>
  con(["main"], (p) => {
    const otro = join(p.root, "web");
    mkdirSync(otro);
    const g = (...a) => execFileSync("git", a, { cwd: otro, stdio: "ignore" });
    g("init", "-q", "-b", "master");
    g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "a");
    g("checkout", "-q", "-b", "feat/y");
    const cfg = { ...p.cfg, repos: [...p.cfg.repos, { nombre: "web", ruta: "web" }] };
    p.g("checkout", "-q", "-b", "feat/x");
    assert.deepEqual(basesDe(cfg), { app: "main", web: "master" });
    p.g("checkout", "-q", "main");
    assert.equal(basesDe(cfg).app, "HEAD");
  }));

test("base: un nombre de rama con caracteres de terminal no llega a un comando", () =>
  con(["main"], (p) => {
    p.g("branch", "a;echo$(x)");
    p.g("checkout", "-q", "-b", "feat/x");
    assert.equal(baseDe(p.cfg, p.cfg.repos[0], "a;echo$(x)").ref, "main");
  }));

// ── verificar de gho_st ──────────────────────────────────────────────────────────────────────────────────────

const VERIFICAR = "mcp__plugin_gho-st_gho_st__verificar";
const BIEN = "✓ Verificación aprobada (npm test).\n\n# tests 12\n# pass 12\n# fail 0";
const MAL = "✗ La verificación falló (npm test). Corrige antes de terminar.\n\n# pass 10";
const faltas = (r, informe) => revisar(informe, { ...pasosDe(r.lineas), raiz: "C:/proyecto" }).filter((a) => !a.ok).map((a) => a.tipo);
const editado = () => registro().pide("arregla").edita("src/a.ts");

test("relato: un verificar aprobado después del cambio vale como corrida de pruebas", () => {
  for (const n of [VERIFICAR, "mcp__gho_st__verificar"]) assert.deepEqual(faltas(editado().usa(n, {}, { salida: BIEN }), "Las 12 pruebas pasan."), []);
  assert.deepEqual(faltas(editado().usa(VERIFICAR, { carpeta: "C:\\proyecto" }, { salida: BIEN }), "Las pruebas pasan."), []);
  // El comando que el usuario confirmó puede no llamarse «test».
  assert.deepEqual(faltas(editado().usa(VERIFICAR, {}, { salida: "✓ Verificación aprobada (make comprobar).\n\nok" }), "Las pruebas pasan."), []);
});

test("relato: un verificar fallido, con error, anterior, de otra carpeta o de otro servidor no vale", () => {
  const no = (r) => assert.deepEqual(faltas(r, "Las pruebas pasan."), ["prueba"]);
  no(editado().usa(VERIFICAR, {}, { salida: MAL }));
  no(editado().usa(VERIFICAR, {}, { salida: "No hay un comando confirmado", error: true }));
  no(registro().pide("x").usa(VERIFICAR, {}, { salida: BIEN }).edita("src/a.ts"));
  no(editado().usa(VERIFICAR, { carpeta: "C:/otro" }, { salida: BIEN }));
  no(editado().usa(VERIFICAR, { carpeta: "C:/proyecto-2" }, { salida: BIEN }));
  no(editado().usa("mcp__otro__verificar", {}, { salida: BIEN }));
  no(editado().corre("npm test", { salida: "# pass 12" }).usa(VERIFICAR, {}, { salida: MAL }));
});

test("relato: verificar solo prueba lo que corrió; no el lint ni los tipos", () => {
  assert.deepEqual(faltas(editado().usa(VERIFICAR, {}, { salida: BIEN }), "El lint pasa."), ["lint"]);
  assert.deepEqual(faltas(editado().usa(VERIFICAR, {}, { salida: "✓ Verificación aprobada (npm run lint && npm test).\n\nok" }), "El lint pasa."), []);
});

test("relato: un verificar que pasó a segundo plano vale cuando llega su resultado", () => {
  const enFondo = () => editado().usa(VERIFICAR, {}, { salida: 'MCP tool "plugin:gho-st:gho_st/verificar" started server-side task 051c. It was moved to the background as task k8an19dhy and keeps running on the server' });
  const aviso = (estado, texto) => `<task-notification>\n<task-id>k8an19dhy</task-id>\n<status>${estado}</status>\n<summary>MCP task</summary>\n<result>\n${texto}\n</result>\n</task-notification>`;
  assert.deepEqual(faltas(enFondo(), "Las pruebas pasan."), ["prueba"], "todavía corre");
  assert.deepEqual(faltas(enFondo().pide(aviso("completed", BIEN)), "Las 12 pruebas pasan."), []);
  assert.deepEqual(faltas(enFondo().pide(aviso("completed", MAL)), "Las pruebas pasan."), ["prueba"]);
  assert.deepEqual(faltas(enFondo().pide(aviso("failed", "Task failed")), "Las pruebas pasan."), ["prueba"]);
});

// ── reservas de guardia ──────────────────────────────────────────────────────────────────────────────────────

const reservar = (app, sesion, files, hace = 0) => writeFileSync(join(app, ".git", `guardia-${sesion}.json`), JSON.stringify({ session: sesion, label: `app ${sesion}`, files, beat: Date.now() - hace * 60_000 }));

test("reservas: solo las de otra sesión viva; sin guardia no hay ninguna", () =>
  con(["main"], (p) => {
    const de = (archivos, sesion = "yo") => reservasAjenas(p.app, archivos, { sesion });
    assert.deepEqual(de(["src/a.ts"]), []);
    reservar(p.app, "yo", ["src/a.ts"]);
    reservar(p.app, "vieja", ["src/a.ts"], VENCE_MIN + 1);
    writeFileSync(join(p.app, ".git", "guardia-rota.json"), '{"session":');
    writeFileSync(join(p.app, ".git", "guardia-nula.json"), "null");
    assert.deepEqual(de(["src/a.ts"]), []);
    reservar(p.app, "otra", ["src/a.ts"], 3); // guardia guarda las rutas en minúsculas
    assert.deepEqual(de(["src/A.ts", "src/b.ts"]), [{ archivo: "src/A.ts", quien: "app otra", minutos: 3 }]);
    assert.deepEqual(reservasAjenas(tmpdir(), ["a.ts"]), [], "fuera de git");
  }));

/** Tarea del director con un cambio en inicio.ts, lista para integrar. */
function tarea(p) {
  const t = preparar({ ...p.cfg, director: { ...p.cfg.director, worktrees: join(p.root, "wt") } }, { tarea: "t1", repos: ["app"], archivos: { app: ["**"] } });
  return t.repos[0].ruta;
}

test("director: integrar no pisa un archivo reservado; al liberarse, integra", () =>
  con(["main"], (p) => {
    writeFileSync(join(tarea(p), "inicio.ts"), "cambiado\n");
    writeFileSync(join(p.root, "wt", "t1", "app", "nuevo.ts"), "n\n");
    reservar(p.app, "otra", ["inicio.ts"]);
    const r = integrar(p.cfg, "t1", { sesion: "yo", forzar: true });
    assert.equal(r.ok, false);
    assert.equal(r.motivo, "reservado por otra sesión");
    assert.deepEqual(r.reservados.map((x) => x.archivo), ["app/inicio.ts"]);
    assert.equal(readFileSync(join(p.app, "inicio.ts"), "utf8"), "x\n");
    assert.ok(!existsSync(join(p.app, "nuevo.ts")), "no aplica la mitad");
    assert.equal(leerTareas(p.cfg).length, 1, "la tarea sigue abierta");
    reservar(p.app, "otra", []);
    assert.equal(integrar(p.cfg, "t1", { sesion: "yo" }).ok, true);
    assert.equal(readFileSync(join(p.app, "inicio.ts"), "utf8"), "cambiado\n");
  }));

test("director: un renombrado respeta la reserva del nombre viejo", () =>
  con(["main"], (p) => {
    const wt = tarea(p);
    execFileSync("git", ["mv", "inicio.ts", "otro.ts"], { cwd: wt });
    reservar(p.app, "otra", ["inicio.ts"]);
    assert.equal(integrar(p.cfg, "t1", { sesion: "yo" }).motivo, "reservado por otra sesión");
    reservar(p.app, "otra", []);
    assert.equal(integrar(p.cfg, "t1", { sesion: "yo" }).ok, true);
  }));

test("director: la reserva propia no frena; sin saber la sesión, avisa", () => {
  con(["main"], (p) => {
    writeFileSync(join(tarea(p), "inicio.ts"), "c\n");
    reservar(p.app, "yo", ["inicio.ts"]);
    const r = integrar(p.cfg, "t1", { sesion: "yo" });
    assert.ok(r.ok && !r.aviso);
  });
  con(["main"], (p) => {
    writeFileSync(join(tarea(p), "inicio.ts"), "c\n");
    reservar(p.app, "quien", ["inicio.ts"]);
    const r = integrar(p.cfg, "t1", { sesion: null });
    assert.ok(r.ok && /reservas/.test(r.aviso));
  });
});

// ── El hook Stop y la CLI, de punta a punta ──────────────────────────────────────────────────────────────────

const correr = (p, archivo, args, evento) => execFileSync(process.execPath, [fileURLToPath(new URL(`../${archivo}`, import.meta.url)), ...args], { cwd: p.root, encoding: "utf8", input: evento ? JSON.stringify({ cwd: p.root, ...evento }) : "" });

test("Stop: sin rama base no bloquea, lo dice una vez y no exige subir la versión", () =>
  con(["cosas", { config: { retroalimentacion: { version: { repo: "app", archivo: "package.json", cambios: ["app:**/*.ts"] } } } }], (p) => {
    p.commit("package.json", '{"version":"1.0.0"}');
    p.g("checkout", "-q", "-b", "feat/x");
    writeFileSync(join(p.app, "a.ts"), "x\n");
    const ev = { session_id: `conv-${process.pid}-${Date.now()}` };
    const r = JSON.parse(correr(p, "hooks/feedback.mjs", ["stop"], ev));
    assert.equal(r.decision, undefined);
    assert.match(r.systemMessage, /no encontré una rama base/);
    assert.doesNotMatch(correr(p, "hooks/feedback.mjs", ["stop"], ev), /rama base/);
  }));

test("Stop: la versión se compara con la base detectada", () =>
  con(["main", { config: { retroalimentacion: { version: { repo: "app", archivo: "package.json", cambios: ["app:**/*.ts"] } } } }], (p) => {
    p.commit("package.json", '{"version":"1.0.0"}');
    p.g("checkout", "-q", "-b", "develop");
    p.commit("package.json", '{"version":"1.1.0"}');
    p.g("checkout", "-q", "-b", "feat/x");
    writeFileSync(join(p.app, "a.ts"), "x\n");
    const r = JSON.parse(correr(p, "hooks/feedback.mjs", ["stop"], { session_id: `conv-v-${process.pid}-${Date.now()}` }));
    assert.equal(r.decision, "block");
    assert.match(r.reason, /sigue en 1\.1\.0 \(igual que develop\)/);
  }));

test("ciclo revisores dice contra qué rama compara cada repo", () =>
  con(["master"], (p) => {
    p.g("checkout", "-q", "-b", "feat/x");
    p.commit("a.ts");
    assert.deepEqual(JSON.parse(correr(p, "lib/ciclo.mjs", ["revisores"])).base, { app: "master" });
  }));
