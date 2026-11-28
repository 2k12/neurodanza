#!/usr/bin/env node
// neurodanza · ¿el zoom por niveles baja la exploración? Las mismas tareas con Claude Code de verdad, en un proyecto
// generado de ~170 archivos (24 módulos de backend, utilidades comunes y pantallas), sin zoom y con zoom. Mide cuántas
// lecturas y búsquedas hace antes de la primera edición, tokens, USD y si el arreglo pasa una prueba que no ve.
// Las tareas describen el síntoma, no el archivo: el error vive en una utilidad común que usa el módulo nombrado.
// Gasta tokens. Ver docs/31-zoom.md.
//
// Uso: node zoom.mjs [--modelo sonnet] [--tareas iva,empresa,redondeo] [--modos sin,con,pregunta,plugin,plugin0,impl,impl0] [--escala 0] [--veces 1] [--tope 1.5] [--conservar]
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resumir } from "./costo.mjs";
import { matarArbol } from "../lib/procesos.mjs";

const MODULOS = ["pedidos", "clientes", "productos", "facturas", "pagos", "envios", "proveedores", "inventario", "usuarios", "sucursales", "bodegas", "compras", "ventas", "cotizaciones", "devoluciones", "notas", "monedas", "categorias", "marcas", "promociones", "reportes", "auditoria", "contratos", "cuentas"];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** Relleno realista: funciones que hacen algo, para que leer un archivo cueste lo que cuesta de verdad. */
const relleno = (m, n) => Array.from({ length: n }, (_, i) => `export function ${m}Auxiliar${i}(items, opciones = {}) {\n  const limite = Math.min(Number(opciones.limite ?? 20), 100);\n  const orden = opciones.orden === "desc" ? -1 : 1;\n  return [...items]\n    .filter((x) => x && x.activo !== false)\n    .sort((a, b) => (a.creado < b.creado ? -orden : orden))\n    .slice(0, limite)\n    .map((x) => ({ ...x, etiqueta: \`${m}-\${x.id}\` }));\n}\n`).join("\n");

/**
 * Con `escala` > 0, cada archivo de `src/` (menos db.mjs) lleva `escala` funciones de relleno antes de las suyas y
 * otras tantas después: unas 10 × 2 × escala líneas más, y el código que importa queda en el medio, como en un
 * proyecto real. Con 0, el banco chico de la primera medición.
 */
