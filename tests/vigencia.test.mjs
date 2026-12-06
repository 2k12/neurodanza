import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../lib/config.mjs";
import { avisoInicio, avisoVigencia, bases, contextoDe, juzgar, leerVeredictos, referencias, revisar, revisarProyecto } from "../lib/vigencia.mjs";

const refs = (t) => referencias(t).map((r) => `${r.tipo}:${r.ref}`);

test("referencias: rutas, globs y símbolos; no comandos, URLs, dominios, ramas ni bloques de código", () => {
  assert.deepEqual(refs("Edita `src/pedidos/servicio.ts`, usa `crearPedido()` y `ROLE_ADMIN`; los archivos `src/**/*.spec.ts`."), ["ruta:src/pedidos/servicio.ts", "simbolo:crearPedido", "simbolo:ROLE_ADMIN", "glob:src/**/*.spec.ts"]);
  assert.deepEqual(refs("Corre `npm run test`, abre `https://x.dev/a.md`, `github.com/o/r`, la rama `feat/nueva-cosa`, `bg-primary/10` y `/api/pedidos`."), []);
  assert.deepEqual(refs("```\nsrc/viejo/archivo.ts\n`src/otro.ts`\n```"), []);
});

test("referencias: lo que la frase niega, pone de ejemplo, pide crear o da por borrado no cuenta", () => {
  assert.deepEqual(refs("There is no `cmd/`, `pkg/` or `api/` directory."), []);
  assert.deepEqual(refs("APIs del navegador (p. ej. `window`, `sessionCache`)."), []);
  assert.deepEqual(refs("Crea un archivo nuevo en `src/parsers/mi_parser.ts`."), []);
  assert.deepEqual(refs("`global-db.ts` is deleted and moved."), []);
  assert.deepEqual(refs("Fue reemplazado: el sucesor de `docs/viejo.md`."), []);
  assert.deepEqual(refs("Usa `docs/guia.md` para empezar."), ["ruta:docs/guia.md"]);
});

/** Repo git mínimo con un AGENTS.md que nombra cosas que existen y otras que no. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), "nd-vigencia-"));
  const g = (...a) => execFileSync("git", a, { cwd: root, stdio: "ignore" });
  g("init", "-q", "-b", "main");
  g("config", "user.email", "t@t");
  g("config", "user.name", "t");
  mkdirSync(join(root, "src", "pedidos"), { recursive: true });
  mkdirSync(join(root, ".github", "workflows"), { recursive: true });
  writeFileSync(join(root, "src", "pedidos", "servicio.ts"), "export function crearPedido() { return 1; }\n");
  writeFileSync(join(root, "src", "logger.ts"), "export const logger = 1;\n");
  writeFileSync(join(root, ".github", "workflows", "ci.yml"), "name: ci\n");
  writeFileSync(join(root, ".gitignore"), "dist/\n");
  writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { "@nestjs/common": "1", "react-dom": "1" } }));
  writeFileSync(
    join(root, "AGENTS.md"),
    [
      "# Reglas",
      "- Los pedidos se crean con `crearPedido` en `src/pedidos/servicio.ts`.",
      "- El dinero se formatea con `formatMoney` de `src/legacy/money.ts`.",
      "- Logs con `./logger.js`. La compilación queda en `dist/app.js`. Importa de `react-dom/client`.",
      "- El workflow `.github/workflows/release.yml` publica la versión.",
    ].join("\n"),
  );
  writeFileSync(join(root, "neurodanza.config.json"), JSON.stringify({ repos: [], autoconfigurar: false, autoajuste: { activo: false } }));
  g("add", ".");
  g("commit", "-qm", "inicio");
  return { root, cfg: loadConfig(root), limpiar: () => rmSync(root, { recursive: true, force: true }) };
}

test("revisar: marca solo lo que ya no existe (ni lo ignorado por git, ni paquetes, ni .js que es .ts)", () => {
  const r = repo();
  try {
    const [s] = revisar(r.cfg, [{ tipo: "instrucciones", id: "AGENTS.md", nombre: "AGENTS.md", texto: readFileSync(join(r.root, "AGENTS.md"), "utf8") }]);
    assert.deepEqual(s.faltan.map((f) => f.ref).sort(), [".github/workflows/release.yml", "formatMoney", "src/legacy/money.ts"]);
  } finally {
    r.limpiar();
  }
});

test("contexto para el juez: la carpeta más cercana que existe y lo que tiene", () => {
  const r = repo();
  try {
    const bs = bases(r.cfg);
    assert.match(contextoDe(".github/workflows/release.yml", "ruta", bs), /`\.github\/workflows\/` existe y tiene: ci\.yml/);
    assert.match(contextoDe("formatMoney", "simbolo", bs), /no aparece en ningún archivo de código/);
  } finally {
    r.limpiar();
  }
});

test("juez: solo «vieja» se avisa; si el juez falla, no se avisa nada", async () => {
  const res = [{ id: "AGENTS.md", nombre: "AGENTS.md", refs: [1, 2], faltan: [{ ref: "src/a.ts", tipo: "ruta", frase: "x" }, { ref: "list_groups", tipo: "simbolo", frase: "y" }] }];
  const bs = [{ dir: "x", archivos: ["src/b.ts"] }];
  const ok = await juzgar(res, bs, { llamar: async () => ({ texto: '{"casos":[{"id":1,"veredicto":"vieja","motivo":"se renombró"},{"id":2,"veredicto":"fuera","motivo":"API externa"}]}', costo: 0.001 }) });
  assert.deepEqual(ok.res[0].faltan.map((f) => f.ref), ["src/a.ts"]);
  assert.deepEqual(ok.res[0].descartadas.map((f) => f.veredicto), ["fuera"]);
  const mal = await juzgar(res, bs, { llamar: async () => ({ texto: "", costo: 0, error: "tiempo agotado" }) });
  assert.deepEqual(mal.res[0].faltan, []);
  assert.equal(leerVeredictos("basura").size, 0);
});

test("inicio de la sesión: avisa desde la revisión guardada si sigue valiendo; si cambió algo, no avisa", async () => {
  const r = repo();
  try {
    const { res } = await revisarProyecto(r.cfg, { llamar: async (t) => ({ texto: JSON.stringify({ casos: [...t.matchAll(/^(\d+)\. /gm)].map((m) => ({ id: Number(m[1]), veredicto: "vieja", motivo: "no está" })) }), costo: 0 }) });
    assert.equal(res[0].faltan.length, 3);
    const aviso = avisoVigencia(r.cfg, { lanzar: false });
    assert.match(aviso, /vigencia: lo que recibes como memoria nombra cosas que ya no están/);
    assert.match(aviso, /AGENTS\.md: `formatMoney`/);
    // El hook real lo pone en el contexto del inicio.
    const hook = fileURLToPath(new URL("../hooks/feedback.mjs", import.meta.url));
    const salida = execFileSync(process.execPath, [hook, "inicio"], { cwd: r.root, input: JSON.stringify({ cwd: r.root, session_id: "v" }), encoding: "utf8" });
    assert.match(JSON.parse(salida).hookSpecificOutput.additionalContext, /src\/legacy\/money\.ts/);
    // Cambia AGENTS.md: la revisión guardada ya no vale y no se avisa con datos viejos.
    writeFileSync(join(r.root, "AGENTS.md"), "- Usa `src/pedidos/servicio.ts`.\n");
    assert.equal(avisoVigencia(r.cfg, { lanzar: false }), "");
    assert.equal(avisoInicio([{ nombre: "x", faltan: [] }]), "");
  } finally {
    r.limpiar();
  }
});
