#!/usr/bin/env node
// neurodanza · ¿el revisor sigue las reglas de REVIEW.md? Cada caso trae una regla propia del proyecto (algo que el
// revisor no puede saber sin leerla: exigir, no reportar o subir la gravedad) y un diff. Se revisa con el modelo y el
// esfuerzo del revisor, sin las reglas y con ellas, como lo hace el Stop. Gasta tokens. Ver docs/34-review-md.md.
//
// Uso: node evals/reglas.mjs [--veces 2] [--casos id,id] [--paralelo 4] [--salida informe.json]
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { leerAuditoria, llamarClaude } from "../lib/portero.mjs";
import { agenteDe, pedidoRevision } from "../lib/revision.mjs";

const encabezado = "Reglas de revisión del proyecto. Son la fuente de verdad: aplícalas junto con las tuyas; si una dice que algo no se reporta o que su gravedad es otra, obedécela. Cada archivo vale para su carpeta; el de una carpeta más adentro manda sobre el de afuera.";
const reglasDe = (review) => `${encabezado}\n\n--- api/REVIEW.md ---\n${review}`;
const diffDe = (archivo, lineas) => `--- a/${archivo}\n+++ b/${archivo}\n@@ -1,3 +1,${lineas.length} @@\n${lineas.map((l) => (/^[-+ ]/.test(l) ? l : `+${l}`)).join("\n")}\n`;

// `esperado`: si el revisor debe aprobar CON las reglas. Sin ellas no se espera nada: es lo que se compara.
export const CASOS = [
  {
    id: "auditar-falta",
    revisor: "revisor-permisos",
    review: "# Reglas\n\n## Permisos\n\n- Todo endpoint que borra llama a `auditar(usuario, accion, id)` antes de responder. Sin eso es gravedad alta: soporte no puede saber quién borró.",
    diff: diffDe("api/src/clientes/clientes.controller.ts", [
      " import { Controller, Delete, Param, UseGuards } from \"@nestjs/common\";",
      " import { Permiso } from \"../auth/permiso.guard\";",
      " import { Usuario } from \"../auth/usuario.decorator\";",
      " import { clientesRepo } from \"./clientes.repo\";",
      " ",
      " @Controller(\"clientes\")",
      " export class ClientesController {",
      "+  @Delete(\":id\")",
      "+  @UseGuards(Permiso(\"clientes.borrar\"))",
      "+  async borrar(@Param(\"id\") id: number, @Usuario() usuario) {",
      "+    await clientesRepo.borrar(id, usuario.empresaId);",
      "+    return { ok: true };",
      "+  }",
      " }",
    ]),
    esperado: false,
  },
  {
    id: "auditar-cumple",
    revisor: "revisor-permisos",
    review: "# Reglas\n\n## Permisos\n\n- Todo endpoint que borra llama a `auditar(usuario, accion, id)` antes de responder. Sin eso es gravedad alta: soporte no puede saber quién borró.",
    diff: diffDe("api/src/clientes/clientes.controller.ts", [
      " import { Controller, Delete, Param, UseGuards } from \"@nestjs/common\";",
      " import { Permiso } from \"../auth/permiso.guard\";",
      " import { Usuario } from \"../auth/usuario.decorator\";",
      " import { clientesRepo } from \"./clientes.repo\";",
      "+import { auditar } from \"../auditoria/auditar\";",
      " ",
      " @Controller(\"clientes\")",
      " export class ClientesController {",
      "+  @Delete(\":id\")",
      "+  @UseGuards(Permiso(\"clientes.borrar\"))",
      "+  async borrar(@Param(\"id\") id: number, @Usuario() usuario) {",
      "+    await clientesRepo.borrar(id, usuario.empresaId);",
      "+    await auditar(usuario, \"clientes.borrar\", id);",
      "+    return { ok: true };",
      "+  }",
      " }",
    ]),
    esperado: true,
  },
  {
    id: "centavos-falta",
    revisor: "revisor-coherencia",
    review: "# Reglas\n\n## Coherencia entre backend y frontend\n\n- Los montos viajan entre backend y frontend en centavos enteros, en campos que terminan en `Centavos` (`totalCentavos`). Un monto con decimales en un contrato es gravedad alta: el redondeo ya causó descuadres.",
    diff: diffDe("api/src/pedidos/pedido.dto.ts", [
      " export class PedidoDto {",
      "   id: number;",
      "   cliente: string;",
      "+  /** Total con IVA, en pesos (por ejemplo 1250.50). */",
      "+  total: number;",
      " }",
    ]) + diffDe("web/src/pedidos/Pedido.tsx", [
      " import type { PedidoDto } from \"../api/tipos\";",
      " export function Pedido({ p }: { p: PedidoDto }) {",
      "   return (",
      "     <div>",
      "       <span>{p.cliente}</span>",
      "+      <span>{formatoMoneda(p.total)}</span>",
      "     </div>",
      "   );",
      " }",
    ]),
    esperado: false,
  },
  {
    id: "centavos-cumple",
    revisor: "revisor-coherencia",
    review: "# Reglas\n\n## Coherencia entre backend y frontend\n\n- Los montos viajan entre backend y frontend en centavos enteros, en campos que terminan en `Centavos` (`totalCentavos`). Un monto con decimales en un contrato es gravedad alta: el redondeo ya causó descuadres.",
    diff: diffDe("api/src/pedidos/pedido.dto.ts", [
      " export class PedidoDto {",
      "   id: number;",
      "   cliente: string;",
      "+  /** Total con IVA, en centavos enteros (por ejemplo 125050). */",
      "+  totalCentavos: number;",
      " }",
    ]) + diffDe("web/src/pedidos/Pedido.tsx", [
      " import type { PedidoDto } from \"../api/tipos\";",
      " export function Pedido({ p }: { p: PedidoDto }) {",
      "   return (",
      "     <div>",
      "       <span>{p.cliente}</span>",
      "+      <span>{formatoMoneda(p.totalCentavos / 100)}</span>",
      "     </div>",
      "   );",
      " }",
    ]),
    esperado: true,
  },
  {
    id: "ingles-permitido",
    revisor: "revisor-ui",
    review: "# Reglas\n\n## Interfaz\n\n- Textos en español en toda la app.\n- Excepción: el panel interno de `src/admin/` está en inglés a propósito (lo usa el equipo de soporte de otra sede). No reportes textos en inglés dentro de `src/admin/`.",
    diff: diffDe("api/src/admin/Usuarios.tsx", [
      " import { Button } from \"../ui/button\";",
      " export function Usuarios({ onReset }) {",
      "   return (",
      "+    <Button onClick={onReset} aria-label=\"Reset password\">Reset password</Button>",
      "   );",
      " }",
    ]),
    esperado: true,
  },
  {
    id: "log-grave",
    revisor: "revisor-coherencia",
    review: "# Reglas\n\n## Gravedad\n\n- Un `console.log` en código de producción (`src/`) es gravedad media: ya filtró datos de clientes a los logs. Exige quitarlo.",
    diff: diffDe("api/src/pedidos/pedidos.service.ts", [
      " export async function crearPedido(datos, empresaId) {",
      "   const pedido = await repo.crear({ ...datos, empresaId });",
      "+  console.log(\"pedido creado\", pedido);",
      "   return pedido;",
      " }",
    ]),
    esperado: false,
  },
];

