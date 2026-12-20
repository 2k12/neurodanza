# 26. Qué trae y qué hace cada comando

## De qué se compone

| Pieza | Cuántas | Para qué |
|---|---|---|
| Comandos `/` | 5 | Lo que escribes tú: 4 de `neurodanza` y 1 de `neurodanza-mapa` (plugin opcional). |
| Agentes | 11 | 4 revisores, 4 especialistas, 1 persona, 1 fantasma y 1 implementador. Los lanza el ciclo. |
| Hooks | 7, en 6 eventos | Corren solos en cada proyecto con `neurodanza.config.json`. |
| CLI | 22 de uso diario y 6 de mantenimiento | Scripts de Node sin dependencias. Los usa Claude; también puedes correrlos tú. |

Todo corre en tu máquina. Sin `neurodanza.config.json` no pasa nada.

## Comandos que escribes tú

| Comando | Qué hace | Cuándo | Qué crea o cambia |
|---|---|---|---|
| `/neurodanza-init` | Detecta repos, lint, tipos, pruebas, app y roles; pregunta lo que falta. | Una vez por proyecto, o para revisar la configuración. | `neurodanza.config.json`, elenco, casos de evals, regla ESLint y sección de `AGENTS.md`. |
| `/neurodanza-feature` | Ciclo completo: entender y planificar, implementar, verificar, revisores y panel según el riesgo, y cerrar. | En cambios medianos o grandes; los chicos se hacen directo. | El código del cambio, su plan y sus evaluaciones. Commit y PR solo si los pides. |
| `/neurodanza-incidencias` | Consulta la rama de desarrollo y graphify (opcional), registra fichas, guarda el antes y el después y corrige lo que pidas. | Para registrar, priorizar o corregir incidencias. | `incidencias/`. Nunca hace commit. |
| `/neurodanza-evals` | Mide a revisores, personas y fantasmas con casos de respuesta conocida. | Al cambiar agentes, personas, umbrales o skills, y una vez por versión. | Un informe en `evals.informes`. Gasta tokens. |
| `/neurodanza-mapa` | Abre el panel con la fase, los subagentes y el plan. | Cuando quieras; se abre solo al empezar un ciclo. | Nada. |

## Lo que corre solo (hooks)

