import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../lib/config.mjs";
import { actualizar, analizar, AVISO, codigoDe, hijos, nivel0, resolver, ver } from "../lib/zoom.mjs";

function proyecto(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), "nd-zoom-"));
  const w = (rel, s) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), s);
  };
  w("neurodanza.config.json", JSON.stringify({ repos: [{ nombre: "api", ruta: "api", codigo: ["src/**"] }], autoajuste: { activo: false }, autoconfigurar: false, ...extra }));
  w("AGENTS.md", "- Los pedidos no se borran: se cancelan.\n- Toda consulta filtra por empresaId.\n");
  w("api/src/pedidos/repo.mjs", 'import { db } from "../db.mjs";\nexport function listar(usuario) {\n  return db.pedidos.filter((p) => p.empresaId === usuario.empresaId);\n}\nexport const contar = (u) => listar(u).length;\n');
  w("api/src/pedidos/rutas.mjs", 'import { listar } from "./repo.mjs";\nrouter.get("/pedidos", (req, res) => res.json(listar(req.usuario)));\n');
  w("api/src/pedidos/repo.test.mjs", 'import { listar } from "./repo.mjs";\n');
  w("api/src/db.mjs", "export const db = { pedidos: [] };\n");
  for (let i = 0; i < 5; i++) w(`api/src/facturas/f${i}.mjs`, `import { contar } from "../pedidos/repo.mjs";\nexport const f${i} = () => contar({});\n`);
  return { root, cfg: loadConfig(root), w };
}

