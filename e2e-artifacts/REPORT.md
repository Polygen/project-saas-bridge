# Multi-Product Live E2E Report

Generated: 2026-12-02 (uncached, unmocked, live production Next.js server `npm run start -- -p 3000`)

## Smoke & Negative Tests (`bruno/smoke`)

- **Result:** PASS (`18/18` requests, `23/23` tests, `5609 ms`)
- **Report:** [smoke-bruno-report.json](./smoke-bruno-report.json) (headers/tokens sanitized)
- **Covered:** `/api/health` (200), anonymous auth (200), unauthenticated kit/PDF access (401), invalid UUID kit/public (400), nonexistent public token (404), SSRF loopback URL (400), non-http(s) scheme (400), rate limit enforcement (429 + `Retry-After`).

## Multi-Product E2E Summary

| Product Slug | Status | Bruno E2E | Pipeline (s) | Total w/ Video (s) | <180s Demo Target | MP4 Duration (s) | 5–8s Range | Verified Sources (Competitors) | PDF Bytes (`%PDF-`) | Est. API Cost (USD) | Supabase Kit ID |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `logitech-mx-master-3s` | `ready` | PASS (38/38) | 50.50 | 132.62 | YES | 5.042 | YES | 6 (5) | 409,259 (valid) | $0.0670 | `337b1a35-c5bb-433e-a9f4-50d7cbf71f68` |
| `atomik-aliskanliklar` | `ready` | PASS (27/27) | 59.39 | 59.39 | YES | 5.042 | YES | 2 (1) | 985,490 (valid) | $0.0670 | `5db92719-b023-4833-9d29-799a161742b5` |
| `philips-airfryer-xxl` | `ready` | PASS (28/28) | 65.18 | 65.18 | YES | 5.042 | YES | 3 (2) | 1,490,053 (valid) | $0.0670 | `33a281ba-8a9b-4e68-b164-cb5fdd759a34` |
| `jbl-flip-6` | `failed` | FAIL (12/18) | 5.83 | 5.83 | YES | N/A | NO | 0 (0) | 19,000 (valid) | $0.0020 | `0b84637e-47f8-4ad9-b7f9-fb2bed40b6f4` |

**Total Estimated API Cost (all 4 runs):** `$0.2030`
- Scrape.do: ~$0.004/ready kit (~$0.002/failed)
- Wiro Gemini 3 Flash: ~$0.003/ready kit
- fal.ai FLUX dev (`lifestyle.jpg`): ~$0.025/kit
- fal.ai LTX-video (`showcase.mp4`): ~$0.035/kit

## Notes & Failure Details

- **`logitech-mx-master-3s` (`amazon.com.tr`):** Full pipeline succeeded in 50.50s; async video completed at 132.62s (< 180s target). MP4 duration verified via `ffprobe` at `5.042s` (within 5–8s).
- **`atomik-aliskanliklar` (`kitapyurdu.com`):** Full pipeline + video completed in 59.39s. MP4 duration verified via `ffprobe` at `5.042s` (within 5–8s).
- **`philips-airfryer-xxl` (`trendyol.com`):** Full pipeline + video completed in 65.18s. MP4 duration verified via `ffprobe` at `5.042s` (within 5–8s).
- **`jbl-flip-6` (`vatanbilgisayar.com`):** Failed cleanly at `acquiring` (`progress=20`) with `Scrape.do request failed with HTTP 404` for the provided URL. Public share endpoint and PDF export still returned valid responses (`sales-kit.pdf` 19,000 bytes with `%PDF-` header), and `/api/public/kits/<token>/video` returned `404` as expected when no video exists.