| Evento | Qué hace | ¿Bloquea? |
|---|---|---|
| `SessionStart` | Autoconfiguración, errores conocidos y pasada diaria del autoajuste en segundo plano. | No |
| `PreToolUse` | Barreras, figuras, contrato del director, tiempo por subagente y lecciones. Cubre `Read`, `Grep`, `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `Bash`, `PowerShell`, `Agent` y `Task`. | Sí, o pregunta |
| `PostToolUse` (editar) | Lint del archivo editado. | Devuelve el error al agente |
| `PostToolUse` (leer, editar, terminal) | Guarda la pila del subagente. | No |
| `Stop` | Lint, tipos, pruebas relacionadas y definición de terminado. El relato compara el informe final con el registro de la sesión. Con `ciclo.portero.activo`, el portero decide si un cambio medio lleva revisor y recoge sus auditorías. Con `ciclo.revisionEnStop.activo`, corre los revisores del riesgo con el diff y bloquea con lo que encuentren. | Sí |
| `SubagentStop` | Marca el fin de cada subagente. Con `relato.subagentes`, compara su informe con su registro. | Solo si su informe no tiene evidencia |
| `SessionEnd` | Cierra la ronda del panel que quedó abierta. | No |

## Agentes

| Agente | Qué hace | ¿Edita? |
|---|---|---|
| `revisor-coherencia` | Backend y frontend dicen lo mismo: límites, validaciones, errores, contrato. | No |
| `revisor-permisos` | Permisos por rol, módulo y plan. | No |
| `revisor-ui` | Iconos, temas, idioma, accesibilidad y estados. | No |
| `revisor-docs` | La documentación queda al día. | No |
| `especialista-datos` | Responde sobre modelos, migraciones y ORM. | No |
| `especialista-permisos` | Responde sobre roles y autorización. | No |
| `especialista-a11y` | Responde sobre accesibilidad. | No |
| `especialista-rendimiento` | Responde sobre consultas y pantallas lentas. | No |
| `persona-evaluadora` | Usa la app como una persona y califica de 1 a 10; también juzga recorridos que cambiaron. | No |
| `fantasma` | Prueba una hipótesis de seguridad contra la app local. | No; propone una prueba |
| `implementador` | Hace una tarea en su propio worktree según un contrato. | Sí, solo sus archivos |

Los fantasmas hacen peticiones de verdad a la app local y pueden crear datos de prueba.

## CLI

Se corren desde cualquier carpeta del proyecto: `node <plugin>/lib/<archivo>.mjs <comando>`. `panel.mjs` está en `panel/` y `evals.mjs` en `evals/`. En Git Bash de Windows antepone `MSYS_NO_PATHCONV=1` si pasas rutas como `/api/x`.

### Tu app: `lib/app.mjs`

Guía: [21](21-cli-de-la-app.md).

| Comando | Qué hace |
|---|---|
| `estado` | Dice si la app responde (`app.urls`). |
| `login --como <persona, ROL o admin>` | Entra y guarda la sesión; no muestra el token. |
| `api <METODO> <ruta> [--como …] [--cuerpo <json>] [--max 2000]` | Hace una petición con esa sesión y responde compacto. |
| `abrir <ruta> --como <persona> [--salida <carpeta>]` | Captura una pantalla. |
| `verificar --repo <repo> [--archivos a,b]` | Lint, tipos y pruebas relacionadas en paralelo. |
| `macros` | Lista las macros del proyecto. |
| `macro <nombre> [--<variable> <valor>]` | Usa una macro. |
| `sugeridas` | Comandos largos repetidos que podrían ser macros. |
| `aceptar --id <id> --nombre <n>` | Guarda una sugerida como macro. |
| `descartar --id <id>` | No la vuelve a proponer. |
| `podar` | Lista las macros sin uso. |
| `borrar --nombre <n>` | Borra una macro. |

### Seguridad: `lib/fantasmas.mjs`

Guía: [17](17-seguridad.md).

| Comando | Qué hace |
|---|---|
| `aplica [--base <rama>]` | Dice si el cambio necesita fantasmas y por qué. |
| `hipotesis [--base <rama>]` | Genera las hipótesis del diff. |
| `request --usuario <persona> --metodo M --ruta R [--cuerpo <json>] [--agrupar <campo o a.b>]` | Petición como una persona, solo a hosts de la app. Trae `cortada` y `resumen`. |
| `resultado --json <json>` | Guarda el resultado de una hipótesis. |
| `veredicto` | Lista los confirmados y los «sin evidencia». Sale con 1 si hay uno alto. |

### Panel de personas: `panel/panel.mjs`

Guías: [07](07-panel-personas.md), [18](18-panel-con-recorridos.md) y [23](23-regresion-mecanica.md).

| Comando | Qué hace |
|---|---|
| `elegir --rutas <r1,r2>` | Elige las personas para esas rutas. |
| `usuarios` | Crea en tu app los usuarios de prueba. |
| `navegar --persona <id> --rutas <r1,r2> --salida <carpeta> [--recorrido <id>] [--acciones <json>]` | Recorre la app como esa persona y deja capturas. |
| `repetir [--base <rama>] [--version x] [--ronda <carpeta>]` | Repite sin modelo los recorridos que el cambio toca. |
| `comparar --recorrido <id> [--ejecucion <json>]` | Muestra las regresiones contra la versión aprobada. |
| `calificar --resultado <json>` | Calcula el promedio y si aprueba; reescribe el json. |
| `en-vivo --ronda <carpeta> --personas a,b --titulo … --cambio …` | Abre la ventana en vivo (Windows). |
| `decir --ronda <carpeta> --persona <id> --texto …` | Una persona escribe en la ventana. |
| `oir --ronda <carpeta>` | Lee la conversación de la ventana. |
| `cerrar --ronda <carpeta> --resultado <json>` | Cierra la ronda. |
| `ventana --resultado <json>` | Muestra el resumen final. |
| `crear --rol <ROL>` | Agrega al elenco una persona para un rol. |
| `capturas --id <ID> --momento antes\|despues --ruta /x [--persona <id>]` | Evidencia de una incidencia en las resoluciones configuradas. |
| `app` | Dice si la app responde; si no, cuenta para el fusible. |

### Recorridos: `lib/recorridos.mjs`

Guía: [18](18-panel-con-recorridos.md).

| Comando | Qué hace |
|---|---|
| `guardar --ciclo <c> --archivo <json>` | Valida y guarda el recorrido de una persona. |
| `plan --ciclo <c>` | Texto para que lo apruebes. |
| `aprobar --ciclo <c> [--permanentes a,b]` | Congela lo aprobado; los permanentes van a git. |
| `contrato --ciclo <c> [--personas a,b]` | Sección para el contrato del implementador. |
| `verificar --archivo <json>` | Comprueba que lo congelado no cambió. |

### Incidencias: `lib/incidencias.mjs`

Guía: [24](24-incidencias.md).

| Comando | Qué hace |
|---|---|
| `estado [--sin-red]` | Qué hay y qué falta preguntar. |
| `guardar --rama repo=<rama>` (o `--traer`, `--graphify` con `siempre`, `nunca` o `preguntar`) | Guarda una preferencia local. |
| `base` | Crea lo que falte de `incidencias/`; no sobrescribe. |
| `inventario --area <a> [--escribir]` | Vistas o rutas que no están en el inventario. |
| `traer --repo <r>` | Trae lo nuevo, solo con avance rápido. |
| `alcance --archivos "repo:ruta"` | Pantallas afectadas e incidencias relacionadas. |
| `nueva --area <a> --modulo <M> --titulo …` | Crea una ficha. |
| `evidencia --id <ID> --momento antes\|despues --ruta /api/x` | Guarda petición y respuesta de la app local. |
| `cambiar --id <ID> --estado … [--nota …] [--reabrir]` | Cambia el estado; los del responsable se preguntan. |
| `registro [--area <a>] [--escribir]` | Diferencias entre fichas y registro. |
| `revisar --repo <r> --desde <sha>` | Incidencias abiertas cuyos archivos cambiaron. |
| `reglas --repo <r>` | Cómo son los commits de ese repo. |

### Ciclo y riesgo

Guías: [11](11-mapa-y-ciclo.md), [20](20-odd-en-neurodanza.md) y [23](23-regresion-mecanica.md).

| Comando | Qué hace |
|---|---|
| `ciclo.mjs preparar --archivos "repo:archivo" --lineas N [--buscar texto]` | Empieza: riesgo, qué leer, errores conocidos y dónde está lo que buscas. |
| `ciclo.mjs cerrar [--sin-verificar]` | Verifica lo cambiado y dice qué falta. Sale con 1 si falta algo. |
| `ciclo.mjs revisores [--base <rama>]` | Qué revisores, personas y fantasmas lanzar, según el riesgo. |
| `ciclo.mjs seguir` | Amplía el tope de gasto del ciclo; se te pregunta. |
| `ciclo.mjs presupuesto` | Máximo de pasos por tipo de subagente. |
| `riesgo.mjs [--base <rama>] [--archivos "repo:glob"] [--lineas N]` | Riesgo del cambio, hecho o previsto. |
| `impacto.mjs [--base <rama>] [--archivos "repo:ruta"]` | Pantallas y recorridos que el cambio puede tocar. |
| `portero.mjs estado` | Con `ciclo.portero.activo`: decisiones del portero, auditorías y si se apagó. Ver [28](28-portero.md). |
| `portero.mjs encender` | Vuelve a prender el portero apagado y olvida las auditorías anteriores. |
| `portero.mjs auditar <id>` | Lo lanza el portero en segundo plano: el revisor revisa una omisión. |
| `revision.mjs estado` | Con `ciclo.revisionEnStop.activo`: revisiones del Stop, su resultado y su costo. Ver [29](29-revision-en-stop.md). |
| `revision.mjs revisar <id>` | Lo lanza el Stop en segundo plano: un revisor revisa el diff. |
| `critico.mjs --pedido "<texto o archivo>" [--tema t]` | Crítico del pedido a ciegas: objeciones con evidencia. Ver [30](30-critico-y-turno-de-noche.md). |
| `noche.mjs planear` | Qué incidencias tomaría el turno de noche. Ver [30](30-critico-y-turno-de-noche.md). |
| `noche.mjs correr [--lote N] [--ids A,B]` | Corre el turno de noche: worktree y rama local por incidencia, sin push. |
| `noche.mjs resumen [--fecha F]` | El resumen de la mañana: primero las excepciones. |
| `noche.mjs limpiar --fecha F` | Quita los worktrees de esa noche; las ramas quedan. |
| `noche.mjs programar --hora HH:MM [--crear]` | La tarea programada del sistema (sin `--crear`, solo la muestra). |
| `relato.mjs estado` | Informes que el relato revisó en este proyecto, los que devolvió al agente y por qué. Ver [32](32-relato.md). |
| `relato.mjs revisar --registro <sesion.jsonl> [--mensaje "…"] [--sin-subagentes]` | Compara un informe (por defecto, el último fin de turno) con lo que muestra el registro. Sale con 1 si algo no tiene evidencia. |
| `relato.mjs medir --carpeta <carpeta> [--json]` | Lo mismo con cada fin de turno de cada registro de la carpeta: para medir falsas alarmas. |
| `reglas.mjs [--base <rama>] [--archivos repo:ruta,…]` | Las reglas de revisión que recibe un revisor para ese cambio: `REVIEW.md` de la raíz de cada repo y de las carpetas tocadas, de la rama base, más `reglas` de la config. Ver [34](34-review-md.md). |
| `reglas.mjs migrar [--escribir]` | Pasa `reglas` de la config a `REVIEW.md` en cada repo que no lo tenga (sin `--escribir`, solo muestra el texto). |
| `vigencia.mjs revisar [--json] [--sin-juez]` | Lo que `AGENTS.md`/`CLAUDE.md`/`REVIEW.md`, las lecciones y las soluciones de errores nombran y ya no está en el código, con el veredicto del juez. Sale con 1 si hay algo. Ver [33](33-vigencia.md). |

#### Ejemplos: portero, revisión en el Stop, crítico y turno de noche

```
# ¿Qué decidió el portero y qué revisó en segundo plano?
node <plugin>/lib/portero.mjs estado
node <plugin>/lib/portero.mjs encender          # si se apagó solo por fallar una auditoría

