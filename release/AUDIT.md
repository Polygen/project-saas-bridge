# Release & Acceptance Audit — Project SaaS Bridge (Bakbence)

- **Branch:** `main` (`aef2740` — `merge: integrate bakbence Apple Pro frontend with backend API contract`)
- **Verdict:** **READY FOR DEPLOY** (no blocking issues)

---

## 1. Quality Gates (Exact Command Outputs)

| Gate | Command | Exit Code | Result |
| --- | --- | --- | --- |
| Unit Tests | `npm test` (`vitest run`) | `0` | **14 test files passed, 276 tests passed (0 failed)** in `1.03s` (`routes.test.ts` 29, `url-guard.test.ts` 45, `acquisition.test.ts` 30, `media.test.ts` 29, `scrape-do.test.ts` 27, `wiro.test.ts` 22, `fal.test.ts` 20, `sales-kits.test.ts` 17, `intelligence.test.ts` 14, `html-cleaner.test.ts` 11, `orchestrator.test.ts` 10, `auth-storage.test.ts` 10, `render.test.ts` 7, `rate-limit.test.ts` 5) |
| Linter | `npm run lint` (`eslint`) | `0` | Passed with 0 errors / 0 warnings |
| Typecheck | `npx tsc --noEmit` | `0` | Passed with 0 type errors |

*(Note: `npm run build` was intentionally not re-run during this audit to keep `.next/` untouched for the active `next start` server.)*

---

## 2. Security & Git Hygiene Audit

- **`.env.local` gitignore & tracking:**
  - `git status --ignored -s` reports `!! .env.local` (ignored).
  - `git ls-files | grep -i env` returns only `.env.example` and `bruno/environments/local.bru` (which contains only `baseUrl` and `productUrl`).
  - `.gitignore` excludes `.env*` (with `!.env.example`) and `e2e-artifacts-v2/**/*.mp4`.
- **Secrets / Cookies scan (`src/`, `bruno/`, `docs/`, `e2e-artifacts/`, `e2e-artifacts-sd/`):**
  - No API keys, JWTs, service role keys, or raw cookies found in tracked files.
  - Bruno report JSONs in `e2e-artifacts/` have `"set-cookie": "[REDACTED]"`.
  - All secret references in `src/` are `process.env.*` lookups or unit test mock fixtures.
- **Remote branch preservation:**
  - `origin/feat/frontend-bakbence` is preserved untouched at `592eddbddd5f4d149ccdc2291d30b33cab67e54f` (`feat: add bakbence Apple Pro frontend, real SVG logo, client PDF engine, and sales video compositor`).

---

## 3. API Contract Alignment (`src/lib/api-client.ts` vs `docs/API_CONTRACT.md`)

| Contract Endpoint | Client Function / Route | Status | Notes |
| --- | --- | --- | --- |
| `POST /api/auth/anonymous` | `ensureAnonymousSession()` | Aligned | Uses `credentials: "include"`, idempotent session bootstrap. |
| `POST /api/kits` (`202`) | `analyzeProduct()`, `startAnalysis()` | Aligned | Calls `ensureAnonymousSession()`, sends `{ source_url, title? }`, handles `{ error }` envelope, maps `SalesKit`. |
| `GET /api/kits/[id]` | `getKit()`, `fetchKit()` | Aligned | Uses `credentials: "include"`, `cache: "no-store"`, maps `SalesKit` with fresh signed URLs. |
| Realtime + Polling | `subscribeToKit()` | Aligned | Uses `subscribeToSalesKitProgress` + `3500ms` `getKit` polling fallback until `completed` (and video not `generating`) or `failed`. |
| `GET /api/public/kits/[token]` | `getPublicKit()` | Aligned | Unauthenticated `cache: "no-store"` fetch, maps `PublicSalesKit`. |
| `GET /api/public/kits/[token]/video` | `src/app/api/public/kits/[token]/video/route.ts` | Aligned | Permanent `302` redirect to fresh signed Storage URL (used by PDF export). |
| `GET /api/kits/[id]/pdf` | `downloadKitPdf()` | Aligned | Fetches binary PDF with `credentials: "include"` and triggers browser download. |

### Non-Blocking Observation
- `src/lib/api-client.ts` (line 479) and `docs/API_CONTRACT.md` (line 281) read `NEXT_PUBLIC_SUPABASE_ANON_KEY` for browser Realtime, whereas `.env.example` and `src/lib/supabase/server.ts` use `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. When `NEXT_PUBLIC_SUPABASE_ANON_KEY` is unset, `subscribeToKit` safely skips the Realtime channel and relies on the `3500ms` polling fallback. For Realtime in production, set `NEXT_PUBLIC_SUPABASE_ANON_KEY` alongside `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
