# 31. Zoom por niveles: el proyecto en cuadrantes, hasta el código real

- **Bajar nivel por nivel no bajó la exploración.** Queda como comando suelto.
- **Una pregunta en una sola llamada (`--que`), leyendo solo los rangos, bajó el costo un 38 % y un 55 %** en archivos de unas 330 líneas, con 12 de 12 arreglos correctos. Ver [Pregunta en una llamada](#pregunta-en-una-llamada-y-lectura-por-rangos).
- **Dentro del plugin**, una línea al iniciar la sesión basta: el agente la usó solo en 6 de 6 tareas, con −41 % de USD. Ver [Dentro del plugin](#dentro-del-plugin).

La idea: el proyecto como una matriz de cuadrantes que se subdividen cuando son grandes. El agente mira primero un mapa chico y baja solo donde le hace falta, en vez de abrir archivos a ciegas.

| Nivel | Comando | Qué muestra |
|---|---|---|
| 0 · Proyecto | `zoom.mjs` | Una línea por repo: archivos, rutas, pantallas, ⚑ y sus cuadrantes |
| 1 · Cuadrante | `zoom.mjs api:src/pedidos` | Si tiene más de `zoom.maxPorCuadrante` (12) archivos, sus subcuadrantes, con lo que exportan, sus rutas, de qué otros dependen y ⚑. Si no, sus archivos. También las reglas de `AGENTS.md` o `CLAUDE.md` que lo nombran. |
| 2 · Archivo | `zoom.mjs api:src/pedidos/repo.mjs` | Cada exportación con su línea y su firma, rutas, quién lo importa, sus pruebas y las líneas ⚑ con su texto |
| 3 · Código | `zoom.mjs api:src/pedidos/repo.mjs#listar` | El código real de esa función, con números de línea |

Con un solo repo, el nombre del repo se puede omitir. Funciona sin modelo: usa expresiones regulares y la lectura de los archivos.

## Los dos riesgos y cómo se cubren

### 1. Un resumen viejo

Si el código cambia y el mapa no, el agente confía en algo falso.

- **Cada llamada mira el disco.** Un archivo nuevo, o con otro tamaño o fecha, se vuelve a analizar. Uno que ya no está sale del mapa.
- **Lo que se muestra se compara por contenido.** En el cuadrante o archivo pedido se calcula el hash de cada archivo, así que también se ve un cambio que deja igual el tamaño y la fecha.
- **Solo se recalcula lo que cambió.** Lo demás sale de `.neurodanza/zoom/<repo>.json`.
- Cada salida termina con «Al día: comprobado contra el disco ahora», con cuántos archivos se reanalizaron y cuántos se compararon. Cada cuadrante trae una huella que cambia si cambia cualquiera de sus archivos.

### 2. Un resumen que pierde lo importante

Un mapa corto puede omitir justo el detalle que importa, como un filtro por empresa.

- **Lo dice en cada salida:** «Esto es un mapa: no muestra cuerpos ni condiciones, así que no alcanza para decidir si algo está bien. Antes de editar o juzgar, lee el código».
- **Lo sensible no se pierde.** Las líneas que tocan permisos o empresa (`ciclo.riesgo.permisosEnCodigo`) se marcan con ⚑ y su número de línea en todos los niveles, y con su texto en el nivel 2. Los comentarios no cuentan. Los archivos de `ciclo.riesgo.altos` se marcan como sensibles.
- **El último nivel es el código real**, no un resumen.
- **Editar exige leer.** Claude Code no deja editar un archivo que no se leyó, y el zoom no cuenta como lectura.
- **Los revisores no usan el zoom.** Juzgan con el diff y leyendo el proyecto (docs/29).

Lo que el ⚑ no puede hacer: marca dónde **aparece** la empresa, no dónde **falta**. Una consulta sin filtro por empresa no tiene ⚑. Por eso el mapa no sirve para juzgar.

## Medido

`node evals/zoom.mjs --veces 2`: un proyecto generado de 155 archivos (24 módulos de backend, utilidades comunes y pantallas) y 3 tareas que describen el síntoma, no el archivo. El error vive en una utilidad común que usa el módulo nombrado:
- IVA calculado antes del descuento;
- un listado que no filtra por empresa;
- un redondeo con 3 decimales.

Una prueba que el agente no ve comprueba cada arreglo. Sonnet, Claude Code 2.1.332, sin plugin. La única diferencia entre los modos es que «con zoom» trae las instrucciones para usarlo.

| 6 corridas por modo | Sin zoom | Con zoom |
|---|---|---|
| Arreglos que pasan la prueba | 6 de 6 | 6 de 6 |
| Herramientas antes de la primera edición | 36 | 38 |
| Lecturas (`Read`) | 9 | 6 |
| Búsquedas (`Grep`, `Glob`) | 11 | 9 |
| Llamadas al zoom | 0 | 17 |
| Otros comandos de terminal | 16 | 6 |
| Tokens de entrada (con caché) | 1.213.408 | 1.412.624 (+16 %) |
| USD en total | 0,809 | 0,713 (−12 %) |
| USD por corrida (mediana) | 0,127 | 0,118 |
| Segundos en total | 130 | 138 |

**Lectura honesta:**
- **No bajó la exploración.** El agente cambió `Read`, `Grep` y comandos de terminal por llamadas al zoom: 36 pasos antes de editar sin zoom y 38 con zoom.
- **El costo bajó un 12 %, pero los tokens subieron un 16 %.** Con 2 corridas por tarea, esa diferencia de costo no se puede distinguir del ruido: en `iva` una corrida con zoom costó menos y la otra más que sin zoom.
- **No empeoró la calidad:** 6 de 6 en los dos modos.
- **En un proyecto de este tamaño, `Grep` ya encuentra rápido.** Buscar «IVA» o «empresaId» lleva directo al archivo. El zoom podría servir en un repo mucho más grande o con nombres que no dicen lo que hacen, pero eso **no está medido**.

Por eso no se conecta al skill ni a los hooks: la regla era agregarlo solo si bajaba la exploración sin bajar la calidad.

## Pregunta en una llamada y lectura por rangos

Bajar por niveles cuesta una vuelta por nivel, y cada vuelta vuelve a enviar todo el contexto: unos 24.000 tokens. Por eso, `zoom.mjs --que "<palabras del pedido>"` responde en una sola llamada con las funciones más probables de todo el proyecto. Cada una trae:
- su archivo y su **rango de líneas**, listo para `Read` con `offset` y `limit`;
- por qué coincide (en el nombre, en la ruta o en el código);
- **a qué funciones de otros archivos llama**, con su rango, porque el error suele estar un paso más abajo;
- quién la llama, qué usa su archivo y sus líneas ⚑.

**Leer solo el rango basta para editar:** comprobado con Claude Code 2.1.332. Después de `Read` con `offset 150, limit 3` en un archivo de 300 líneas, `Edit` sobre esas líneas funciona sin error. Lo que se lee queda en el contexto y se reenvía en cada vuelta, así que leer 5 líneas en vez de 330 ahorra en todas las vueltas que siguen.

**Cómo puntúa:** usa las palabras del pedido, sin tildes, sin palabras vacías y por sus primeras 5 letras. Cada una pesa más cuanto menos archivos la tienen; en el nombre de la función vale 3, en la ruta 2 y en el código 1. Las palabras del lenguaje no cuentan, porque si no, «exportación» coincidiría con cada `export`. Una constante de una línea pesa la mitad, y entran como mucho 2 funciones por archivo. Lee los archivos del disco en cada llamada, así que nunca responde con código viejo.

### Medido

`node evals/zoom.mjs --escala 15 --modos sin,pregunta --veces 2`: el mismo proyecto de 155 archivos, pero con unas 330 líneas por archivo y el código que importa en el medio, como en un proyecto real. Sonnet, Claude Code 2.1.332, sin plugin.

**Tareas con las que se ajustó el ranking** (IVA, empresa y redondeo):

| 6 corridas por modo | Sin zoom | Con pregunta |
|---|---|---|
| Arreglos que pasan la prueba | 6 de 6 | 6 de 6 |
| USD | 1,063 | **0,660 (−38 %)** |
| Vueltas | 70 | 54 (−23 %) |
| Tokens de entrada | 1.610.439 | 1.130.743 (−30 %) |
| Lecturas de archivos enteros | 14 | 2 |
| Segundos | 137 | 119 |

**Tareas nuevas, que no se miraron al ajustar** (días de vencimiento con uno de más, nombre de solo espacios aceptado, límite por página sin tope):

| 6 corridas por modo | Sin zoom | Con pregunta |
|---|---|---|
| Arreglos que pasan la prueba | 6 de 6 | 6 de 6 |
| USD | 1,181 | **0,532 (−55 %)** |
| Vueltas | 72 | 42 (−42 %) |
| Tokens de entrada | 1.564.235 | 822.256 (−47 %) |
| Lecturas de archivos enteros | 26 | 2 |
| Segundos | 119 | 85 |

- En las 12 parejas de corridas, la corrida con pregunta costó menos que la sin zoom.
- **Las tareas nuevas descartan que la mejora venga del ajuste:** ahí fue mayor.
- El agente hizo **una sola** pregunta por tarea y después leyó rangos.

### Dentro del plugin

Desde ahora el plugin lo conecta así:
- **Al iniciar la sesión**, una línea dice cómo preguntar y leer solo rangos, con la ruta real del plugin. Llega también en los cambios chicos que no pasan por el skill. `zoom.pregunta: false` la quita.
- **En `/neurodanza-feature`**, el paso para ubicarse es una sola pregunta. El índice queda de respaldo.
- **Al implementador, solo si se prende** (`zoom.implementador`, apagado). Ver [El implementador](#el-implementador).

`node evals/zoom.mjs --escala 15 --tareas iva,empresa,redondeo,vencimiento,espacios,limite --modos plugin0,plugin`: el plugin instalado (`--plugin-dir`), **sin decirle al agente que use el zoom**. Una vez con la línea apagada y otra con la línea prendida. 1 corrida por tarea.

| 6 tareas | Plugin sin la línea | Plugin con la línea |
|---|---|---|
| Arreglos que pasan la prueba | 6 de 6 | 6 de 6 |
| Tareas en que el agente usó el zoom | 0 | **6 de 6**, una pregunta cada vez |
| USD | 1,086 | **0,640 (−41 %)** |
| Vueltas | 74 | 51 (−31 %) |
| Tokens de entrada | 1.484.461 | 1.091.878 (−26 %) |
| Lecturas de archivos enteros | 25 | 2 |
| Segundos | 150 | 118 |

La línea agrega unos 100 tokens a cada vuelta, y aun así el total baja. En `empresa` casi no hubo diferencia (0,179 y 0,171 USD); en las otras 5, el costo bajó entre un 40 y un 60 %.

### El implementador

El implementador trabaja en su worktree, fuera del proyecto. Para él:
- **`zoom.mjs --que "…" --tarea <id> --proyecto <raíz>`** responde solo con los repos de esa tarea y con las rutas y el contenido de **su worktree**, nunca del repo real.
- **La caché es por carpeta,** así el repo real y el worktree no se mezclan.
- **Con `zoom.implementador: true`,** el contrato de `director.mjs preparar` trae la sección «Para ubicarte» con la pregunta armada para esa tarea.

Lo comprueba una prueba con un worktree de verdad, en el que la función se movió de línea: el rango que da el zoom es el del worktree y no aparece ninguna ruta del repo real.

**Por qué viene apagado:** `node evals/zoom.mjs --escala 15 --tareas iva,empresa,vencimiento,espacios,limite --modos impl0,impl`. El implementador corre como lo lanza el director: con el contrato, que ya trae el índice enfocado en sus archivos, las instrucciones de `agents/implementador.md` y su worktree. 1 corrida por tarea.

| 5 tareas | Contrato sin zoom | Contrato con zoom |
|---|---|---|
| Arreglos que pasan la prueba | 5 de 5 | 5 de 5 |
| Usó el zoom | — | 5 de 5 |
| USD | 0,962 | 0,868 (−10 %) |
| Vueltas | 59 | 67 |
| Tokens de entrada | 1.693.386 | 1.697.398 |
| Lecturas de archivos enteros | 9 | 8 |

Bajó el costo en 3 tareas y lo subió en 2 (`vencimiento` y `limite`). Con 1 corrida, esa diferencia no se distingue del ruido. El implementador siguió leyendo archivos enteros: el contrato ya le dice qué archivos son, y sus instrucciones le piden escribir y correr pruebas, que es donde se le van las vueltas. Queda disponible para medirlo con más corridas o en un proyecto real.

**Límites:**
- Es un proyecto generado, con nombres claros. En un proyecto con nombres que no dicen lo que hacen, la pregunta puede no encontrar la función, y entonces el agente vuelve a `Grep`.
- Falta medirlo dentro del ciclo completo (`/neurodanza-feature` con revisores) y en un proyecto real.
- En el banco chico (archivos de 30 a 45 líneas) no se midió la pregunta; ahí leer entero cuesta poco.
- 2 corridas por tarea.

## Velocidad

En el proyecto de la medición, 155 archivos:
- primera llamada (analiza todo): 0,12 s;
- un archivo con la caché ya hecha: 0,08 s.

En el banco de archivos grandes, una pregunta tarda de 0,2 a 0,3 s.

## Lo que falta para decidir

- El implementador: medirlo con más corridas antes de prenderlo por defecto.
- Medirlo dentro del ciclo completo.
- Medirlo en un repo grande (miles de archivos) y en uno real tuyo, con más repeticiones.
