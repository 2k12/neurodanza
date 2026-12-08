---
name: neurodanza-init
description: Prepara un proyecto JS/TS para neurodanza - detecta repos, comandos de lint/tipos/pruebas, cómo se levanta la app y los roles; pregunta lo mínimo y genera neurodanza.config.json, el elenco de personas, los casos base de evals, la regla ESLint, las secciones de AGENTS.md y el REVIEW.md con las reglas de revisión. Úsalo una vez por proyecto, o para revisar la configuración.
---

# /neurodanza-init: preparar un proyecto

Plantillas: `<carpeta de este skill>/../../plantillas/`. Ejemplo real y completo: `<carpeta de este skill>/../../ejemplos/nest-next/`.

## 1. Detectar (sin preguntar)
- **Repos:** la carpeta actual si es un repo git, o sus subcarpetas con `.git` (monorepo de varios repos).
- **Por repo** (`package.json`): gestor (pnpm/yarn/npm por el lockfile), `scripts.lint`, `scripts.typecheck` (o `tsc --noEmit`), runner de pruebas (vitest → `npx vitest related --run {archivos}`; jest → `npx jest --bail --findRelatedTests {archivos}`), ESLint presente, `@playwright/test` presente.
- **App:** `docker-compose.yml` / `compose.yaml` o `scripts.dev`; puertos expuestos → `app.urls`.
- **Roles:** busca una matriz de permisos (`permissions.ts`, `roles.ts`, `ROLE_*`, enums `Role`/`UserRole` en Prisma) y mapas de pantallas por rol en docs (`docs/roles/*.md` con tabla ruta/✅).
- **Docs:** carpeta `docs/`, bitácora/changelog, guías de usuario.

## 2. Preguntar solo lo que falte (una pregunta por tema, con opción recomendada)
- Login de la app de prueba: ruta, etiquetas de los campos usuario/clave, texto del botón, a dónde redirige.
- Cómo crear usuarios de prueba por rol (endpoint de API) o si se crean a mano.
- Reglas propias del proyecto (librería de iconos, idioma, rutas que no se tocan, comandos prohibidos).
- Umbral del panel (por defecto 8.99), cantidad de personas (3 a 5) y ventana (`"windows"` o `"ninguna"`).

## 3. Generar
1. `neurodanza.config.json` en la raíz del proyecto, desde `plantillas/neurodanza.config.json`, con todo lo detectado y respondido. La plantilla trae `"figuras": { "activo": true }` (seguridad por figuras; ver docs/17-seguridad.md): déjalo así en proyectos nuevos. Las pilas, muertes y resultados de fantasmas viven en `.neurodanza/` y no van a git (el bloque del `.gitignore` lo cubre). Valida cargándolo: `node -e "import('<plugin>/lib/config.mjs').then(m=>m.loadConfig())"`.
2. Roles: si hay `docs/roles/*.md` con tabla, `roles.adaptador: "markdown"`; si no, genera `.claude/personas/roles.json` (`{ "ROL": { "/ruta": true } }`, `true` = puede modificar) y usa `"json"`.
3. Elenco `.claude/personas/personas.json` desde `plantillas/personas.json`: **una persona por rol**, con nombre, cargo, perfil y lo que valora según el dominio del proyecto. Si el usuario da una carpeta de fotos, cada persona se llama como su foto; las extra llevan número (Ana2). Cajas de recorte en `.claude/personas/fotos.json`; agrega `.claude/personas/fotos/` a `.gitignore`; corre `panel/recortar-fotos.mjs --origen <carpeta>` y `panel/avatares.mjs`.
4. Evals: copia `plantillas/casos-base.json` a `.claude/evals/casos.json`, adapta las rutas de los diffs al proyecto y elige las personas de calibración (`persona-buena` con un rol que modifica una pantalla común; `persona-rota` con una tarea que su rol no puede hacer; `persona-recorrido-falla` con una ruta real y un botón que **no existe**, para que la persona marque ese paso «no cumple»).
5. **Recorridos y memoria** (ver docs/18-panel-con-recorridos.md): crea `.claude/personas/recorridos/` y `.claude/personas/memoria/` (con un `.gitkeep` cada una; **sí van a git**: la comparación entre versiones es compartida). Explícale al usuario que cada ciclo con pantallas empieza con los recorridos que escriben las personas y que, al aprobarlos, puede marcar como **permanentes** los que se repiten entre versiones (`recorridos.mjs aprobar --permanentes <id>`): esos guardan su historial por versión y marcan regresiones de experiencia (más clics, más tiempo, pasos que dejan de cumplir).
6. ESLint: copia `eslint/no-junk-comments.mjs` a `eslint-rules/` de cada repo con ESLint y regístrala (`plugins: { neurodanza }`). Con `barreras.comentarios: "estricto"` (lo que propone la plantilla), regístrala `"neurodanza/no-junk-comments": ["error", { "modo": "estricto" }]` solo si el usuario quiere limpiar también los comentarios que ya existen; si no, `"error"` (la barrera ya rechaza los nuevos). Pregúntale.
7. AGENTS.md (o CLAUDE.md) de cada repo: agrega `plantillas/AGENTS-neurodanza.md`.
8. **Reglas de revisión: `REVIEW.md` en la raíz de cada repo**, desde `plantillas/REVIEW.md`, con las reglas propias que detectaste o te dio el usuario (permisos, coherencia, interfaz, documentación y qué no reportar). Es la fuente única: la leen `/code-review`, el Code Review de GitHub y los revisores de neurodanza. No las pongas en `reglas` de la config. Si el repo ya tiene `REVIEW.md`, agrega solo lo que falte. Si la config ya tiene `reglas` (un proyecto anterior), `node <plugin>/lib/reglas.mjs migrar --escribir` las pasa a `REVIEW.md`; después quita `reglas` de la config. Dile al usuario que haga commit de `REVIEW.md` en la rama base: los revisores leen el de la base.
9. `.gitignore` y modo director: **no hace falta tocarlos**. Al iniciar cada sesión el plugin agrega el bloque de `.neurodanza/` al `.gitignore` de la raíz (si es un repo) y ubica los worktrees solo (`director.worktrees: "auto"`). Si la raíz es un repo, los worktrees quedan al lado del proyecto y el plugin avisa cómo permitir esa carpeta una vez; díselo al usuario (no lo agregues tú).
10. Comprueba: los hooks del plugin ya están activos (vienen con el plugin); corre `<panel> elegir --rutas <una ruta>` y `<panel> usuarios`.

## 4. Informar
Resumen corto: qué detectó, qué preguntó, archivos creados y el siguiente paso (`/neurodanza-feature` en el próximo cambio; `/neurodanza-evals` para medir a los evaluadores). Si no está instalado, sugiere el mapa en vivo: `/plugin install neurodanza-mapa@neurodanza`.