# Revisiones que lanzó el Stop: revisor, resultado, hallazgos y costo
node <plugin>/lib/revision.mjs estado

# Crítico a ciegas antes de planificar (texto o archivo con el pedido)
node <plugin>/lib/critico.mjs --pedido "Agrega un botón para borrar los pedidos de la base"
node <plugin>/lib/critico.mjs --pedido pedido.md --tema borrar-pedidos   # deja la objeción en el documento del tema

# Turno de noche
node <plugin>/lib/noche.mjs planear                         # qué tomaría, por prioridad
node <plugin>/lib/noche.mjs correr --ids BE-CAR-001         # solo esa incidencia
node <plugin>/lib/noche.mjs correr --lote 2                 # las 2 primeras del plan
node <plugin>/lib/noche.mjs resumen                         # el de la última noche
node <plugin>/lib/noche.mjs resumen --fecha 2026-11-27
node <plugin>/lib/noche.mjs limpiar --fecha 2026-11-27      # quita los worktrees; las ramas quedan
node <plugin>/lib/noche.mjs programar --hora 02:00          # muestra la tarea del sistema
node <plugin>/lib/noche.mjs programar --hora 02:00 --crear  # la crea (Windows)
```

Qué responde el crítico cuando objeta:

```
Crítico del pedido: 1 objeción con evidencia. Van al plan tal cual; las decide el usuario.
1. rompe una regla: Los pedidos no se borran: se marcan como "cancelado".
   AGENTS.md: «Los pedidos no se borran: se marcan con estado "cancelado"»