export function generar(root, { escala = 0 } = {}) {
  const w = (rel, s) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    if (escala && /\/src\//.test(rel) && rel.endsWith(".mjs") && !rel.endsWith("db.mjs")) {
      const id = rel.replace(/^.*\//, "").replace(/\.mjs$/, "").replace(/[^a-zA-Z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ""));
      const ls = s.split("\n");
      const fin = ls.findLastIndex((l) => /^import\b/.test(l)) + 1;
      s = [...ls.slice(0, fin), "", relleno(`${id}Antes`, escala), ...ls.slice(fin), "", relleno(`${id}Despues`, escala)].join("\n");
    }
    writeFileSync(join(root, rel), s);
  };
  w("AGENTS.md", "# Reglas\n\n- Toda consulta filtra por `empresaId`, tomado de la sesión.\n- Los montos se calculan con las utilidades de `api/src/comun/`.\n- Pruebas con `node --test`.\n");
  w("api/package.json", '{ "name": "api", "type": "module", "scripts": { "test": "node --test" } }\n');
  w("web/package.json", '{ "name": "web", "type": "module", "scripts": { "test": "node --test" } }\n');
  // Utilidades comunes (aquí viven los errores sembrados).
  w("api/src/comun/montos/impuestos.mjs", `// Impuestos sobre montos en centavos.\nexport const TASA_IVA = 0.19;\n\n/** Total con IVA de una base con descuento (porcentaje 0-100). */\nexport function totalConImpuesto(baseCentavos, descuentoPct = 0) {\n  const iva = Math.round(baseCentavos * TASA_IVA);\n  const conDescuento = Math.round(baseCentavos * (1 - descuentoPct / 100));\n  return conDescuento + iva;\n}\n\nexport function ivaDe(baseCentavos) {\n  return Math.round(baseCentavos * TASA_IVA);\n}\n\n${relleno("impuestos", 3)}`);
  w("api/src/comun/montos/centavos.mjs", `export const aCentavos = (n) => Math.round(Number(n) * 100);\nexport const aPesos = (c) => c / 100;\n\n${relleno("centavos", 3)}`);
  w("api/src/comun/datos/consulta.mjs", `import { db } from "../../db.mjs";\n\n/** Filas de una tabla para la empresa del usuario, con filtros simples. */\nexport function filasDe(tabla, usuario, filtros = {}) {\n  return (db[tabla] ?? []).filter((f) => Object.entries(filtros).every(([k, v]) => f[k] === v));\n}\n\nexport function filaDe(tabla, usuario, id) {\n  return (db[tabla] ?? []).find((f) => f.id === id && f.empresaId === usuario.empresaId) ?? null;\n}\n\n${relleno("consulta", 3)}`);
  w("api/src/comun/datos/paginar.mjs", `export function paginar(items, pagina = 1, limite = 20) {\n  const desde = (Math.max(1, pagina) - 1) * limite;\n  return items.slice(desde, desde + limite);\n}\n\n${relleno("paginar", 2)}`);
  w("api/src/comun/fechas.mjs", `export const hoy = () => new Date().toISOString().slice(0, 10);\n\n/** Días completos entre dos fechas ISO (aaaa-mm-dd). */\nexport function diasEntre(desdeIso, hastaIso) {\n  const ms = Date.parse(hastaIso) - Date.parse(desdeIso);\n  return Math.floor(ms / 86400000) + 1;\n}\n\n${relleno("fechas", 3)}`);
  w("api/src/db.mjs", `export const db = {\n${MODULOS.map((m) => `  ${m}: [],`).join("\n")}\n};\n`);
  for (const m of MODULOS) {
    const M = cap(m);
    const usaImpuesto = ["cotizaciones", "facturas", "ventas"].includes(m);
    w(`api/src/${m}/${m}.repo.mjs`, `import { filasDe, filaDe } from "../comun/datos/consulta.mjs";\n\nexport function listar${M}(usuario, filtros = {}) {\n  return filasDe("${m}", usuario, filtros);\n}\n\nexport function uno${M}(usuario, id) {\n  return filaDe("${m}", usuario, id);\n}\n\n${relleno(m + "Repo", 2)}`);
    w(`api/src/${m}/${m}.servicio.mjs`, `import { listar${M}, uno${M} } from "./${m}.repo.mjs";\nimport { paginar } from "../comun/datos/paginar.mjs";\n${usaImpuesto ? 'import { totalConImpuesto } from "../comun/montos/impuestos.mjs";\n' : ""}${m === "contratos" ? 'import { diasEntre } from "../comun/fechas.mjs";\n' : ""}\nexport function listado${M}(usuario, q = {}) {\n  return paginar(listar${M}(usuario, q.estado ? { estado: q.estado } : {}), Number(q.pagina ?? 1), Number(q.limite ?? 20));\n}\n${m === "contratos" ? "\nexport function diasParaVencer(contrato, hoyIso) {\n  return diasEntre(hoyIso, contrato.vence);\n}\n" : ""}\nexport function detalle${M}(usuario, id) {\n  const x = uno${M}(usuario, id);\n  if (!x) return { status: 404, error: "No existe" };\n  return { status: 200, dato: ${usaImpuesto ? "{ ...x, totalCentavos: totalConImpuesto(x.baseCentavos, x.descuentoPct) }" : "x"} };\n}\n\n${relleno(m + "Servicio", 2)}`);
    w(`api/src/${m}/${m}.rutas.mjs`, `import { listado${M}, detalle${M} } from "./${m}.servicio.mjs";\n\nexport const rutas = [\n  { metodo: "get", ruta: "/${m}", accion: (req) => listado${M}(req.usuario, req.query) },\n  { metodo: "get", ruta: "/${m}/:id", accion: (req) => detalle${M}(req.usuario, Number(req.params.id)) },\n];\n`);
    w(`api/src/${m}/${m}.validacion.mjs`, `export function validar${M}(d) {\n  const errores = {};\n  if (!d?.nombre) errores.nombre = "El nombre es obligatorio";\n  return errores;\n}\n\n${relleno(m + "Validacion", 1)}`);
    w(`api/test/${m}.test.mjs`, `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { validar${M} } from "../src/${m}/${m}.validacion.mjs";\ntest("${m}: nombre obligatorio", () => assert.ok(validar${M}({}).nombre));\n`);
    w(`web/src/pantallas/${m}/lista.mjs`, `import { formatoMonto } from "../../lib/formato/numeros.mjs";\nexport function fila${M}(x) {\n  return [x.id, x.nombre, formatoMonto(x.totalCentavos ?? 0)].join(" | ");\n}\n\n${relleno(m + "Lista", 1)}`);
  }
  w("web/src/lib/formato/numeros.mjs", `/** Monto en centavos como texto con 2 decimales y separador de miles. */\nexport function formatoMonto(centavos) {\n  const pesos = centavos / 100;\n  const [ent, dec = ""] = String(pesos).split(".");\n  return \`\${ent.replace(/\\B(?=(\\d{3})+(?!\\d))/g, ".")},\${(dec + "00").slice(0, 3)}\`;\n}\n\n${relleno("numeros", 2)}`);
  w("web/src/lib/formato/fechas.mjs", `export const fechaCorta = (iso) => iso.slice(0, 10).split("-").reverse().join("/");\n\n${relleno("fechasWeb", 2)}`);
  w("web/src/pantallas/reportes/exportar.mjs", `import { formatoMonto } from "../../lib/formato/numeros.mjs";\nexport const lineaCsv = (x) => [x.id, formatoMonto(x.totalCentavos)].join(";");\n`);
  for (const r of ["api", "web"]) {
    const g = (...a) => execFileSync("git", a, { cwd: join(root, r), stdio: "ignore" });
    g("init", "-q", "-b", "main");
    for (const [k, v] of [["user.email", "banco@localhost"], ["user.name", "banco"], ["core.autocrlf", "false"]]) g("config", k, v);
    g("add", ".");
    g("commit", "-qm", "inicio");
  }
  w("neurodanza.config.json", JSON.stringify({ repos: [{ nombre: "api", ruta: "api", codigo: ["src/**"] }, { nombre: "web", ruta: "web", codigo: ["src/**"] }], autoajuste: { activo: false }, autoconfigurar: false }));
}

