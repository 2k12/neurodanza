// neurodanza · reservas de otras sesiones. Si el usuario tiene el mod `guardia`, cada sesión de Claude Code anota en
// la carpeta git del repo (`guardia-<sesión>.json`) los archivos que está modificando. Ese mod vigila las herramientas
// de edición, pero no ve lo que escribe un script como `director.mjs integrar`: por eso se miran aquí.
// Es opcional: sin esos archivos no hay reservas y todo sigue igual. Solo se leen. Ver docs/35-convivencia.md.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Minutos sin señal de vida tras los que una reserva se da por abandonada (los mismos que usa guardia). */
export const VENCE_MIN = 20;
const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();

/**
 * De `archivos` (relativos al repo), los que otra sesión viva está modificando: [{ archivo, quien, minutos }].
 * `sesion`: la propia, que no cuenta.
 */
export function reservasAjenas(dir, archivos, { sesion = null, ahora = Date.now() } = {}) {
  let gitDir = "";
  let nombres = [];
  try {
    gitDir = execFileSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000, windowsHide: true }).trim();
    nombres = readdirSync(gitDir).filter((n) => /^guardia-.+\.json$/.test(n));
  } catch {
    return [];
  }
  const out = [];
  for (const n of nombres) {
    let c = null;
    try {
      c = JSON.parse(readFileSync(join(gitDir, n), "utf8"));
    } catch {
      continue; // a medio escribir
    }
    if (!c || !Array.isArray(c.files) || !Number.isFinite(c.beat) || (sesion && c.session === sesion)) continue;
    const minutos = Math.max(0, Math.round((ahora - c.beat) / 60_000));
    if (ahora - c.beat > VENCE_MIN * 60_000) continue;
    const suyos = new Set(c.files.map(norm));
    for (const a of archivos) if (suyos.has(norm(a)) && !out.some((x) => x.archivo === a)) out.push({ archivo: a, quien: String(c.label ?? "otra sesión"), minutos });
  }
  return out;
}
