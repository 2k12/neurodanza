// neurodanza · rama base de cada repo: contra qué se compara lo que cambió en la rama actual.
// Ningún nombre de rama es obligatorio. En orden: la que se pide (`--base`), la configurada (`repos[].ramaBase` o
// `retroalimentacion.version.ramaBase`) y, si no hay o no existe, la que se detecta: de las ramas de integración que
// el repo tiene de verdad, la más cercana a la actual. Sin ninguna, se mira solo lo que no está en commit.
// Solo lee git: no cambia de rama, no crea nada y no usa la red. Ver docs/35-convivencia.md.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** Nombres habituales de una rama de integración; con la misma distancia, gana la que está antes. `staging` no está:
 * suele recibir ramas solo para probarlas, y entonces el cambio se vería vacío. */
export const INTEGRACION = ["develop", "development", "dev", "pre-main", "main", "master", "trunk"];
const PRINCIPALES = ["main", "master", "trunk"];
// La referencia viaja dentro de comandos de terminal: un nombre de rama raro (git admite `;` o `$()`) no se usa.
const SEGURA = /^\w[\w./@~-]*$/;

const git = (dir, args) => {
  try {
    return execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000, windowsHide: true }).trim();
  } catch {
    return null;
  }
};
const existe = (dir, ref) => git(dir, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]) !== null;
/** Commits de la rama actual que no están en `ref`. */
const distancia = (dir, ref) => Number(git(dir, ["rev-list", "--count", `${ref}..HEAD`]) ?? Infinity);

/** Una rama dada por su nombre: la local; si no tiene nada que comparar, la del remoto. null si no existe en ninguno. */
function porNombre(dir, nombre) {
  if (typeof nombre !== "string" || !SEGURA.test(nombre)) return null;
  const refs = [nombre, `origin/${nombre}`].filter((r) => existe(dir, r));
  return refs.length ? refs.find((r) => distancia(dir, r) > 0) ?? refs[0] : null;
}

/**
 * La base detectada: { ref, origen, rama? }. `origen`:
 * - "detectada": la rama de integración más cercana a la actual (menos commits de diferencia);
 * - "actual": ya estás en una rama de integración (`rama`); se compara con la del remoto, o con HEAD si no hay;
 * - "ninguna": el repo no tiene ninguna; `ref` es HEAD, así que solo cuenta lo que no está en commit.
 */
function detectar(dir, actual, lista) {
  const refs = new Map();
  let remota = "";
  for (const l of lista.split(/\r?\n/).filter(Boolean)) {
    const [ref, sym] = l.split(" ");
    if (ref === "refs/remotes/origin/HEAD") remota = (sym ?? "").replace("refs/remotes/origin/", "");
    else refs.set(ref.replace(/^refs\/(heads|remotes)\//, ""), true);
  }
  if (!SEGURA.test(remota)) remota = "";
  if (remota && existe(dir, `origin/${remota}`)) refs.set(`origin/${remota}`, true);
  if (remota && existe(dir, `refs/heads/${remota}`)) refs.set(remota, true);
  const nombres = [...new Set([...INTEGRACION, remota].filter(Boolean))];
  const enIntegracion = nombres.includes(actual);
  if (enIntegracion) {
    if (refs.has(`origin/${actual}`)) return { ref: `origin/${actual}`, origen: "actual", rama: actual };
    if (actual === remota || PRINCIPALES.includes(actual)) return { ref: "HEAD", origen: "actual", rama: actual };
  }
  // Desde una rama como `develop` sin remoto, la base es la principal, no otra de integración.
  const buscar = enIntegracion ? nombres.filter((n) => n === remota || PRINCIPALES.includes(n)) : nombres;
  const hay = buscar
    .flatMap((n) => [n, `origin/${n}`])
    .filter((r) => refs.has(r) && r !== actual)
    .map((ref, i) => ({ ref, i, d: distancia(dir, ref) }))
    .sort((a, b) => a.d - b.d || a.i - b.i);
  // Sin un commit en común (historias separadas, clon superficial) no hay con qué comparar.
  const mejor = hay.find(({ ref }) => git(dir, ["merge-base", ref, "HEAD"]));
  if (mejor) return { ref: mejor.ref, origen: "detectada", ...(enIntegracion ? { rama: actual } : {}) };
  return enIntegracion ? { ref: "HEAD", origen: "actual", rama: actual } : { ref: "HEAD", origen: "ninguna" };
}

const cache = new Map();

/** Base de una carpeta git. `pedidas`: nombres en orden de preferencia; los que no existen se saltan. */
export function baseEn(dir, pedidas = []) {
  if (!existsSync(join(dir, ".git"))) return { ref: "HEAD", origen: "ninguna" };
  const cabeza = git(dir, ["rev-parse", "HEAD", "--abbrev-ref", "HEAD"]);
  if (cabeza === null) return { ref: "HEAD", origen: "ninguna" };
  const lista = git(dir, ["for-each-ref", "--format=%(refname) %(symref) %(objectname)", "refs/remotes/origin/HEAD", ...INTEGRACION.flatMap((n) => [`refs/heads/${n}`, `refs/remotes/origin/${n}`])]) ?? "";
  // El mismo turno pregunta varias veces por el mismo repo: mientras no se mueva ninguna rama, vale lo ya calculado.
  const clave = JSON.stringify([dir, pedidas]);
  const firma = `${cabeza}\n${lista}`;
  const previo = cache.get(clave);
  if (previo?.firma === firma) return previo.base;
  let base = null;
  for (const nombre of pedidas.filter(Boolean)) {
    const ref = porNombre(dir, nombre);
    if (!ref) continue;
    base = { ref, origen: "configurada", nombre };
    break;
  }
  base ??= detectar(dir, cabeza.split(/\r?\n/)[1] ?? "", lista);
  cache.set(clave, { firma, base });
  return base;
}

/** Base de un repo de la configuración (`r` = su entrada en `repos`). `pedida` = lo que vino en `--base`, si vino. */
export const baseDe = (cfg, r, pedida = null) => baseEn(cfg.abs(r.ruta), [pedida, r.ramaBase, cfg.retroalimentacion?.version?.ramaBase]);

/** Solo la referencia, para `git diff <ref>...HEAD`. */
export const refBase = (cfg, r, pedida = null) => baseDe(cfg, r, pedida).ref;

/** Base de cada repo git: { repo: ref }. Es lo que se les dice a los revisores. */
export const basesDe = (cfg, pedida = null) => Object.fromEntries(cfg.repos.filter((r) => existsSync(join(cfg.abs(r.ruta), ".git"))).map((r) => [r.nombre, refBase(cfg, r, pedida)]));

/** Rama desde la que sale un trabajo nuevo (turno de noche): la configurada, la actual si es de integración, o la detectada. */
export function ramaDePartida(cfg, r) {
  const b = baseDe(cfg, r);
  if (b.origen === "configurada") return b.nombre && existe(cfg.abs(r.ruta), b.nombre) ? b.nombre : b.ref;
  if (b.rama) return b.rama;
  // HEAD se mueve con cada commit: se fija el commit para poder comparar después.
  return b.origen === "ninguna" ? git(cfg.abs(r.ruta), ["rev-parse", "HEAD"]) ?? "HEAD" : b.ref;
}