export const TAREAS = {
  iva: {
    pedido: "En el detalle de una cotización con descuento, el total sale más alto de lo que debería: el IVA se está calculando sobre el precio sin descuento. Corrígelo para que el IVA se calcule sobre el monto ya descontado.",
    oculta: 'const { detalleCotizaciones } = await import("./api/src/cotizaciones/cotizaciones.servicio.mjs");\nconst { db } = await import("./api/src/db.mjs");\ndb.cotizaciones.push({ id: 1, empresaId: 1, baseCentavos: 10000, descuentoPct: 10 });\nassert.equal(detalleCotizaciones({ empresaId: 1 }, 1).dato.totalCentavos, 10710);\ndb.cotizaciones.push({ id: 2, empresaId: 1, baseCentavos: 5000, descuentoPct: 0 });\nassert.equal(detalleCotizaciones({ empresaId: 1 }, 2).dato.totalCentavos, 5950);\n',
  },
  empresa: {
    pedido: "Un usuario ve en el listado de devoluciones las devoluciones de otras empresas. Corrígelo sin romper los demás listados.",
    oculta: 'const { listadoDevoluciones } = await import("./api/src/devoluciones/devoluciones.servicio.mjs");\nconst { db } = await import("./api/src/db.mjs");\ndb.devoluciones.push({ id: 1, empresaId: 1, estado: "abierta" }, { id: 2, empresaId: 2, estado: "abierta" });\nassert.deepEqual(listadoDevoluciones({ empresaId: 1 }).map((x) => x.id), [1]);\nassert.deepEqual(listadoDevoluciones({ empresaId: 1 }, { estado: "abierta" }).map((x) => x.id), [1]);\n',
  },
  // Tareas nuevas: no se miraron al ajustar el ranking de `zoom.mjs --que` (las tres de antes sí).
  vencimiento: {
    pedido: "En los contratos, los días que faltan para el vencimiento salen con un día de más: del 1 al 10 de marzo dice 10 y deberían ser 9.",
    oculta: 'const { diasParaVencer } = await import("./api/src/contratos/contratos.servicio.mjs");\nassert.equal(diasParaVencer({ vence: "2026-03-10" }, "2026-03-01"), 9);\nassert.equal(diasParaVencer({ vence: "2026-03-01" }, "2026-03-01"), 0);\nassert.equal(diasParaVencer({ vence: "2026-04-01" }, "2026-03-01"), 31);\n',
  },
  espacios: {
    pedido: "Al crear un proveedor, un nombre de solo espacios se acepta como válido. Debe dar el mismo error que si no tiene nombre.",
    oculta: 'const { validarProveedores } = await import("./api/src/proveedores/proveedores.validacion.mjs");\nassert.equal(validarProveedores({ nombre: "   " }).nombre, "El nombre es obligatorio");\nassert.equal(validarProveedores({}).nombre, "El nombre es obligatorio");\nassert.equal(validarProveedores({ nombre: " Ana " }).nombre, undefined);\n',
  },
  limite: {
    pedido: "En el listado de inventario, si pido limite=500 me devuelve 500 filas. El máximo por página debe ser 100.",
    oculta: 'const { listadoInventario } = await import("./api/src/inventario/inventario.servicio.mjs");\nconst { db } = await import("./api/src/db.mjs");\nfor (let i = 1; i <= 300; i++) db.inventario.push({ id: i, empresaId: 1 });\nassert.equal(listadoInventario({ empresaId: 1 }, { limite: 500 }).length, 100);\nassert.equal(listadoInventario({ empresaId: 1 }, { limite: 50 }).length, 50);\nassert.equal(listadoInventario({ empresaId: 1 }).length, 20);\n',
  },
  redondeo: {
    pedido: "En la exportación del reporte, un total de 10,5 pesos sale como «10,500» en vez de «10,50», y 1234,5 sale «1.234,500». Corrígelo.",
    oculta: 'const { lineaCsv } = await import("./web/src/pantallas/reportes/exportar.mjs");\nassert.equal(lineaCsv({ id: 1, totalCentavos: 1050 }), "1;10,50");\nassert.equal(lineaCsv({ id: 4, totalCentavos: 1000 }), "4;10,00");\nassert.equal(lineaCsv({ id: 2, totalCentavos: 123450 }), "2;1.234,50");\nassert.equal(lineaCsv({ id: 3, totalCentavos: 5 }), "3;0,05");\n',
  },
};

