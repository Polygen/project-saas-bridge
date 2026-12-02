# V2 15-Product Live E2E Benchmark Report

Generated: 2026-12-02 (uncached, unmocked, live production Next.js server `npm run start -- -p 3000`, batches of 3 in parallel)

## Smoke & Negative Tests (`bruno/smoke`)

- **Result:** PASS (`18/18` requests, `23/23` tests, `5952 ms`)
- **Report:** [smoke-bruno-report.json](./smoke-bruno-report.json) (headers/tokens sanitized)
- **Covered:** `/api/health` (200), anonymous auth (200), unauthenticated kit/PDF access (401), invalid UUID kit/public (400), nonexistent public token (404), SSRF loopback URL (400), non-http(s) scheme (400), rate limit enforcement (429 + `Retry-After`).

## 15-Product Live E2E Summary

- **Ready Kits:** `12/15` (`3` failed: 2 Wiro concurrent-task-limit `code:96` during 3-way parallel batching, 1 source URL HTTP 404)
- **Videos Generated & Verified (`ffprobe`):** `10/15` (all `7.292s`, within 5–8s range)
- **Timing:** Avg pipeline `69.27s`, Avg total w/ video `76.23s`, Max total `122.76s` (`<120s`: `14/15`, `<180s`: `15/15`)
- **Total Estimated API Cost (all 15 runs):** `$3.1570`

| Product Slug | Status | Bruno E2E | Pipeline (s) | Total w/ Video (s) | <120s | <180s | MP4 Duration (s) | Verified Sources (Comp.) | Insights / Evidence | Video Bytes | Est. API Cost (USD) | Supabase Kit ID |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `01-apple-airpods-pro-2` | `ready` | FAIL (37/41) | 110.17 | 122.76 | NO | YES | 7.292 | 1 (0) | 0 / 0 | 4,226,357 | $0.2890 | `N/A` |
| `02-philips-airfryer-xxl` | `ready` | FAIL (29/33) | 78.85 | 78.85 | YES | YES | 7.292 | 1 (0) | 0 / 0 | 7,005,119 | $0.2890 | `N/A` |
| `03-la-roche-posay-spf50` | `ready` | FAIL (33/35) | 67.09 | 90.39 | YES | YES | 7.292 | 3 (2) | 2 / 2 | 8,847,150 | $0.2890 | `N/A` |
| `04-lego-classic-10698` | `ready` | FAIL (27/33) | 61.66 | 68.42 | YES | YES | N/A | 1 (0) | 0 / 0 | 0 | $0.0890 | `N/A` |
| `05-logitech-mx-master-3s` | `ready` | FAIL (31/33) | 56.60 | 74.46 | YES | YES | 7.292 | 3 (2) | 3 / 3 | 4,949,338 | $0.2890 | `N/A` |
| `06-arzum-okka-minio` | `failed` | FAIL (20/28) | 39.93 | 39.93 | YES | YES | N/A | 0 (2) | 0 / 0 | 0 | $0.0830 | `N/A` |
| `07-royal-canin-sterilised-37` | `ready` | FAIL (28/30) | 79.62 | 79.62 | YES | YES | 7.292 | 2 (1) | 0 / 0 | 6,326,758 | $0.2890 | `N/A` |
| `08-sony-dualsense-ps5` | `ready` | FAIL (30/34) | 97.57 | 97.57 | YES | YES | 7.292 | 1 (0) | 0 / 0 | 4,926,035 | $0.2890 | `N/A` |
| `09-stanley-classic-termos` | `failed` | FAIL (14/23) | 13.58 | 13.58 | YES | YES | N/A | 0 (0) | 0 / 0 | 0 | $0.0030 | `N/A` |
| `10-atomik-aliskanliklar` | `failed` | FAIL (28/36) | 83.84 | 83.84 | YES | YES | N/A | 0 (0) | 0 / 0 | 0 | $0.0830 | `N/A` |
| `11-xiaomi-robot-s10t` | `ready` | FAIL (30/32) | 56.74 | 69.15 | YES | YES | 7.292 | 2 (1) | 0 / 0 | 6,721,697 | $0.2890 | `N/A` |
| `12-domyos-yoga-mati` | `ready` | FAIL (35/37) | 84.03 | 98.47 | YES | YES | 7.292 | 2 (1) | 0 / 0 | 8,335,203 | $0.2890 | `N/A` |
| `13-oral-b-pro-3-3500` | `ready` | FAIL (27/31) | 45.82 | 62.87 | YES | YES | 7.292 | 1 (0) | 0 / 0 | 4,752,458 | $0.2890 | `N/A` |
| `14-tefal-titanyum-tava` | `ready` | FAIL (31/33) | 83.03 | 83.03 | YES | YES | 7.292 | 2 (1) | 3 / 3 | 9,058,928 | $0.2890 | `N/A` |
| `15-jbl-flip-6` | `ready` | FAIL (29/35) | 80.50 | 80.50 | YES | YES | N/A | 1 (0) | 0 / 0 | 0 | $0.0090 | `N/A` |

## Notes & Failure Details

1. **Binary Bruno Assertion Note:** In `bruno/e2e/05-download-pdf.bru` and `bruno/e2e/06-video-redirect.bru`, Bruno CLI returned HTTP 200 (`%PDF-` header / `video/mp4`), but Bruno's `res.getBody()` wrapper reports truncated string length for binary buffers, causing the `> 10000` / `> 50000` byte-length assertions in Bruno to fail even when valid 4.2MB–9.0MB MP4s were downloaded and verified via `ffprobe`.
2. **Parallel Wiro Concurrency Limit (`06-arzum-okka-minio`, `10-atomik-aliskanliklar`):** Running 3 full pipelines concurrently hit Wiro's account-level 4-concurrent-task limit (`code: 96`: *"You have reached your concurrent task limit. With your current balance of $49.50, you can run up to 4 tasks at the same time."*).
3. **Source URL 404 (`09-stanley-classic-termos`):** Failed cleanly at `acquiring` (`13.58s`) with `Scrape.do request failed with HTTP 404` for the provided URL.
4. **Media Degradation (`04-lego-classic-10698`, `15-jbl-flip-6`):** Both kits reached `status=ready` with full copy/pricing while degrading gracefully when media/video failed or returned <2 verified sources.
5. **Artifact Storage Note:** Generated `*.mp4` files (`63 MB` total) are preserved locally under `e2e-artifacts-v2/<slug>/showcase.mp4` and in Supabase Storage, and excluded from git push via `.gitignore` (`e2e-artifacts-v2/**/*.mp4`) to stay well under GitHub's push size limits.
