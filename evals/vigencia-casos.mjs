// neurodanza · casos reales del eval de vigencia: candidatos que las reglas sacaron de AGENTS.md y CLAUDE.md de
// repos públicos (frase, contexto del repo y veredicto verificado a mano). Nombres de dueños y proyectos neutralizados.
// `vieja` = la memoria nombra algo de ese repo que ya no está; `fuera` = no es del repo o no lo afirma. Ver docs/33-vigencia.md.
export const CASOS = 
[
  {
    "grupo": 1,
    "fuente": "CLAUDE.md",
    "ref": "stale.yml",
    "tipo": "ruta",
    "frase": "| `stale.yml` | Daily cron (midnight) | Marks stale issues/PRs |",
    "contexto": "no hay ningún archivo con ese nombre; con la misma extensión hay: .github/workflows/auto-release.yml, .github/workflows/code-checks.yml, .github/workflows/create-release.yml, .github/workflows/scan-grype.yml, .github/workflows/test.yml, .goreleaser.yml",
    "esperado": "vieja"
  },
  {
    "grupo": 1,
    "fuente": "CLAUDE.md",
    "ref": "update-snyk.yml",
    "tipo": "ruta",
    "frase": "| `update-snyk.yml` | Weekly (Monday noon) + manual | Runs `snyk monitor` for vulnerability tracking |",
    "contexto": "no hay ningún archivo con ese nombre; con la misma extensión hay: .github/workflows/auto-release.yml, .github/workflows/code-checks.yml, .github/workflows/create-release.yml, .github/workflows/scan-grype.yml, .github/workflows/test.yml, .goreleaser.yml",
    "esperado": "vieja"
  },
  {
    "grupo": 1,
    "fuente": "CLAUDE.md",
    "ref": "label-issues.yml",
    "tipo": "ruta",
    "frase": "| `label-issues.yml` | Issue/PR events | Auto-labels issues and PRs |",
    "contexto": "no hay ningún archivo con ese nombre; con la misma extensión hay: .github/workflows/auto-release.yml, .github/workflows/code-checks.yml, .github/workflows/create-release.yml, .github/workflows/scan-grype.yml, .github/workflows/test.yml, .goreleaser.yml",
    "esperado": "vieja"
  },
  {
    "grupo": 1,
    "fuente": "CLAUDE.md",
    "ref": "size-label.yml",
    "tipo": "ruta",
    "frase": "| `size-label.yml` | PR events | Adds size labels to PRs |",
    "contexto": "no hay ningún archivo con ese nombre; con la misma extensión hay: .github/workflows/auto-release.yml, .github/workflows/code-checks.yml, .github/workflows/create-release.yml, .github/workflows/scan-grype.yml, .github/workflows/test.yml, .goreleaser.yml",
    "esperado": "vieja"
  },
  {
    "grupo": 2,
    "fuente": "CLAUDE.md",
    "ref": "script/bench.py",
    "tipo": "ruta",
    "frase": "- If your change is performance-critical, use `script/bench.py` as the ground truth to evaluate the performance impact.",
    "contexto": "no existe; el repositorio tiene en su primer nivel: .neurodanza/, .claude/, .config/, .github/, .gitignore, CHANGELOG.md, CITATION.bib, CLAUDE.md, Cargo.lock, Cargo.toml, LICENSE, Makefile, README.md, benches/, build.rs, clippy.toml, concurrency/, core-relations/, egglog-ast/, egglog-bridge/, egglog-reports/, global-var-formatter/, numeric-id/, profile-viz/, release-instructions.md, rust-toolchain.toml, scripts/, src/, tests/, union-find/",
    "esperado": "vieja"
  },
  {
    "grupo": 3,
    "fuente": "CLAUDE.md",
    "ref": "docs/CNS.md",
    "tipo": "ruta",
    "frase": "CNS executable must be available. See `docs/CNS.md` for setup instructions.",
    "contexto": "la carpeta `docs/` existe y tiene: Makefile, README.md, build_defaults_rst.py, conf.py, figs/, pages/, redirect/, titles.yaml",
    "esperado": "vieja"
  },
  {
    "grupo": 4,
    "fuente": "AGENTS.md",
    "ref": "configureCargo",
    "tipo": "simbolo",
    "frase": "Rust toolchain + Android NDK targets + NDK. `configureCargo` task auto-generates `.cargo/config.toml`",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "vieja"
  },
  {
    "grupo": 4,
    "fuente": "AGENTS.md",
    "ref": "app/src/main/java/dev/autor/app/utils/BshSnapshotDecompiler.kt",
    "tipo": "ruta",
    "frase": "- `libs/common/bsh/` — submodule: forked BeanShell interpreter with snapshot serialization (`BshSnapshot`, `BshSnapshotHelper`); snapshots are encrypted AST byte representations used by the WAuxiliary Xposed module; `app/src/main/java/dev/autor/app/utils/BshSnapshotDecompiler.kt` — decompiles en",
    "contexto": "la carpeta `app/src/main/java/dev/autor/app/` existe y tiene: python/",
    "esperado": "vieja"
  },
  {
    "grupo": 4,
    "fuente": "AGENTS.md",
    "ref": "JsApiExposer",
    "tipo": "simbolo",
    "frase": "- If `JsApiExposer` (`hooks/items/scripting_js/JsApiExposer.kt`) is modified, keep `globals.d.ts` in",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "vieja"
  },
  {
    "grupo": 4,
    "fuente": "AGENTS.md",
    "ref": "hooks/items/scripting_js/JsApiExposer.kt",
    "tipo": "ruta",
    "frase": "- If `JsApiExposer` (`hooks/items/scripting_js/JsApiExposer.kt`) is modified, keep `globals.d.ts` in",
    "contexto": "la carpeta `hooks/items/` existe y tiene: antirecall/, atallnotify/, audiotransform/, automessageforward/, autooriginal/, autoreply/, autovieworiginal/, callmedialimit/, chatname/, chattime/, conversationgroup/, conversationtabs/, custombottombar/, customfriendavatar/, customnotify/, editmsg/, emojisave/, fakelocation/, fakescancamera/, fakevoiceduration/, floatingshortcut/, forwardlimit/, gameemoji/, grouplabel/, groupleave/, …",
    "esperado": "vieja"
  },
  {
    "grupo": 5,
    "fuente": "AGENTS.md",
    "ref": "release-beta.yaml",
    "tipo": "ruta",
    "frase": "4. The `release-beta.yaml` workflow publishes with the `beta` npm tag",
    "contexto": "no hay ningún archivo con ese nombre; con la misma extensión hay: .github/workflows/pr-title-check.yaml, .github/workflows/release.yaml, .github/workflows/validate.yaml, demo/examples/food/bakery/openapi.yaml, demo/examples/food/burgers/openapi.yaml, demo/examples/food/restaurant/openapi.yaml, demo/examples/food/yogurtstore/openapi.yaml, demo/examples/httpbin.yaml, demo/examples/petstore-1.0.0.yaml, demo/examples/petstore-3.1.yaml, demo/examples/petstore.yaml, demo/examples/tests/additionalProperties.yaml, demo/examples/tests/allOf.yaml, demo/examples/tests/anyOf.yaml, demo/examples/tests/callbackExamples.yaml",
    "esperado": "vieja"
  },
  {
    "grupo": 6,
    "fuente": "CLAUDE.md",
    "ref": "runbook-test.yml",
    "tipo": "ruta",
    "frase": "CI in `org/repo` runs `actions/checkout@v4` with `submodules: recursive` for any workflow that needs docs content (`docs-lint.yml`, `runbook-test.yml`); the rest of CI ignores the submodule.",
    "contexto": "no hay ningún archivo con ese nombre; con la misma extensión hay: .gitguardian.yml, .github/actions/ggshield/action.yml, .github/workflows/audit-next-tag.yml, .github/workflows/build-tarballs.yml, .github/workflows/ci.yml, .github/workflows/commitlint.yml, .github/workflows/docs-lint.yml, .github/workflows/mikro-ci.yml, .github/workflows/musl-adapter-smoke.yml, .github/workflows/plugin-lane.yml, .github/workflows/release-orphan-alert.yml, .github/workflows/release-publish.yml, .github/workflows/release.yml, .github/workflows/rolling-pr.yml, .github/workflows/sign-attest.yml",
    "esperado": "vieja"
  },
  {
    "grupo": 7,
    "fuente": "AGENTS.md",
    "ref": "docs/user/API_CATALOG.md",
    "tipo": "ruta",
    "frase": "5. Toolkit `docs/user/API_CATALOG.md` and `docs/dev/DESIGN_LANGUAGE.md`",
    "contexto": "la carpeta `docs/` existe y tiene: DEVELOPMENT_HISTORY.md, INSTALL.md, LAUNCHER.md, RELEASE.md, dev/, origin/, ARCHITECTURE.md, README.md, investigations/, plugins/, ANALYSIS_BACKENDS.md, design/",
    "esperado": "fuera"
  },
  {
    "grupo": 7,
    "fuente": "AGENTS.md",
    "ref": "docs/dev/DESIGN_LANGUAGE.md",
    "tipo": "ruta",
    "frase": "5. Toolkit `docs/user/API_CATALOG.md` and `docs/dev/DESIGN_LANGUAGE.md`",
    "contexto": "la carpeta `docs/dev/` existe y tiene: ACTIONS.md, ARCHITECTURE.md, CAPABILITY_ALIASES.md, CODE_MASS_REDUCTION.md, CODE_PATTERNS.md, CONTAINER_FORMAT.md, CONTRACTS.md, DIALOGS.md, DOC_INDEX.md, EVENT_BUS.md, FILE_SIZE_POLICY.md, HELP_AUTHORING.md, HELP_STYLE_GUIDE.md, HELP_SYSTEM.md, LOGGING.md, MCP.md, PLUGINS.md, PRESENTERS.md, README.md, RESOURCES_I18N.md, SCREENSHOTS.md, SETTINGS_PERSISTENCE.md, STATE_SLOT_MANIFEST.md, STORE.md, TAB_CONTRACT.md, …",
    "esperado": "fuera"
  },
  {
    "grupo": 7,
    "fuente": "AGENTS.md",
    "ref": "docs/user/BUTTON_API.md",
    "tipo": "ruta",
    "frase": "6. For button/control work, also read toolkit `docs/user/BUTTON_API.md` and `docs/user/FLYOUT_SYSTEM.md` when relevant.",
    "contexto": "la carpeta `docs/` existe y tiene: DEVELOPMENT_HISTORY.md, INSTALL.md, LAUNCHER.md, RELEASE.md, dev/, origin/, ARCHITECTURE.md, README.md, investigations/, plugins/, ANALYSIS_BACKENDS.md, design/",
    "esperado": "fuera"
  },
  {
    "grupo": 7,
    "fuente": "AGENTS.md",
    "ref": "docs/user/FLYOUT_SYSTEM.md",
    "tipo": "ruta",
    "frase": "6. For button/control work, also read toolkit `docs/user/BUTTON_API.md` and `docs/user/FLYOUT_SYSTEM.md` when relevant.",
    "contexto": "la carpeta `docs/` existe y tiene: DEVELOPMENT_HISTORY.md, INSTALL.md, LAUNCHER.md, RELEASE.md, dev/, origin/, ARCHITECTURE.md, README.md, investigations/, plugins/, ANALYSIS_BACKENDS.md, design/",
    "esperado": "fuera"
  },
  {
    "grupo": 8,
    "fuente": "AGENTS.md",
    "ref": "joycaption.md",
    "tipo": "ruta",
    "frase": "**Check for existing `joycaption.md` BEFORE generating prompts.** If found,",
    "contexto": "no hay ningún archivo con ese nombre; con la misma extensión hay: AGENTS.md, CODE_OF_CONDUCT.md, CONTRIBUTING.md, README.md, SECURITY.md, SKILL.md, api.md, batch-operations.md, changelog.md, cron-jobs.md, demo-workflows/README.md, dependencies.md, docs/joycaption-convention.md, models.md, prompting-guides/README.md",
    "esperado": "fuera"
  },
  {
    "grupo": 9,
    "fuente": "AGENTS.md",
    "ref": "eslint.config.js",
    "tipo": "ruta",
    "frase": "- Works with ESLint 8, 9, and 10. Flat config (`eslint.config.js`) works on ESLint 8.57, 9, and 10. Legacy `.eslintrc` works on ESLint 8 and 9 only (9 needs `ESLINT_USE_FLAT_CONFIG=false`). Requires Node 22 or later. There is no Jest version requirement: nothing is imported from Jest.",
    "contexto": "no hay ningún archivo con ese nombre; con la misma extensión hay: jest.config.js, tests/catfood.js, tests/configs.spec.js, tests/dogfood.spec.js, tests/lib/rules/padding-around-after-all-blocks.spec.js, tests/lib/rules/padding-around-after-each-blocks.spec.js, tests/lib/rules/padding-around-before-all-blocks.spec.js, tests/lib/rules/padding-around-before-each-blocks.spec.js, tests/lib/rules/padding-around-describe-blocks.spec.js, tests/lib/rules/padding-around-expect-groups.spec.js, tests/lib/rules/padding-around-test-blocks.spec.js, tests/rule-meta.spec.js",
    "esperado": "fuera"
  },
  {
    "grupo": 10,
    "fuente": "AGENTS.md",
    "ref": "publishAllPublicationsToMavenCentralRepository",
    "tipo": "simbolo",
    "frase": "- Always run `./gradlew clean` before `publishAllPublicationsToMavenCentralRepository` to ensure freshly compiled artifacts are uploaded (not stale build cache).",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "fuera"
  },
  {
    "grupo": 11,
    "fuente": "AGENTS.md",
    "ref": "name_real",
    "tipo": "simbolo",
    "frase": "**Dual compilation:** Files in `src/rc/` compile twice (real + complex). The `RC(name)` macro in `numeric.h` expands to `name_real` or `name_cplx`.",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "fuera"
  },
  {
    "grupo": 11,
    "fuente": "AGENTS.md",
    "ref": "name_cplx",
    "tipo": "simbolo",
    "frase": "**Dual compilation:** Files in `src/rc/` compile twice (real + complex). The `RC(name)` macro in `numeric.h` expands to `name_real` or `name_cplx`.",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "fuera"
  },
  {
    "grupo": 12,
    "fuente": "AGENTS.md",
    "ref": "get_api_endpoint_schema",
    "tipo": "simbolo",
    "frase": "Call `list_api_endpoints`. Real endpoint list → **5**. `401` / **10009** / connection closed → fix the header; do not provision. “6 tools” / **Needs auth** prove nothing. Proveedor MCP is three generics (`list_api_endpoints` → `get_api_endpoint_schema` → `invoke_api_endpoint`) plus app openers. There i",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "fuera"
  },
  {
    "grupo": 12,
    "fuente": "AGENTS.md",
    "ref": "putBooking",
    "tipo": "simbolo",
    "frase": "**Fallback** only if that stdio server will not start: stored xAI secret as Bearer on `https://api.x.ai/v1` and `/v2`. Sequence is `putBooking` / `transcribe` in [`plugins/telefono/scripts/xai-mcp.mjs`](plugins/telefono/scripts/xai-mcp.mjs). Never print the key. `403` + ZDR → stop.",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "vieja"
  },
  {
    "grupo": 12,
    "fuente": "AGENTS.md",
    "ref": "list_billing_groups",
    "tipo": "simbolo",
    "frase": "1. **`TELNYX_ACCOUNT_SID`** — `invoke_api_endpoint` with `endpoint_name` `list_billing_groups` and args:",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "fuera"
  },
  {
    "grupo": 12,
    "fuente": "AGENTS.md",
    "ref": "list_texml_applications",
    "tipo": "simbolo",
    "frase": "2. **`telefono_TEXML_APP_ID`** — `invoke_api_endpoint` with `endpoint_name` `list_texml_applications` and args:",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "fuera"
  },
  {
    "grupo": 12,
    "fuente": "AGENTS.md",
    "ref": "list_outbound_voice_profiles",
    "tipo": "simbolo",
    "frase": "4. **Destinations** — the outbound voice profile **attached to the telefono TeXML app**, whatever it is named. Do **not** invent a telefono field. Do **not** filter by `telefono US-only`. Read `outbound.outbound_voice_profile_id` from the TeXML app (step 2). Then `invoke_api_endpoint` `list_outbo",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "fuera"
  },
  {
    "grupo": 12,
    "fuente": "AGENTS.md",
    "ref": "create_texml_applications",
    "tipo": "simbolo",
    "frase": "If something is missing, skill **Setup** via MCP names (not REST path names): `list_outbound_voice_profiles` (no name filter) / `create_outbound_voice_profiles` only when they have **no** profile (create-default name `telefono` unless they pick another, `traffic_type=conversational`, `service_plan=",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "fuera"
  },
  {
    "grupo": 12,
    "fuente": "AGENTS.md",
    "ref": "update_phone_numbers",
    "tipo": "simbolo",
    "frase": "If something is missing, skill **Setup** via MCP names (not REST path names): `list_outbound_voice_profiles` (no name filter) / `create_outbound_voice_profiles` only when they have **no** profile (create-default name `telefono` unless they pick another, `traffic_type=conversational`, `service_plan=",
    "contexto": "no aparece en ningún archivo de código del repositorio (solo en la documentación)",
    "esperado": "fuera"
  },
  {
    "grupo": 13,
    "fuente": "AGENTS.md",
    "ref": "guide/quickstart.md",
    "tipo": "ruta",
    "frase": "- Use Void's CLI and typed APIs. Before working with Void, read the relevant Markdown docs in `node_modules/void/docs/`; start with `guide/quickstart.md` for setup and `reference/cli.md` for commands.",
    "contexto": "no existe; el repositorio tiene en su primer nivel: .neurodanza/, neurodanza.config.json, .github/, .gitignore, .node-version, AGENTS.md, CLAUDE.md, CONTRIBUTING.md, DEVELOPMENT.md, README.md, SPONSORS.md, archives/, assets/, components.json, data/, package.json, pages/, playwright.config.mjs, pnpm-lock.yaml, pnpm-workspace.yaml, public/, scripts/, src/, tests/, tsconfig.json, vite.config.ts, void.config.ts, void.lock.json",
    "esperado": "fuera"
  },
  {
    "grupo": 13,
    "fuente": "AGENTS.md",
    "ref": "reference/cli.md",
    "tipo": "ruta",
    "frase": "- Use Void's CLI and typed APIs. Before working with Void, read the relevant Markdown docs in `node_modules/void/docs/`; start with `guide/quickstart.md` for setup and `reference/cli.md` for commands.",
    "contexto": "no existe; el repositorio tiene en su primer nivel: .neurodanza/, neurodanza.config.json, .github/, .gitignore, .node-version, AGENTS.md, CLAUDE.md, CONTRIBUTING.md, DEVELOPMENT.md, README.md, SPONSORS.md, archives/, assets/, components.json, data/, package.json, pages/, playwright.config.mjs, pnpm-lock.yaml, pnpm-workspace.yaml, public/, scripts/, src/, tests/, tsconfig.json, vite.config.ts, void.config.ts, void.lock.json",
    "esperado": "fuera"
  }
]
;