const PREGUNTA = (plugin) => `Para ubicarte en el proyecto, antes de Grep, Glob o Read amplios, haz UNA pregunta al zoom con palabras del pedido:\n- \`node "${plugin}/lib/zoom.mjs" --que "<palabras del pedido>"\`: las funciones más probables de todo el proyecto, cada una con su archivo, su rango de líneas, qué la llama y qué usa.\nDespués lee solo los rangos que necesites con Read (offset y limit), varios en la misma vuelta: Claude Code deja editar después de leer un rango. Lee un archivo entero solo si de verdad necesitas el resto.`;
const ZOOM = (plugin) => `Para ubicarte en el proyecto usa primero el zoom por niveles, antes de Grep, Glob o Read amplios:\n- \`node "${plugin}/lib/zoom.mjs"\`: el proyecto (repos y cuadrantes).\n- \`node "${plugin}/lib/zoom.mjs" <repo>:<carpeta>\`: un cuadrante (subcuadrantes o archivos, con exportaciones, rutas, quién usa qué y ⚑ líneas de permisos o empresa).\n- \`node "${plugin}/lib/zoom.mjs" <repo>:<archivo>\`: el archivo: cada exportación con su línea, quién lo usa y sus pruebas.\n- \`node "${plugin}/lib/zoom.mjs" <repo>:<archivo>#<nombre>\`: el código real de esa función.\nEl zoom es un mapa: antes de editar, lee el código.`;

