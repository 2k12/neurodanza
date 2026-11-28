#!/usr/bin/env node
// neurodanza · contexto fijo por vuelta: tokens de entrada del primer turno de una tarea mínima, sin plugin y con él,
// en un proyecto con neurodanza.config.json. Lo que el plugin agrega aquí se paga en cada vuelta de cada sesión.
// Gasta tokens (unos 0,13 USD). Ver docs/27-costo.md.
//
// Uso: node contexto.mjs [<carpeta del plugin>]
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const PLUGIN = resolve(process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url)));
function proyecto() {
  const root = mkdtempSync(join(tmpdir(), "nd-fijo-"));
  mkdirSync(join(root, "api", "src"), { recursive: true });
  writeFileSync(join(root, "api", "src", "a.mjs"), "export const a = 1;\n");
  writeFileSync(join(root, "api", "package.json"), '{"name":"api","type":"module"}');
  execFileSync("git", ["init", "-q"], { cwd: join(root, "api") });
  writeFileSync(join(root, "neurodanza.config.json"), JSON.stringify({ repos: [{ nombre: "api", ruta: "api", codigo: ["src/**"] }], autoajuste: { activo: false }, autoconfigurar: false }));
  return root;
}
function correr(con) {
  const root = proyecto();
  const args = ["-p", "--setting-sources", "", "--strict-mcp-config", "--model", "sonnet", "--no-session-persistence", "--output-format", "stream-json", "--verbose", "--max-turns", "1", ...(con ? ["--plugin-dir", PLUGIN] : [])];
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^CLAUDE(CODE|_CODE)_(?!OAUTH|USE)/.test(k) || k === "CLAUDECODE") delete env[k];
  return new Promise((ok) => {
    const h = spawn("claude", args.map((a) => `"${a}"`), { cwd: root, env, shell: true, windowsHide: true });
    let out = "";
    h.stdout.on("data", (x) => (out += x));
    h.on("close", () => {
      const msgs = out.split(/\r?\n/).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
      const a = msgs.find((m) => m.type === "assistant");
      const u = a?.message?.usage ?? {};
      const fin = msgs.findLast((m) => m.type === "result");
      rmSync(root, { recursive: true, force: true });
      ok({ con, entrada: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), usd: fin?.total_cost_usd });
    });
    h.stdin.end("Responde solo: ok");
  });
}
for (let i = 0; i < 2; i++) for (const con of [false, true]) console.log(JSON.stringify(await correr(con)));
