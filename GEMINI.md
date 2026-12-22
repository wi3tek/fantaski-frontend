# Fantaski Frontend Guidelines
- **Stack:** Vue 3.5 (`<script setup lang="ts">`), Vue Router 5, TypeScript 6, Vite 8, `vue-tsc`, Prettier.
- **Directory Map (`src/`):**
  - `views/` (route pages), `components/` (shared UI, incl. `components/stats/`), `stores/` (reactive state), `api/` (HTTP client & endpoint modules), `router/`, `i18n/locales/` (translations), `utils/`, `assets/`.

## Token & Execution Rules (STRICT)
- **Diffs only:** Output ONLY changed `<script>`, `<template>`, or `<style>` blocks. NEVER rewrite entire unchanged files.
- **No filler:** Skip greetings, introductions, and summaries. Go straight to code.
- **Targeted reads:** Read ONLY files passed via `@file` or direct imports. Never scan the repo—use the directory map above.
- **API contracts:** Never guess backend response shapes. Rely strictly on types in `src/api/` or user-provided `openapi.json` / Pydantic schemas.
- **Debugging:** Trace bugs along direct imports (`View -> Component -> Store -> API`) instead of repo-wide text searches.
- **Conventions:** Use Composition API with `<script setup lang="ts">` and strict TypeScript typing (no `any`). Keep HTTP calls in `src/api/`, shared state in `src/stores/`, and update all files in `src/i18n/locales/` when adding UI strings.
- **No unrequested checks:** Do NOT write unit tests or launch browser previews/visual UI checks unless explicitly requested.