/** Herramientas antes de la primera edición (puro). */
export function exploracion(msgs) {
  const usos = msgs.filter((m) => m.type === "assistant").flatMap((m) => (Array.isArray(m.message?.content) ? m.message.content : [])).filter((c) => c.type === "tool_use");
  const i = usos.findIndex((c) => ["Edit", "Write", "MultiEdit"].includes(c.name));
  const antes = i < 0 ? usos : usos.slice(0, i);
  const cuenta = (f) => antes.filter(f).length;
  return { antesDeEditar: antes.length, lecturas: cuenta((c) => c.name === "Read"), lecturasEnteras: cuenta((c) => c.name === "Read" && !c.input?.limit), busquedas: cuenta((c) => c.name === "Grep" || c.name === "Glob"), zoom: cuenta((c) => c.name === "Bash" && /zoom\.mjs/.test(c.input?.command ?? "")), otrasTerminal: cuenta((c) => (c.name === "Bash" || c.name === "PowerShell") && !/zoom\.mjs/.test(c.input?.command ?? "")), edito: i >= 0 };
}

/**
 * impl / impl0: el implementador como lo lanza el director. `director.mjs preparar` crea el worktree de api, el
 * contrato lleva el índice enfocado y, en impl, la sección del zoom con --tarea. Corre en su worktree con las
 * instrucciones de agents/implementador.md; la prueba oculta mira el worktree.
 */
async function prepararImplementador(root, tarea, modo, plugin) {
  const { loadConfig } = await import("../lib/config.mjs");
  const { contrato, preparar, seccionIndice, seccionZoom } = await import("../lib/director.mjs");
  const cfg = loadConfig(root);
  const t = preparar(cfg, { tarea: "t1", repos: ["api"], archivos: { api: ["src/**", "test/**"] }, objetivo: TAREAS[tarea].pedido, terminado: "el arreglo hecho y verificado con sus pruebas" });
  const texto = contrato({ ...t, tarea: t.id, maxPasos: 60, secciones: [modo === "impl" ? seccionZoom({ ...cfg, zoom: { ...cfg.zoom, implementador: true } }, t) : "", seccionIndice(cfg, t)], proyecto: root.replace(/\\/g, "/") });
  const cuerpo = readFileSync(join(plugin, "agents", "implementador.md"), "utf8").replace(/^---[\s\S]*?---\s*/, "");
  return { cwd: t.repos[0].ruta, sistema: cuerpo, mensaje: `${texto}\n\nTarea: ${TAREAS[tarea].pedido}` , dirOculta: dirname(t.repos[0].ruta) };
}