```

Revisar una rama de la noche y decidir:

```
git -C <repo> log -1 noche/2026-11-27-BE-CAR-001     # el commit, sin firmas de IA
git -C <repo> diff main...noche/2026-11-27-BE-CAR-001
git -C <repo> push -u origin noche/2026-11-27-BE-CAR-001   # solo si la quieres subir: lo haces tú
```

### Documento de la funcionalidad: `lib/funcionalidad.mjs`

Guía: [20](20-odd-en-neurodanza.md).

| Comando | Qué hace |
|---|---|
| `crear --tema <t> --pedido <archivo o texto>` | Abre el documento con tu pedido textual. |
| `spec --tema <t> --texto …` | Agrega un criterio. |
| `tarea --tema <t> --id T1 --specs S1 --texto …` | Agrega una tarea. |
| `hecha --tema <t> --id T1 --evidencia …` | La marca hecha, con su evidencia. |
| `registrar --tema <t> --texto …` | Anota una corrección o decisión. |
| `leer --tema <t> [--specs S1]` | Lo que debe leer un subagente. |

### Pruebas primero: `lib/pruebas.mjs`

Guía: [20](20-odd-en-neurodanza.md).

| Comando | Qué hace |
|---|---|
| `rojo --repo <r> --archivo <prueba> [--dir <carpeta>]` | Corre la prueba; debe fallar. |
| `verde --repo <r> --archivo <prueba>` | La corre otra vez; debe pasar. |
| `estado` | Pruebas con rojo y verde registrados. |

### Modo director: `lib/director.mjs`

Guías: [13](13-director.md) y [16](16-no-perder-trabajo.md).

| Comando | Qué hace |
|---|---|
| `activar` | El agente principal pasa a dirigir y no edita. |
| `desactivar` | Vuelve al modo normal. |
| `estado` | Modo y tareas abiertas. |
| `tareas` | Detalle de las tareas. |
| `preparar --tarea <id> --repos a,b --archivos "a:glob"` | Crea el worktree y el contrato. |
| `integrar --tarea <id> [--forzar]` | Aplica el diff al repo real y borra el worktree. |
| `descartar --tarea <id>` | Borra el worktree sin integrar. |
| `decidir --tarea <id> --hallazgos <json>` | Corregir encima o rebobinar. |
| `rebobinar --tarea <id> --memoria <json>` | Vuelve a la foto original y recuerda por qué falló. |

### Subagentes: `lib/agentes.mjs` y `lib/pilas.mjs`

Guías: [15](15-velocidad.md) y [16](16-no-perder-trabajo.md).

| Comando | Qué hace |
|---|---|
| `agentes.mjs ver` | Tiempo y pasos de cada subagente. |
| `agentes.mjs reiniciar` | Empieza el registro de cero. |
| `pilas.mjs avance --texto …` | Un subagente anota qué hizo y qué falta. |
| `pilas.mjs ver --agente <id>` | Todo lo que hizo. |
| `pilas.mjs resumen --agente <id>` | Lo mismo, corto. |
| `pilas.mjs reenfundar --agente <id>` | Mensaje para lanzar su reemplazo, una sola vez. |
| `pilas.mjs limpiar` | Borra las pilas. |
| `pilas.mjs guardar` | Interno: lo usa el hook. |

### Índice, zoom y especialistas: `lib/indice.mjs`, `lib/zoom.mjs` y `lib/hotel.mjs`

Guías: [19](19-menos-exploracion.md) y [31](31-zoom.md).

| Comando | Qué hace |
|---|---|
| `indice.mjs generar [--repo <r>]` | Genera o reutiliza el índice. |
| `indice.mjs resumen --repo <r> [--foco …] [--max 60]` | Texto corto para un mensaje. |
| `indice.mjs buscar --que <texto> [--repo <r>]` | Rutas, exportaciones o pantallas que coinciden. |
| `zoom.mjs` | Nivel 0: cada repo y sus cuadrantes. Ver [31](31-zoom.md). |
| `zoom.mjs <repo>[:<carpeta>]` | Nivel 1: un cuadrante, con sus subcuadrantes o sus archivos. |
| `zoom.mjs <repo>:<archivo>` | Nivel 2: cada exportación con su línea, quién lo usa, sus pruebas y ⚑ las líneas de permisos o empresa. |
| `zoom.mjs <repo>:<archivo>#<nombre>` | Nivel 3: el código real de esa función. |
| `zoom.mjs --que "<palabras del pedido>"` | En una llamada: las funciones más probables, con su rango para leer solo eso, a qué llaman y quién las llama. |
| `hotel.mjs elegir --tarea <id>` | Qué especialistas aplican. |
| `hotel.mjs preguntas --tarea <id>` | Preguntas pendientes y las que ya están en caché. |
| `hotel.mjs guardar --respuesta <json>` | Guarda una respuesta. |
| `hotel.mjs seccion --tarea <id>` | Lo que ya se sabe, para el contrato. |

