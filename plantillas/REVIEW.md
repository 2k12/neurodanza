# Reglas de revisión

Fuente única de las reglas de revisión de este repo: las leen `/code-review`, el Code Review de GitHub y los revisores de neurodanza. Escribe aquí lo que una revisión debe exigir, lo que no debe reportar y qué tan grave es cada cosa. Un `REVIEW.md` dentro de una carpeta agrega reglas para esa carpeta.

## Permisos

- Cada endpoint que escribe exige el permiso de su módulo.
- Ninguna consulta devuelve datos de otra empresa.

## Coherencia entre backend y frontend

- Un campo que cambia en la API cambia también en los tipos y las pantallas que lo usan.

## Interfaz

- Textos en el idioma del producto, sin términos técnicos.

## Documentación

- Bitácora de la versión con: qué se agregó, cambios técnicos, decisiones, pantallas afectadas, despliegue.

## No reportar

- Archivos generados (`dist/`, `*.generated.ts`).