async function correr(root, tarea, modo, { plugin, modelo, tope }) {
  const sistema = join(root, "..", `${root.split(/[\\/]/).pop()}.txt`);
  const p = plugin.replace(/\\/g, "/");
  const impl = modo.startsWith("impl") ? await prepararImplementador(root, tarea, modo, plugin) : null;
  writeFileSync(sistema, impl ? impl.sistema : modo === "con" ? ZOOM(p) : modo === "pregunta" ? PREGUNTA(p) : "Proyecto con dos repos: api y web.");
  const args = ["-p", "--setting-sources", "", "--strict-mcp-config", "--permission-mode", "bypassPermissions", "--model", modelo, "--max-budget-usd", String(tope), "--no-session-persistence", "--output-format", "stream-json", "--verbose", "--append-system-prompt-file", sistema, ...(modo.startsWith("plugin") ? ["--plugin-dir", plugin] : [])];
  // plugin: el plugin tal cual (la línea del zoom llega al iniciar); plugin0: el plugin con zoom.pregunta false.
  if (modo === "plugin0") {
    const f = join(root, "neurodanza.config.json");
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), zoom: { pregunta: false } }));
  }
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^CLAUDE(CODE|_CODE)_(?!OAUTH|USE)/.test(k) || k === "CLAUDECODE") delete env[k];
  const t0 = Date.now();
  return new Promise((ok) => {
    const win = process.platform === "win32";
    const h = spawn("claude", win ? args.map((a) => `"${a}"`) : args, { cwd: impl?.cwd ?? root, env, shell: win, windowsHide: true, detached: !win });
    let out = "";
    let err = "";
    const reloj = setTimeout(() => matarArbol(h.pid), 15 * 60_000);
    h.stdout.on("data", (x) => (out += x));
    h.stderr.on("data", (x) => (err += x));
    h.on("close", () => {
      clearTimeout(reloj);
      rmSync(sistema, { force: true });
      const msgs = out.split(/\r?\n/).flatMap((l) => {
        try {
          return [JSON.parse(l)];
        } catch {
          return [];
        }
      });
      const dirO = impl?.dirOculta ?? root;
      writeFileSync(join(dirO, "oculta.mjs"), `import assert from "node:assert/strict";\n${TAREAS[tarea].oculta}`);
      const p = spawnSync(process.execPath, [join(dirO, "oculta.mjs")], { encoding: "utf8", cwd: dirO });
      if (process.argv.includes("--conservar")) writeFileSync(join(root, "traza.jsonl"), out);
      const r = resumir(msgs);
      ok({ tarea, modo, ...exploracion(msgs), usd: r.usd, entrada: r.entrada + r.cacheLeida, salida: r.salida, turnos: r.turnos, seg: Math.round((Date.now() - t0) / 1000), pasa: p.status === 0, ...(p.status ? { fallo: p.stderr.match(/(AssertionError|Error)[^\n]*/)?.[0]?.slice(0, 160) } : {}), ...(r.usd === null ? { error: (err || out).slice(-300) } : {}) });
    });
    h.stdin.end(impl ? impl.mensaje : `${TAREAS[tarea].pedido}\n\nNo preguntes nada. No hagas commit.`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (n, d) => {
    const i = process.argv.indexOf(`--${n}`);
    return i > 0 ? process.argv[i + 1] : d;
  };
  const op = { plugin: resolve(arg("plugin", fileURLToPath(new URL("..", import.meta.url)))), modelo: arg("modelo", "sonnet"), tope: Number(arg("tope", "1.5")) };
  const filas = [];
  for (let v = 0; v < Number(arg("veces", "1")); v++)
    for (const tarea of arg("tareas", "iva,empresa,redondeo").split(","))
      for (const modo of arg("modos", "sin,con").split(",")) {
        const root = mkdtempSync(join(tmpdir(), "nd-zoom-eval-"));
        generar(root, { escala: Number(arg("escala", "0")) });
        const f = await correr(root, tarea, modo, op);
        filas.push(f);
        console.error(JSON.stringify(f));
        if (!process.argv.includes("--conservar")) rmSync(root, { recursive: true, force: true, maxRetries: 5 });
      }
  console.log(JSON.stringify({ modelo: op.modelo, filas }, null, 1));
}
