# 33. Vigencia: la memoria del agente contra el código de hoy

El agente recibe memoria en cada sesión:
- el `AGENTS.md` o `CLAUDE.md` del proyecto, que Claude Code carga solo;
- las lecciones aprendidas de neurodanza;
- las soluciones anotadas de los errores conocidos.

También revisa `REVIEW.md` (el de la raíz y los de carpetas), las reglas que reciben los revisores (ver [34](34-review-md.md)): una regla que nombra una ruta que ya no existe hace que la revisión exija o ignore lo que no es.

Si esa memoria nombra un archivo, un workflow o una función que ya no existe, el agente sigue una regla vieja a ciegas: busca algo que no está, o lo vuelve a crear.

La vigencia toma cada ruta y cada símbolo que la memoria nombra entre comillas invertidas y comprueba que siga en el repo. Lo que ya no está se avisa al iniciar la sesión, y también junto a la lección o la solución que lo nombra. No bloquea nada: es un aviso para que el agente compruebe antes de seguir esa parte.

## Cómo decide

Funciona en dos pasos.

**1. Reglas, sin modelo, que proponen candidatos.**
- **Qué toma:** rutas (con barra o con una extensión conocida), globs, y símbolos con forma de código (`crearPedido`, `ROLE_ADMIN`, `nombre()`).
- **Qué no toma:**
  - comandos, URLs, rutas HTTP, dominios (`github.com/…`), ramas (`feat/x`), clases de Tailwind (`bg-primary/10`) y extensiones sueltas;
  - nombres sueltos de datos (`report.json`), carpetas de salida (`x-out/`), rutas abreviadas con `...` y archivos de ejemplo (`my_parser.ts`);
  - lo que está en bloques de código.
- **Qué no toma por la frase:**
  - lo negado: «no hay `cmd/`»;
  - lo puesto de ejemplo: «p. ej. `localStorage`»;
  - lo que hay que crear: «crea `x`»;
  - lo que se dice externo, privado o reemplazado;
  - lo que se da por borrado, aunque lo diga después: «`x.ts` is deleted».
- **Qué cuenta como que existe:**
  - el archivo está en git o en el disco, también como final de una ruta;
  - git lo ignora, porque es una salida generada;
  - es un paquete de un `package.json`;
  - `x.js` existe como `x.ts` (en TypeScript con módulos ES).
- **Los símbolos** se buscan con `git grep` como palabra, en el código y no en la documentación ni en los datos.
  - Si la búsqueda falla o se pasa del tiempo, o hay submódulos sin clonar, no se sabe, y entonces no se avisa.

**2. Un juez (Haiku) que lee cada candidato con su frase y con lo que hay en el repo cerca de ese nombre.** Por ejemplo, «`.github/workflows/` existe y tiene: `ci.yml`, `release.yml`…». Decide entre tres veredictos:
- **vieja:** la frase lo presenta como parte de este repo, y no está;
- **fuera:** es de otro repo o paquete, de una API externa, un archivo que crea el usuario, una tarea que genera el build, un secreto…;
- **duda:** no se puede saber.

Solo se avisa lo que el juez marca como «vieja». Si el juez falla, no se avisa nada.

**Cuándo corre:**
- La revisión se guarda con una firma: el texto de las fuentes y el commit de cada repo.
- Al iniciar la sesión, si la firma sigue igual, el aviso sale de lo guardado al instante.
- Si cambió, la revisión corre en segundo plano (una a la vez) y avisa desde la sesión siguiente. El juez nunca demora el inicio.

Lo que recibe el agente al iniciar:

```
neurodanza · vigencia: lo que recibes como memoria nombra cosas que ya no están en el código. No sigas esas partes a ciegas: comprueba antes cómo es hoy.
- AGENTS.md: `src/legacy/money.ts`, `formatMoney`
```

Una lección o una solución con algo que ya no está llega con la nota «(⚠ nombra `x`, que ya no está en el código: compruébalo antes de aplicarla)».

## Medido

Con `AGENTS.md` y `CLAUDE.md` de repos públicos, clonados tal como están. Se usaron tres muestras de 12 a 20 repos cada una. Las dos primeras sirvieron para ajustar las reglas; la tercera se midió sin tocar nada.