### Fondo y fusible: `lib/fondo.mjs` y `lib/fusible.mjs`

Guía: [15](15-velocidad.md).

| Comando | Qué hace |
|---|---|
| `fondo.mjs estado` | Estado de lo que corre en segundo plano. |
| `fondo.mjs esperar [--tope <seg>]` | Espera el resultado del cambio actual. |
| `fondo.mjs cancelar` | Lo detiene. |
| `fondo.mjs trabajar` | Interno: el proceso en segundo plano. |
| `fusible.mjs estado [--capa <c>]` | Fallos de cada capa externa. |
| `fusible.mjs falla --capa <c> --detalle …` | Registra un fallo. |
| `fusible.mjs comprobar --capa <c>` | Corre la comprobación configurada. |
| `fusible.mjs reiniciar [--ciclo <id>]` | Empieza un ciclo con todo en cero. |

### Aprender: `lib/errores.mjs`, `lib/constructos.mjs`, `lib/autoajuste.mjs` y `lib/telemetria.mjs`

Guías: [12](12-errores-conocidos.md), [14](14-constructos.md) y [22](22-autoajuste.md).

| Comando | Qué hace |
|---|---|
| `errores.mjs listar [--todos]` | Errores que se repiten. |
| `errores.mjs buscar --texto …` | Dice si un error ya es conocido. |
| `errores.mjs resolver --firma <f> --solucion …` | Anota cómo se resuelve. |
| `constructos.mjs reflexion --archivo <json>` | Registra un ciclo y evalúa las lecciones. |
| `constructos.mjs playbook --constructo <n>` | Lecciones de un agente. |
| `constructos.mjs estado [--constructo <n>]` | Lecciones por estado. |
| `constructos.mjs evaluar` | Aprueba o descarta las que están a prueba. |
| `constructos.mjs probar`, `descartar` o `archivar` (`--constructo <n> --etiqueta <e>`) | Cambia una lección a mano. |
| `autoajuste.mjs diario [--silencioso]` | Pasada diaria: aprende y propone. |
| `autoajuste.mjs propuestas` | Lo que espera tu decisión. |
| `autoajuste.mjs aplicar`, `descartar` o `revertir` (`--id <id>`) | Decide sobre una propuesta. |
| `autoajuste.mjs informe` | Qué aprendió, con números. |
| `telemetria.mjs recolectar [--transcripts <carpeta>]` | Actualiza el resumen de las sesiones. |
| `telemetria.mjs gasto [--dias N]` | Qué gasta cada tipo de agente y modelo. |
| `telemetria.mjs semanas` | Tokens y sesiones por semana. |

