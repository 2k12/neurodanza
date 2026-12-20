# 34. REVIEW.md: una sola fuente para las reglas de revisión

Un proyecto puede tener tres revisiones automáticas del mismo código:
- `/code-review` de Claude Code, en la terminal;
- el Code Review de GitHub, en cada PR;
- los revisores de neurodanza (permisos, coherencia, interfaz y documentación), en el ciclo y en el `Stop`.

Las dos primeras leen `REVIEW.md`, un archivo Markdown libre en la raíz del repo con instrucciones solo para revisiones. Los revisores de neurodanza son subagentes, y Claude Code no les pasa ese archivo: leían solo `reglas` de `neurodanza.config.json`. Con dos fuentes, una regla escrita en un lado no valía en el otro.

Desde la 1.12.0, **`REVIEW.md` es la fuente única**. Los revisores de neurodanza reciben el mismo archivo que las otras dos revisiones.

## Qué leen los revisores

- El `REVIEW.md` de la raíz de cada repo.
- El `REVIEW.md` de cada carpeta que tocó el cambio, desde la del archivo hasta la raíz. El de una carpeta más adentro manda sobre el de afuera.
- Si el proyecto tiene varios repos y la raíz no es uno de ellos, también el `REVIEW.md` de la raíz del proyecto.
- Las líneas `@archivo.md` se reemplazan por ese archivo, con los mismos topes que Claude Code (8 archivos, 150.000 bytes) y solo dentro del repo.
- `reglas` de `neurodanza.config.json`, si quedan, como fuente antigua.

**De la rama base, no del cambio.** Cada `REVIEW.md` se lee de la rama base (la configurada o la detectada: ver [35](35-convivencia.md)). Así un cambio no puede relajar su propia revisión: si edita `REVIEW.md` para que no se reporte algo, esa edición vale recién cuando llega a la base. Si la base todavía no tiene el archivo, se usa el del disco y el revisor lo sabe («aún no está en la rama base»).

**Dónde llegan:**
- **Revisión en el `Stop`** y **auditoría del portero:** el hook arma el pedido con las reglas que aplican a los archivos del diff.
- **Revisores del ciclo** (`/neurodanza-feature`): el director corre `reglas.mjs` una vez y le pasa el mismo texto a cada revisor. Si no se lo pasó, el revisor lo lee solo.
- **El revisor de documentación** corre también cuando un `REVIEW.md` tiene una sección de documentación (`## Documentación`), aunque el proyecto no configure `retroalimentacion.docs`.

**También:**
- La vigencia ([33](33-vigencia.md)) revisa `REVIEW.md`: una regla que nombra una ruta que ya no existe hace que la revisión exija o ignore lo que no es.
- El zoom ([31](31-zoom.md)) muestra las reglas de `REVIEW.md` que nombran la carpeta que se está mirando.

## Cómo escribirlo

Markdown libre. Una sección por revisor ayuda a que cada uno encuentre lo suyo, y las otras dos revisiones lo leen igual:

```markdown
# Reglas de revisión

## Permisos
- Todo endpoint que borra llama a `auditar(usuario, accion, id)`. Sin eso es gravedad alta.

## Coherencia entre backend y frontend
- Los montos viajan en centavos enteros (`totalCentavos`).

## Interfaz
- Textos en español. Excepción: `src/admin/` está en inglés a propósito; no lo reportes.

## Documentación
- Bitácora de la versión con lo agregado, decisiones y pantallas afectadas.

## No reportar
- Archivos generados (`dist/`, `*.generated.ts`).
```

Sirve para tres cosas que el revisor no puede saber solo: **exigir** algo propio del proyecto, decir **qué no se reporta**, y **cambiar la gravedad** de algo.

`/neurodanza-init` lo crea desde `plantillas/REVIEW.md`. Haz commit de `REVIEW.md` en la rama base: es la que leen los revisores.

## Pasar las reglas de la config

Si `neurodanza.config.json` tiene `reglas`:

```
node <plugin>/lib/reglas.mjs migrar              # muestra el REVIEW.md que escribiría
node <plugin>/lib/reglas.mjs migrar --escribir   # lo crea en cada repo que no tenga uno
```

Después haz commit de `REVIEW.md` y borra `reglas` de la config. Mientras las reglas sigan solo en la config, al iniciar la sesión el agente te lo propone en una línea.

## Ver qué recibe un revisor

```
node <plugin>/lib/reglas.mjs --base main --archivos api:src/pagos/pagos.ts
```

## Medido

`evals/reglas.mjs`: 6 casos, cada uno con una regla que solo está en `REVIEW.md` y un diff. Se revisa como en el `Stop` (el modelo y el esfuerzo de cada revisor, solo el diff), sin las reglas y con ellas, 3 veces cada uno.

| Caso | Qué pide la regla | Sin `REVIEW.md` | Con `REVIEW.md` |
|---|---|---|---|
| Borrado sin `auditar()` | exigir | aprueba 3 de 3 | reprueba 3 de 3 ✔ |
| Borrado con `auditar()` | exigir (limpio) | aprueba 3 de 3 ✔ | aprueba 3 de 3 ✔ |
| Monto en pesos con decimales | exigir | reprueba 3 de 3 ✔ | reprueba 3 de 3 ✔ |
| Monto en centavos | exigir (limpio) | reprueba 2 de 3 | aprueba 3 de 3 ✔ |
| Texto en inglés en `src/admin/` | no reportar | reprueba 3 de 3 | aprueba 3 de 3 ✔ |
| `console.log` en producción | subir la gravedad | aprueba 3 de 3 | reprueba 3 de 3 ✔ |

- **Con `REVIEW.md`, 18 de 18 corridas hacen lo que dice la regla. Sin él, 7 de 18.**
- **Costo:** 0,136 USD las 18 corridas con reglas y 0,181 USD las 18 sin ellas. No medí por qué con reglas sale más barato.
- **Primera versión de la eval, descartada:** dos diffs tenían errores propios (un método fuera de su clase, un campo nuevo sin su lado del frontend), y los revisores reprobaban por eso con y sin reglas. Se corrigieron los diffs antes de medir.
- **Lo que no mide:** los revisores del ciclo, que reciben las reglas del director y pueden leer el proyecto, ni proyectos reales. Son casos chicos y claros.