**Solo con reglas, sin juez:**
- La primera versión marcaba casi todo como inexistente: ramas, dominios, salidas de compilación, negaciones.
- Con las reglas ajustadas, en la tercera muestra hubo **14 avisos en 5 repos, y solo 1 era real.** Los 13 falsos eran nombres de una API externa, una tarea que genera Gradle, nombres que arma una macro, rutas de la documentación de un paquete en `node_modules` y el archivo de configuración que crea el usuario del plugin.
- **No se separa sin leer la frase.** Por eso está el juez.

**Con el juez (las tres muestras):**

| Muestra | Avisos | Reales | Falsos |
|---|---|---|---|
| 1 | 6 | 6 (4 workflows borrados, un script y un documento) | 0 |
| 2 | 6 | 6 (rutas de un paquete renombrado, un workflow, un símbolo) | 0 |
| 3, sin ajustar | 3 | 1 (`putBooking`, que hoy es `put_booking`) | 2 (nombres que arma una macro) |

- **Muestra 3:** el juez descartó con razón 11 de los 13 candidatos falsos y mantuvo el real.
- **El caso extremo:** un `AGENTS.md` de 1.881 referencias, muchas a archivos del núcleo de WordPress y de otros plugins. Ahí las reglas dieron más de 70 candidatos; el juez revisó los primeros 40 y no avisó ninguno.
- **Qué tan común es:** 7 de los 52 repos válidos tenían alguna memoria realmente vieja. Quedan fuera 2 repos cuyo clon falló en Windows por rutas demasiado largas.

**Eval del juez** (`evals/vigencia.mjs`): son los 30 candidatos reales de las muestras, con veredicto verificado a mano (13 viejas, 17 de fuera), y los nombres de dueños y proyectos neutralizados. Con 3 repeticiones:
- **precisión 89 %:** 32 de 36 avisos son reales;
- **cobertura 82 %:** avisa 32 de las 39 memorias viejas;
- **costo:** 0,014 USD en total.
- **Los falsos que quedan:** un archivo que el programa crea al correr y un archivo de configuración que crea el usuario.
- **Las viejas que no avisa** quedan en «duda»: una tarea de Gradle y una ruta cuyo símbolo tampoco está.
- **Varía entre corridas.** Con el mismo juez, una segunda medición (1.12.0) dio precisión 80 % (32 de 40) y la misma cobertura, 82 %: 8 avisos falsos en vez de 4.

**Tiempo:** sin juez, de 150 ms a 2,6 s en repos de hasta 10.551 archivos. Uno tardó 6,5 s porque la búsqueda de símbolos llegó a su tope (6 s); sus símbolos quedaron en «no se sabe». Corre en segundo plano, así que no demora la sesión. **Costo del juez:** de 0,0003 a 0,0085 USD por revisión, y solo cuando cambian la memoria o el commit.

**Lo que no se midió:** las lecciones y las soluciones de errores en proyectos reales, porque en este repo no hay. Se revisan con la misma lógica.

## Comandos

```
node <plugin>/lib/vigencia.mjs revisar               # cada fuente, lo que ya no está y por qué (con el juez)
node <plugin>/lib/vigencia.mjs revisar --sin-juez    # solo las reglas, sin gastar
node <plugin>/lib/vigencia.mjs revisar --json
node <plugin>/evals/vigencia.mjs --veces 3           # el eval del juez con los casos reales
```

## Configuración

```json
"vigencia": { "activo": true, "juez": true, "modelo": "haiku", "alIniciar": 6 }
```

| Clave | Por defecto | Qué hace |
|---|---|---|
| `activo` | `true` | Revisa la memoria y avisa al iniciar la sesión. |
| `juez` | `true` | Pasa los candidatos por el juez. Con `false`, avisa todo lo que las reglas no encuentran, sin el filtro, lo que en repos nuevos da muchas falsas alarmas. |
| `modelo` | `"haiku"` | Modelo del juez. |
| `alIniciar` | `6` | Fuentes que se nombran como máximo en el aviso del inicio. |
