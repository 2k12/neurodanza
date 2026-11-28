import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { api, token } from "../lib/app.mjs";
import { loadConfig } from "../lib/config.mjs";
import { peticion } from "../lib/fantasmas.mjs";
import { campo, cookiesDe, encabezadoSesion } from "../lib/sesion.mjs";

/** App que entra con cookie httpOnly y no devuelve token, como muchas apps con sesión de servidor. */
function appConCookie({ redirige = false, formulario = false } = {}) {
  const estado = { logins: 0, sesiones: new Map(), cuerpos: [] };
  const srv = createServer((req, res) => {
    let cuerpo = "";
    req.on("data", (c) => (cuerpo += c));
    req.on("end", () => {
      if (req.url === "/api/auth/login" && req.method === "POST") {
        estado.cuerpos.push({ tipo: req.headers["content-type"], cuerpo });
        const d = formulario ? Object.fromEntries(new URLSearchParams(cuerpo)) : JSON.parse(cuerpo || "{}");
        if (d.clave !== "Clave1!") return res.writeHead(401).end('{"error":"credenciales"}');
        estado.logins++;
        const sid = `s${estado.logins}`;
        estado.sesiones.set(sid, d.email);
        const cookies = [`sid=${sid}; Path=/; HttpOnly; SameSite=Lax`, "csrf_viejo=; Max-Age=0; Path=/", "tema=oscuro; Path=/"];
        if (redirige) return res.writeHead(302, { Location: "/inicio", "Set-Cookie": cookies }).end();
        return res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": cookies }).end('{"ok":true}');
      }
      const sid = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
      const quien = estado.sesiones.get(sid);
      if (!quien) return res.writeHead(401).end('{"error":"sin sesión"}');
      if (req.url === "/api/auth/me") return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ email: quien, authorization: req.headers.authorization ?? null }));
      res.writeHead(404).end();
    });
  });
  return new Promise((r) => srv.listen(0, () => r({ srv, estado, url: `http://localhost:${srv.address().port}` })));
}

function proyecto(url, login = {}) {
  const root = mkdtempSync(join(tmpdir(), "nd-sesion-"));
  mkdirSync(join(root, ".claude", "personas"), { recursive: true });
  writeFileSync(join(root, ".claude", "personas", "personas.json"), JSON.stringify({ personas: [{ id: "demo", nombre: "Demo", rol: "CLIENTE" }] }));
  writeFileSync(join(root, "neurodanza.config.json"), JSON.stringify({ repos: [{ nombre: "api", ruta: "." }], autoconfigurar: false, autoajuste: { activo: false }, app: { urls: [url] }, panel: { usuarios: { login: { url: "/api/auth/login", cuerpo: { email: "admin@x.com", clave: "Clave1!" }, ...login }, email: "persona.{id}@x.com", clave: "Clave1!" } } }));
  return { root, cfg: loadConfig(root) };
}

test("sesión: cookiesDe toma nombre=valor, descarta atributos y las cookies que se borran", () => {
  const h = new Headers();
  h.append("set-cookie", "sid=abc; Path=/; HttpOnly");
  h.append("set-cookie", "viejo=; Max-Age=0");
  h.append("set-cookie", "tema=oscuro; Expires=Wed, 21 Oct 2099 07:28:00 GMT");
  assert.equal(cookiesDe({ headers: h }), "sid=abc; tema=oscuro");
  assert.equal(cookiesDe({ headers: new Headers() }), "");
  assert.deepEqual(encabezadoSesion({ cookie: "sid=abc" }), { Cookie: "sid=abc" });
  assert.deepEqual(encabezadoSesion({ token: "t" }), { Authorization: "Bearer t" });
  assert.deepEqual(encabezadoSesion(null), {});
  assert.equal(campo({ data: { token: "x" } }, "data.token"), "x");
});

test("sesión: la CLI entra con la cookie del login, la manda como Cookie (sin Bearer) y la guarda en caché", async () => {
  const a = await appConCookie();
  const { root, cfg } = proyecto(a.url);
  try {
    const r = await api(cfg, { ruta: "/api/auth/me", como: "demo" });
    assert.equal(r.status, 200, r.texto);
    assert.deepEqual(JSON.parse(r.texto), { email: "persona.demo@x.com", authorization: null });
    await api(cfg, { ruta: "/api/auth/me", como: "demo" });
    assert.equal(a.estado.logins, 1, "la segunda usa la cookie en caché");
    const guardada = JSON.parse(readFileSync(join(root, ".neurodanza", "app", "sesiones.json"), "utf8")).demo;
    assert.equal(guardada.cookie, "sid=s1; tema=oscuro");
    // La sesión del servidor venció: con 401 entra de nuevo una vez.
    a.estado.sesiones.clear();
    assert.equal((await api(cfg, { ruta: "/api/auth/me", como: "demo" })).status, 200);
    assert.equal(a.estado.logins, 2);
  } finally {
    a.srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("sesión: un login que redirige (302) no pierde la cookie; uno de formulario manda urlencoded", async () => {
  const a = await appConCookie({ redirige: true, formulario: true });
  const { root, cfg } = proyecto(a.url, { formato: "form" });
  try {
    assert.equal((await api(cfg, { ruta: "/api/auth/me", como: "demo" })).status, 200);
    assert.equal(a.estado.cuerpos[0].tipo, "application/x-www-form-urlencoded");
    assert.match(a.estado.cuerpos[0].cuerpo, /email=persona\.demo%40x\.com&clave=Clave1%21/);
  } finally {
    a.srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("sesión: los fantasmas entran con cookie igual que la CLI", async () => {
  const a = await appConCookie();
  const { root, cfg } = proyecto(a.url);
  try {
    const r = await peticion(cfg, { usuario: "demo", ruta: "/api/auth/me" });
    assert.equal(r.status, 200);
    assert.equal(JSON.parse(r.cuerpo).email, "persona.demo@x.com");
  } finally {
    a.srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("sesión: el error dice qué faltó; sesion \"token\" no acepta la cookie; credenciales malas no dejan sesión", async () => {
  const a = await appConCookie();
  try {
    const soloToken = proyecto(a.url, { sesion: "token" });
    await assert.rejects(token(soloToken.cfg, "demo"), /HTTP 200, sin token en «accessToken»/);
    const mala = proyecto(a.url);
    writeFileSync(join(mala.root, "neurodanza.config.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(mala.root, "neurodanza.config.json"), "utf8")), panel: { usuarios: { login: { url: "/api/auth/login", cuerpo: {} }, email: "x@x.com", clave: "mala" } } }));
    await assert.rejects(token(loadConfig(mala.root), "demo"), /HTTP 401, sin token en «accessToken» ni cookie de sesión/);
    await assert.rejects(token(proyecto(a.url, { sesion: "otra" }).cfg, "demo"), /login\.sesion/);
    for (const p of [soloToken, mala]) rmSync(p.root, { recursive: true, force: true });
  } finally {
    a.srv.close();
  }
});

test("sesión: con app.encabezados (redirecciones a mano) el login que redirige tampoco pierde la cookie", async () => {
  const a = await appConCookie({ redirige: true });
  const { root } = proyecto(a.url);
  try {
    const f = join(root, "neurodanza.config.json");
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), app: { urls: [a.url], encabezados: { "X-Empresa": "1" } } }));
    assert.equal((await api(loadConfig(root), { ruta: "/api/auth/me", como: "demo" })).status, 200);
  } finally {
    a.srv.close();
    rmSync(root, { recursive: true, force: true });
  }
});