test("zoom: una carpeta grande se subdivide en cuadrantes; una chica muestra sus archivos", () => {
  const { root, cfg } = proyecto();
  try {
    const m = actualizar(cfg, cfg.repos[0]);
    const h = hijos(m.archivos, "", 4);
    assert.equal(h.tipo, "cuadrantes");
    assert.equal(h.carpeta, "src", "una carpeta con una sola subcarpeta se salta");
    assert.deepEqual(h.cuadrantes.map((q) => q.carpeta), ["src/facturas", "src/pedidos"]);
    assert.deepEqual(h.sueltos, ["src/db.mjs"]);
    assert.equal(hijos(m.archivos, "src/pedidos", 4).tipo, "archivos");
    const n1 = ver(cfg, cfg.repos[0], "", { max: 4 });
    assert.match(n1, /- src\/pedidos\/ · 3 archivos .*rutas GET \/pedidos.*⚑ permisos o empresa en 1/);
    assert.match(n1, /- src\/facturas\/ · 5 archivos .*usa src\/pedidos/);
    assert.match(nivel0(cfg, { max: 4 }), /api · 9 archivos · 1 rutas .*cuadrantes: src\/facturas \(5\), src\/pedidos \(3\) y 1 sueltos/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("zoom: el archivo trae línea de cada exportación, quién lo usa, sus pruebas y las líneas de empresa con su texto", () => {
  const { root, cfg } = proyecto();
  try {
    const n2 = ver(cfg, cfg.repos[0], "src/pedidos/repo.mjs");
    assert.match(n2, /L2 {2}export function listar\(usuario\) \{/);
    assert.match(n2, /L5 {2}export const contar/);
    assert.match(n2, /⚑ permisos o empresa:\n {6}L3 {2}return db\.pedidos\.filter\(\(p\) => p\.empresaId === usuario\.empresaId\);/);
    assert.match(n2, /lo usan src\/facturas\/f0\.mjs.*src\/pedidos\/rutas\.mjs/);
    assert.match(n2, /pruebas src\/pedidos\/repo\.test\.mjs/);
    assert.ok(n2.includes(AVISO), "dice que es un mapa y que hay que leer el código");
    const n3 = ver(cfg, cfg.repos[0], "src/pedidos/repo.mjs#listar");
    assert.match(n3, /código real, líneas 2-4/);
    assert.match(n3, /3 {2} {2}return db\.pedidos\.filter/);
    assert.match(ver(cfg, cfg.repos[0], "src/pedidos/repo.mjs#borrar"), /no declara «borrar»\. Exporta: listar, contar/);
    assert.match(ver(cfg, cfg.repos[0], "src/nada.mjs"), /No está en el mapa/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("zoom (riesgo 1): un cambio se ve en la siguiente llamada, aunque deje igual el tamaño y la fecha", () => {
  const { root, cfg, w } = proyecto();
  try {
    const repo = cfg.repos[0];
    assert.match(ver(cfg, repo, "src/pedidos/repo.mjs"), /p\.empresaId === usuario\.empresaId/);
    const f = join(root, "api", "src", "pedidos", "repo.mjs");
    const antes = statSync(f);
    // Mismo largo, misma fecha: se quita el filtro por empresa.
    w("api/src/pedidos/repo.mjs", 'import { db } from "../db.mjs";\nexport function listar(usuario) {\n  return db.pedidos.filter((p) => p.archivada === usuario.archivada);\n}\nexport const contar = (u) => listar(u).length;\n'.padEnd(antes.size, " "));
    utimesSync(f, antes.atime, antes.mtime);
    assert.equal(statSync(f).size, antes.size);
    const n2 = ver(cfg, repo, "src/pedidos/repo.mjs");
    assert.doesNotMatch(n2, /⚑ permisos o empresa/, "el archivo pedido se compara por contenido");
    assert.match(n2, /1 reanalizado, 1 comparado por contenido/);
    // Solo se recalcula lo que cambió.
    w("api/src/facturas/f9.mjs", "export const f9 = 1;\n");
    const m = actualizar(cfg, repo);
    assert.equal(m.cuenta.reanalizados, 1);
    assert.ok(m.archivos["src/facturas/f9.mjs"]);
    rmSync(join(root, "api", "src", "facturas", "f9.mjs"));
    assert.equal(actualizar(cfg, repo).cuenta.quitados, 1, "lo borrado sale del mapa");
    assert.equal(actualizar(cfg, repo).cuenta.leidos, 0, "sin cambios no se lee nada");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("zoom (riesgo 2): las líneas sensibles y los archivos sensibles se marcan, no se pierden en el resumen", () => {
  const { root, cfg, w } = proyecto();
  try {
    w("api/src/auth/guardia.mjs", 'export function puede(u, accion) {\n  // permisos: ver docs\n  return u.rol === "admin" || hasRole(u, accion);\n}\n');
    const n1 = ver(cfg, cfg.repos[0], "src/auth");
    assert.match(n1, /src\/auth\/guardia\.mjs \(código, 5 líneas\) ⚑ archivo sensible/);
    assert.match(n1, /⚑ permisos o empresa en L3 \(hasRole\)/, "el comentario no cuenta; la línea con código sí");
    const a = analizar("const x = 1;\n", "x.mjs", null);
    assert.deepEqual(a.sensibles, [], "con permisosEnCodigo: false no marca nada");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("zoom: el código de una exportación termina donde cierran sus llaves, aunque haya llaves en textos", () => {
  const src = 'export function a(x) {\n  const s = "}";\n  if (x) {\n    return { s };\n  }\n  return null;\n}\nexport const b = 2;\nexport const c = (y) =>\n  y + 1;\n';
  assert.deepEqual([codigoDe(src, "a").desde, codigoDe(src, "a").hasta], [1, 7]);
  assert.deepEqual([codigoDe(src, "b").desde, codigoDe(src, "b").hasta], [8, 8]);
  assert.equal(codigoDe(src, "c").desde, 9);
  assert.equal(codigoDe(src, "nada"), null);
});

test("zoom: con un solo repo el nombre se puede omitir; con varios, no", () => {
  const { root, cfg } = proyecto();
  try {
    assert.equal(resolver(cfg, "src/db.mjs").objetivo, "src/db.mjs");
    assert.equal(resolver(cfg, "api:src/db.mjs").objetivo, "src/db.mjs");
    const dos = { ...cfg, repos: [...cfg.repos, { nombre: "web", ruta: "api" }] };
    assert.match(resolver(dos, "otro:x").error, /repo desconocido/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("evals/zoom: cuenta lecturas, búsquedas y zoom hasta la primera edición", async () => {
  const { exploracion } = await import("../evals/zoom.mjs");
  const uso = (name, input = {}) => ({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
  const r = exploracion([uso("Bash", { command: 'node "x/lib/zoom.mjs" api' }), uso("Grep"), uso("Read"), uso("Read"), uso("Edit"), uso("Read")]);
  assert.deepEqual(r, { antesDeEditar: 4, lecturas: 2, lecturasEnteras: 2, busquedas: 1, zoom: 1, otrasTerminal: 0, edito: true });
  assert.equal(exploracion([uso("Read")]).edito, false);
});

test("zoom --que: una llamada da la función, su rango para leer solo eso y a qué llama, y no confunde `export` con «exportación»", async () => {
  const { preguntar, raices } = await import("../lib/zoom.mjs");
  assert.deepEqual(raices("En la exportación, el IVA sale mal con descuento: corrígelo"), ["expor", "iva", "mal", "descu"]);
  const { root, cfg, w } = proyecto();
  try {
    w("api/src/comun/impuestos.mjs", "export const TASA = 0.19;\n\nexport function totalConIva(base, descuento) {\n  return base * (1 + TASA) - descuento;\n}\n");
    w("api/src/cotizaciones/servicio.mjs", 'import { totalConIva } from "../comun/impuestos.mjs";\nexport function detalleCotizacion(c) {\n  return { total: totalConIva(c.base, c.descuento) };\n}\n');
    const r = preguntar(cfg, "el detalle de la cotización con descuento");
    assert.match(r, /^1\. api:src\/cotizaciones\/servicio\.mjs#detalleCotizacion · líneas 2-4 de \d+/m);
    assert.match(r, /Read .*\/api\/src\/cotizaciones\/servicio\.mjs con offset 2 y limit 3/);
    assert.match(r, /Llama a: src\/comun\/impuestos\.mjs#totalConIva \(offset 3, limit 3\)/);
    assert.doesNotMatch(preguntar(cfg, "exportación"), /^1\./m, "ningún archivo coincide solo por decir `export`");
    assert.match(preguntar(cfg, "de la con"), /no tiene palabras para buscar/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("zoom: la línea del inicio dice cómo preguntar y leer rangos, con la ruta real; zoom.pregunta false la quita", async () => {
  const { avisoZoom } = await import("../hooks/feedback.mjs");
  const t = avisoZoom({ zoom: { pregunta: true } });
  assert.match(t, /node ".*\/lib\/zoom\.mjs" --que "<palabras del pedido>"/);
  assert.match(t, /Read con offset y limit/);
  assert.ok(t.length < 400, "es una línea: se paga en cada vuelta");
  assert.equal(avisoZoom({ zoom: { pregunta: false } }), "");
});

test("zoom --tarea: el implementador recibe rutas y contenido de su worktree, nunca del repo real", async () => {
  const { execFileSync } = await import("node:child_process");
  const { preparar, descartar, seccionZoom } = await import("../lib/director.mjs");
  const { preguntar, reposDeTarea } = await import("../lib/zoom.mjs");
  const root = mkdtempSync(join(tmpdir(), "nd-zoom-wt-"));
  try {
    const app = join(root, "app");
    mkdirSync(join(app, "src"), { recursive: true });
    const g = (...a) => execFileSync("git", a, { cwd: app, stdio: "pipe" });
    g("init", "-q");
    g("config", "user.email", "t@t");
    g("config", "user.name", "t");
    writeFileSync(join(app, "src", "descuento.mjs"), "export function aplicarDescuento(t, d) {\n  return t - d;\n}\n");
    g("add", ".");
    g("commit", "-qm", "init");
    writeFileSync(join(root, "neurodanza.config.json"), JSON.stringify({ repos: [{ nombre: "app", ruta: "app", codigo: ["src/**"] }], director: { worktrees: "wt/{proyecto}" }, autoajuste: { activo: false }, autoconfigurar: false }));
    const c = loadConfig(root);
    const t = preparar(c, { tarea: "t1", repos: ["app"], archivos: { app: ["src/**"] } });
    const wt = t.repos[0].ruta.replace(/\\/g, "/");
    // En el worktree la función se movió de línea: el rango tiene que ser el del worktree.
    writeFileSync(join(t.repos[0].ruta, "src", "descuento.mjs"), "// nuevo\n\nexport function aplicarDescuento(t, d) {\n  return t - d;\n}\n");
    const repos = await reposDeTarea(c, "t1");
    assert.deepEqual(repos.map((r) => r.nombre), ["app"]);
    const r = preguntar(c, "aplicar descuento", { repos });
    assert.ok(r.includes(`Read ${wt}/src/descuento.mjs con offset 3 y limit 3`), r);
    assert.ok(!r.includes(`${app.replace(/\\/g, "/")}/src`), "ninguna ruta del repo real");
    // Y el repo real sigue con su propia caché y su propio rango.
    assert.match(preguntar(c, "aplicar descuento"), /app\/src\/descuento\.mjs con offset 1 y limit 3/);
    assert.equal(await reposDeTarea(c, "nada"), null);
    // El contrato trae la pregunta con --tarea y --proyecto (el worktree está fuera del proyecto).
    assert.equal(seccionZoom(c, t), "", "apagada por defecto (zoom.implementador)");
    assert.match(seccionZoom({ ...c, zoom: { implementador: true } }, t), /zoom\.mjs" --que "<palabras de tu tarea>" --tarea t1 --proyecto ".+"/);
    assert.equal(seccionZoom({ ...c, zoom: { implementador: true, pregunta: false } }, t), "");
    // Desde el worktree, por la línea de comandos.
    const cli = execFileSync(process.execPath, [fileURLToPath(new URL("../lib/zoom.mjs", import.meta.url)), "--que", "aplicar descuento", "--tarea", "t1", "--proyecto", root], { cwd: t.repos[0].ruta, encoding: "utf8" });
    assert.ok(cli.includes(`${wt}/src/descuento.mjs con offset 3`), cli);
    descartar(c, "t1");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