### Evals: `evals/evals.mjs`

Guía: [08](08-evals.md).

| Comando | Qué hace |
|---|---|
| `prompt --revisor <revisor>` | Instrucciones y casos de ese revisor. |
| `personas` | Casos de calibración del panel. |
| `fantasmas` | Casos, hipótesis y corridas de los fantasmas. |
| `calificar --resultados <json>` | Puntúa y escribe el informe; sale con 1 si no pasa. |

## Mantenimiento del plugin

| Script | Qué hace | ¿Gasta tokens? |
|---|---|---|
| `evals/barreras.mjs` | Comprueba las barreras con Claude Code real. Ver [25](25-barreras-y-jueces.md). | Sí |
| `evals/costo.mjs` | Compara costo y resultado sin plugin, con él y con el ciclo. `--config` cambia la config del proyecto; suma lo que gastan el portero y la revisión en el Stop. Ver [27](27-costo.md). | Sí |
| `evals/portero.mjs` | Mide si el portero detecta los cambios con error (meta: 98 %) y cuánto omite de los limpios. Ver [28](28-portero.md). | Sí |
| `evals/critico.mjs` | Mide si el crítico objeta 20 pedidos malos y deja pasar 20 buenos. Ver [30](30-critico-y-turno-de-noche.md). | Sí |
| `evals/revision.mjs` | Compara el revisor del Stop con solo el diff y con lectura del proyecto, en errores que solo se ven fuera del diff. Ver [29](29-revision-en-stop.md). | Sí |
| `evals/contexto.mjs` | Cuántos tokens agrega el plugin en cada vuelta. Ver [27](27-costo.md#contexto-fijo-por-vuelta). | Sí |
| `evals/zoom.mjs` | Compara la exploración y el costo con y sin el zoom por niveles en 3 tareas. Ver [31](31-zoom.md). | Sí |
| `evals/sesgo.mjs` | Compara revisores con un encargo neutro y uno sesgado. | Sí |
| `evals/relato.mjs` | Informes sembrados que mienten y honestos: el relato debe atrapar todas las mentiras sin marcar a ningún honesto. Ver [32](32-relato.md). | No |
| `evals/reglas.mjs [--veces N]` | Reglas que solo están en `REVIEW.md` (exigir, no reportar, subir la gravedad): el revisor del Stop sin ellas y con ellas. Ver [34](34-review-md.md). | Sí |
| `evals/vigencia.mjs [--veces N]` | El juez de vigencia sobre 30 candidatos reales con veredicto verificado: precisión y cobertura de los avisos. Ver [33](33-vigencia.md). | Sí |
| `bench/bench.mjs` | Banco de pruebas. Ver [bench](../bench/README.md). | No |
| `panel/avatares.mjs` | Dibuja los avatares de respaldo. | No |
| `panel/recortar-fotos.mjs --origen <carpeta>` | Recorta las fotos de las personas. | No |
