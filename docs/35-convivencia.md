# 35 · Ramas, guardia y gho_st: nada es obligatorio

neurodanza trabaja solo. Si el repo usa otras ramas, o si tienes el mod `guardia` o gho_st, se adapta a lo que encuentra. No hay que configurar nada ni instalar nada más.

## La rama base

La base sirve para saber qué cambió en tu rama: de ahí salen el riesgo, los revisores, el panel y la versión. neurodanza no exige ninguna rama. Para cada repo, en este orden (`lib/base.mjs`):

1. **La que se pide**, con `--base <rama>`.
2. **La configurada**, si existe en ese repo: `repos[].ramaBase` o `retroalimentacion.version.ramaBase`. Las dos son opcionales.
3. **La que se detecta:** de las ramas de integración que el repo tiene de verdad (`develop`, `development`, `dev`, `pre-main`, `main`, `master`, `trunk` y la principal del remoto, se llame como se llame), la que deja menos commits de diferencia con la tuya. Cuentan la local y la de `origin`.

| Dónde estás | Contra qué se compara |
|---|---|
| Una rama, y solo existe `main` (o solo `master`) | Esa |
| Una rama salida de `develop` o `pre-main` | Esa, y no `main`: lo que otros aún no publicaron no cuenta como tuyo |
| `main` o `develop` directamente | La misma en el remoto: lo que falta subir |
| Ninguna de esas ramas existe | Nada: se revisa solo lo que no está en commit, se avisa una vez y no se exige subir la versión |

Nunca crea ramas, cambia de rama ni usa la red. `ciclo.mjs revisores` dice en `base` qué rama usó en cada repo.

**Límite:** si tu rama ya se unió a `develop` para probarla y el PR va a `main`, la más cercana es `develop` y el cambio se ve vacío. Ahí, pon `ramaBase` en el repo o usa `--base main`. `staging` no está en la lista por lo mismo.

## Con gho_st: `verificar` cuenta como prueba

El relato ([32](32-relato.md)) pide evidencia de lo que dice el informe. Si el agente corrió las pruebas con la herramienta `verificar` de gho_st, vale igual que correrlas en la terminal, con las mismas reglas:

- Solo si fue **aprobada** y empezó **después del último cambio de código**. Si pasó a segundo plano, cuenta cuando llega su resultado.
- Solo si es de este proyecto.
- Prueba las pruebas. El lint y los tipos, solo si el comando que corrió los incluye.

**No reemplaza nada:** lint, tipos y pruebas relacionadas del `Stop` corren igual.

**Para no correr las pruebas dos veces:** la compuerta de gho_st actúa solo en proyectos con un comando de pruebas confirmado en gho_st. En un proyecto con neurodanza no hace falta confirmarlo.

## Con guardia: las reservas se respetan al integrar

`guardia` reserva para cada sesión de Claude Code los archivos que modifica. No ve lo que escribe un script, así que `director.mjs integrar` lo revisa por su cuenta (`lib/reservas.mjs`). Si otra sesión activa en los últimos 20 minutos está modificando un archivo de la tarea, responde `reservado por otra sesión`, con el archivo y quién lo tiene, y no aplica nada. El worktree queda: se integra después con el mismo comando. `--forzar` es para el contrato y no salta una reserva.

Las reservas de tu propia sesión no cuentan. Si no se sabe qué sesión es (al correrlo fuera de Claude Code), integra y lo avisa.