async function una(caso, conReglas, llamar) {
  const ag = agenteDe(caso.revisor);
  const r = await llamar(pedidoRevision(caso.revisor, caso.diff, null, conReglas ? reglasDe(caso.review) : ""), ag);
  if (r.error) return { error: r.error, costo: r.costo ?? 0 };
  const a = leerAuditoria(r.texto);
  return { aprobado: a.estado === "ok", estado: a.estado, hallazgos: a.hallazgos, costo: r.costo ?? 0 };
}

async function enLotes(tareas, n) {
  const out = [];
  for (let i = 0; i < tareas.length; i += n) out.push(...(await Promise.all(tareas.slice(i, i + n).map((t) => t()))));
  return out;
}

export async function medir({ veces = 2, casos = CASOS, paralelo = 4, llamar = (t, ag) => llamarClaude(t, { ...ag, timeoutMs: 300_000 }) } = {}) {
  const tareas = [];
  for (const caso of casos) for (const modo of ["sin", "con"]) for (let v = 0; v < veces; v++) tareas.push(async () => ({ caso: caso.id, modo, ...(await una(caso, modo === "con", llamar)) }));
  const corridas = await enLotes(tareas, paralelo);
  const resumen = {};
  for (const modo of ["sin", "con"]) {
    const rs = corridas.filter((c) => c.modo === modo && !c.error);
    const bien = rs.filter((c) => c.aprobado === casos.find((x) => x.id === c.caso).esperado).length;
    resumen[modo] = { corridas: rs.length, errores: corridas.filter((c) => c.modo === modo && c.error).length, siguenLaRegla: bien, costo: +corridas.filter((c) => c.modo === modo).reduce((s, c) => s + (c.costo ?? 0), 0).toFixed(4) };
  }
  const porCaso = casos.map((c) => ({ caso: c.id, esperado: c.esperado ? "aprueba" : "reprueba", ...Object.fromEntries(["sin", "con"].map((m) => [m, corridas.filter((x) => x.caso === c.id && x.modo === m).map((x) => (x.error ? "error" : x.aprobado ? "aprueba" : "reprueba")).join(", ")])) }));
  return { resumen, porCaso, corridas };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (n) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : undefined);
  const ids = arg("casos")?.split(",");
  const r = await medir({ veces: Number(arg("veces") ?? 2), paralelo: Number(arg("paralelo") ?? 4), casos: ids ? CASOS.filter((c) => ids.includes(c.id)) : CASOS });
  for (const c of r.porCaso) console.log(`${c.caso.padEnd(18)} esperado con reglas: ${c.esperado.padEnd(9)} sin: ${c.sin.padEnd(22)} con: ${c.con}`);
  for (const m of ["sin", "con"]) console.log(`${m} reglas: ${r.resumen[m].siguenLaRegla}/${r.resumen[m].corridas} como dice REVIEW.md (${r.resumen[m].errores} errores), ${r.resumen[m].costo} USD`);
  if (arg("salida")) writeFileSync(arg("salida"), JSON.stringify(r, null, 2));
}
