#!/usr/bin/env node
// neurodanza · eval del juez de vigencia (lib/vigencia.mjs) con Claude de verdad: gasta tokens (unos centavos).
// Cada grupo de evals/vigencia-casos.mjs son los candidatos reales de un repo; el juez los recibe juntos, como en uso.
// Mide los avisos («vieja»): cuántos son reales (precisión) y cuántas memorias viejas de verdad avisa (cobertura).
// Ver docs/33-vigencia.md.
//
// Uso: node evals/vigencia.mjs [--veces 1] [--modelo haiku] [--salida x.json]
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { llamarClaude } from "../lib/portero.mjs";
import { juzgar, SISTEMA_JUEZ } from "../lib/vigencia.mjs";
import { CASOS } from "./vigencia-casos.mjs";

/** Corre el juez sobre cada grupo y cuenta avisos reales, falsos y memorias viejas que no avisó. */
export async function medir({ veces = 1, llamar }) {
  const grupos = [...new Set(CASOS.map((c) => c.grupo))];
  const filas = [];
  let costo = 0;
  for (let v = 0; v < veces; v++)
    for (const g of grupos) {
      const casos = CASOS.filter((c) => c.grupo === g);
      // `juzgar` recibe lo mismo que en uso: fuentes con sus candidatos; el contexto va fijo en el caso.
      const res = [{ id: `g${g}`, nombre: casos[0].fuente, refs: casos, faltan: casos.map(({ ref, tipo, frase }) => ({ ref, tipo, frase })) }];
      const bs = { contexto: Object.fromEntries(casos.map((c) => [c.ref, c.contexto])) };
      const j = await juzgar(res, bs, { llamar, contexto: (ref) => bs.contexto[ref] });
      costo += j.costo ?? 0;
      const avisa = new Set(j.res[0].faltan.map((f) => f.ref));
      for (const c of casos) filas.push({ vez: v + 1, grupo: g, ref: c.ref, esperado: c.esperado, avisa: avisa.has(c.ref), veredicto: [...j.res[0].faltan, ...(j.res[0].descartadas ?? [])].find((f) => f.ref === c.ref)?.veredicto ?? "?" });
    }
  const reales = filas.filter((f) => f.avisa && f.esperado === "vieja").length;
  const falsos = filas.filter((f) => f.avisa && f.esperado !== "vieja").length;
  const viejas = filas.filter((f) => f.esperado === "vieja").length;
  return { filas, reales, falsos, viejas, precision: reales + falsos ? reales / (reales + falsos) : 1, cobertura: viejas ? reales / viejas : 1, costo };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (n, d) => {
    const i = process.argv.indexOf(`--${n}`);
    return i > 0 ? process.argv[i + 1] : d;
  };
  const modelo = arg("modelo", "haiku");
  const r = await medir({ veces: Number(arg("veces", 1)), llamar: (t) => llamarClaude(t, { sistema: SISTEMA_JUEZ, modelo, timeoutMs: 120_000 }) });
  for (const f of r.filas.filter((x) => x.avisa !== (x.esperado === "vieja"))) console.log(`✖ vez ${f.vez} · ${f.ref}: esperado ${f.esperado}, el juez dijo ${f.veredicto}`);
  console.log(`\nAvisos: ${r.reales + r.falsos} (${r.reales} reales, ${r.falsos} falsos) · precisión ${(r.precision * 100).toFixed(0)} % · cobertura ${r.reales} de ${r.viejas} (${(r.cobertura * 100).toFixed(0)} %) · ${r.costo.toFixed(4)} USD`);
  if (arg("salida")) writeFileSync(arg("salida"), JSON.stringify(r, null, 2));
}
