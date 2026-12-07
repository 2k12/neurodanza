// neurodanza · la última revisión de vigencia, para leerla sin cargar el revisor (lo usan la barrera y el operador en
// cada herramienta). Sin dependencias del plugin: el operador la importa y vigencia.mjs importa al operador vía constructos.
import { readFileSync } from "node:fs";

export const cacheDe = (cfg) => cfg.abs(".neurodanza/vigencia.json");

/** Lo que faltaba en la última revisión, por id de fuente (`constructo:etiqueta`, firma del error o archivo). */
export function faltantes(cfg) {
  try {
    const c = JSON.parse(readFileSync(cacheDe(cfg), "utf8"));
    return Object.fromEntries((c.fuentes ?? []).filter((f) => f.faltan?.length).map((f) => [f.id, f.faltan.map((x) => x.ref)]));
  } catch {
    return {};
  }
}

export const listaRefs = (refs, max = 4) => `${refs.slice(0, max).map((r) => `\`${r}\``).join(", ")}${refs.length > max ? ` y ${refs.length - max} más` : ""}`;

/** Nota para pegar junto a una lección o una solución cuya memoria nombra cosas que ya no existen. */
export const notaVigencia = (refs) => (refs?.length ? ` (⚠ nombra ${listaRefs(refs)}, que ya no está en el código: compruébalo antes de aplicarla)` : "");
