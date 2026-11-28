// neurodanza · entrar a la app como una persona, por API: con un token en la respuesta del login (Authorization:
// Bearer) o con la cookie de sesión que pone el login (Set-Cookie → Cookie). Lo usan la CLI de la app (app.mjs) y
// los fantasmas (fantasmas.mjs). Ver docs/21-cli-de-la-app.md.
//
// La definición del login (`panel.usuarios.login` o `fantasmas.login`):
//   url, metodo (POST), cuerpo (con {email} y {clave}), formato ("json" o "form"),
//   token (campo de la respuesta con el token; admite "data.token"; por defecto "accessToken"),
//   sesion ("auto": token si viene, si no la cookie; "token"; "cookie").
import { expandir, pedirApp } from "./encabezados.mjs";

/** Valor de un campo con puntos (`data.token`) en un objeto, o undefined. */
export const campo = (obj, ruta) => String(ruta).split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);

/**
 * Cookies que pone una respuesta, listas para mandar como `Cookie` (puro salvo leer los encabezados).
 * Solo `nombre=valor`; se descartan los atributos (Path, HttpOnly…) y las que se borran (valor vacío o Max-Age=0).
 */
export function cookiesDe(res) {
  const lineas = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : (res.headers.get("set-cookie") ?? "").split(/,(?=\s*[^;=\s]+=)/).filter(Boolean);
  const out = new Map();
  for (const l of lineas) {
    const [par, ...attrs] = l.split(";");
    const i = par.indexOf("=");
    if (i <= 0) continue;
    const nombre = par.slice(0, i).trim();
    const valor = par.slice(i + 1).trim();
    const borra = !valor || attrs.some((a) => /^\s*max-age\s*=\s*0\s*$/i.test(a) || /^\s*expires\s*=\s*thu, 01 jan 1970/i.test(a));
    if (borra) out.delete(nombre);
    else out.set(nombre, valor);
  }
  return [...out].map(([k, v]) => `${k}=${v}`).join("; ");
}

/** Encabezados de una sesión: el token como Bearer o las cookies. */
export const encabezadoSesion = (s) => (s?.token ? { Authorization: `Bearer ${s.token}` } : s?.cookie ? { Cookie: s.cookie } : {});

/**
 * Entra con `def` y las variables de la persona. Devuelve `{ token }` o `{ cookie }`. No sigue la redirección del
 * login, para no perder la cookie que pone esa respuesta. Lanza un error que dice qué faltó, sin mostrar secretos.
 */
export async function entrar(cfg, url, def, vars, { quien = "la persona" } = {}) {
  const formato = def.formato ?? "json";
  if (!["json", "form"].includes(formato)) throw new Error(`login.formato: "json" o "form" (es «${formato}»)`);
  const modo = def.sesion ?? "auto";
  if (!["auto", "token", "cookie"].includes(modo)) throw new Error(`login.sesion: "auto", "token" o "cookie" (es «${modo}»)`);
  const cuerpo = expandir(def.cuerpo ?? {}, vars);
  const res = await pedirApp(
    cfg,
    url,
    {
      method: def.metodo ?? "POST",
      headers: { "Content-Type": formato === "form" ? "application/x-www-form-urlencoded" : "application/json" },
      body: formato === "form" ? new URLSearchParams(cuerpo).toString() : JSON.stringify(cuerpo),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    },
    vars,
  );
  const texto = await res.text().catch(() => "");
  let j = {};
  try {
    j = JSON.parse(texto);
  } catch {
    /* el login puede no responder JSON (cookie y redirección) */
  }
  const nombreToken = def.token ?? "accessToken";
  const t = campo(j, nombreToken);
  if (modo !== "cookie" && typeof t === "string" && t) return { token: t };
  const cookie = res.status < 400 ? cookiesDe(res) : "";
  if (modo !== "token" && cookie) return { cookie };
  const falta = modo === "token" ? `sin token en «${nombreToken}»` : modo === "cookie" ? "sin cookie de sesión (Set-Cookie)" : `sin token en «${nombreToken}» ni cookie de sesión (Set-Cookie)`;
  throw new Error(`no pude entrar como ${quien}: HTTP ${res.status}, ${falta}. ${texto.slice(0, 160)}`.trim());
}
