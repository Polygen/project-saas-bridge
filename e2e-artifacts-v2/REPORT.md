# V2 15-Product Live E2E Benchmark Report

Generated: 2026-12-02 (uncached, unmocked, live production Next.js server `npm run start -- -p 3000`; 10 products from initial batch + 5 sequential runs after integration)

## Smoke, Frontend & Negative Tests

- **Bruno Smoke (`bruno/smoke`):** PASS (`18/18` requests, `23/23` tests, `7854 ms`)
- **Report:** [smoke-bruno-report.json](./smoke-bruno-report.json) (headers/tokens sanitized)
- **Covered:** `/api/health` (200), anonymous auth (200), unauthenticated kit/PDF access (401), invalid UUID kit/public (400), nonexistent public token (404), SSRF loopback URL (400), non-http(s) scheme (400), rate limit enforcement (429 + `Retry-After`).
- **Frontend SSR Checks:** `GET /` -> HTTP `200` (`85,678` bytes HTML, Bakbence UI); `GET /share/cebd062b-5106-4363-b481-eb3f37297902` -> HTTP `200` (`8,829` bytes HTML).

## 15-Product Live E2E Summary

- **Ready Kits:** `14/15` (`1` failed: `04-lego-classic-10698` returned `Scrape.do request failed with HTTP 404` on the provided ToyzzShop URL)
- **Videos Generated & Verified (`ffprobe`):** `13/15` (`12` at `7.292s`, `1` at `6.583s` — all within 5–8s range)
- **Timing:** Avg pipeline `73.17s`, Avg total w/ video `78.27s`, Max total `122.76s` (`<120s`: `14/15`, `<180s`: `15/15`)
- **Total Estimated API Cost (all 15 runs):** `$3.8550`

| Product Slug | Status | Bruno E2E | Pipeline (s) | Total w/ Video (s) | <120s | <180s | MP4 Duration (s) | Verified Sources (Comp.) | Insights / Evidence | Video Bytes | Est. API Cost (USD) | Supabase Kit ID |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `01-apple-airpods-pro-2` | `ready` | FAIL (37/41) | 110.17 | 122.76 | NO | YES | 7.292 | 1 (0) | 0 / 0 | 4,226,357 | $0.2890 | `N/A` |
| `02-philips-airfryer-xxl` | `ready` | FAIL (29/33) | 78.85 | 78.85 | YES | YES | 7.292 | 1 (0) | 0 / 0 | 7,005,119 | $0.2890 | `N/A` |
| `03-la-roche-posay-spf50` | `ready` | FAIL (33/35) | 67.09 | 90.39 | YES | YES | 7.292 | 3 (2) | 2 / 2 | 8,847,150 | $0.2890 | `N/A` |
| `04-lego-classic-10698` | `failed` | FAIL (30/38) | 55.96 | 0 | YES | YES | N/A | 0 (0) | 0 / 0 | 0 | $0.0090 | `e1a4ab17-f632-41c1-913f-21ab2d1aebc9` |
| `05-logitech-mx-master-3s` | `ready` | FAIL (31/33) | 56.60 | 74.46 | YES | YES | 7.292 | 3 (2) | 3 / 3 | 4,949,338 | $0.2890 | `N/A` |
| `06-arzum-okka-minio` | `ready` | FAIL (37/39) | 65.84 | 71.73 | YES | YES | 6.583 | 1 (0) | 0 / 0 | 4,563,217 | $0.2890 | `509510ec-5ecf-49fb-89e9-8fa194eabada` |
| `07-royal-canin-sterilised-37` | `ready` | FAIL (28/30) | 79.62 | 79.62 | YES | YES | 7.292 | 2 (1) | 0 / 0 | 6,326,758 | $0.2890 | `N/A` |
| `08-sony-dualsense-ps5` | `ready` | FAIL (30/34) | 97.57 | 97.57 | YES | YES | 7.292 | 1 (0) | 0 / 0 | 4,926,035 | $0.2890 | `N/A` |
| `09-stanley-classic-termos` | `ready` | PASS (43/43) | 86.52 | 98.69 | YES | YES | 7.292 | 2 (1) | 0 / 0 | 3,850,013 | $0.2890 | `7ed738d4-28be-4f5e-81e4-59c542c34686` |
| `10-atomik-aliskanliklar` | `ready` | PASS (40/40) | 84.57 | 96.09 | YES | YES | 7.292 | 6 (5) | 0 / 0 | 10,395,531 | $0.2890 | `57723054-ead4-401b-845a-c364689aee92` |
| `11-xiaomi-robot-s10t` | `ready` | FAIL (30/32) | 56.74 | 69.15 | YES | YES | 7.292 | 2 (1) | 0 / 0 | 6,721,697 | $0.2890 | `N/A` |
| `12-domyos-yoga-mati` | `ready` | FAIL (35/37) | 84.03 | 98.47 | YES | YES | 7.292 | 2 (1) | 0 / 0 | 8,335,203 | $0.2890 | `N/A` |
| `13-oral-b-pro-3-3500` | `ready` | FAIL (27/31) | 45.82 | 62.87 | YES | YES | 7.292 | 1 (0) | 0 / 0 | 4,752,458 | $0.2890 | `N/A` |
| `14-tefal-titanyum-tava` | `ready` | FAIL (31/33) | 83.03 | 83.03 | YES | YES | 7.292 | 2 (1) | 3 / 3 | 9,058,928 | $0.2890 | `N/A` |
| `15-jbl-flip-6` | `ready` | FAIL (30/34) | 45.20 | 50.39 | YES | YES | N/A | 5 (4) | 0 / 0 | 0 | $0.0890 | `ce848c99-b080-4ecf-9fe0-e101718e8c4d` |

## Notes & Failure Details

1. **Sequential Runs (`06-arzum-okka-minio`, `09-stanley-classic-termos`, `10-atomik-aliskanliklar`):** Re-running sequentially resolved the earlier Wiro `code:96` concurrency errors; `09-stanley-classic-termos` (43/43) and `10-atomik-aliskanliklar` (40/40) passed 100% of Bruno E2E assertions, and `06-arzum-okka-minio` reached `ready` with a verified `6.583s` MP4 and `282 KB` PDF (only 1 verified source instead of 2).
2. **Source URL 404 (`04-lego-classic-10698`):** Failed cleanly at `acquiring` (`55.96s`) with `Scrape.do request failed with HTTP 404` on the provided ToyzzShop URL.
3. **Media Degradation (`15-jbl-flip-6`):** Reached `status=ready` (`45.20s`) with `5` verified sources (`4` competitors) and valid `32 KB` PDF (`%PDF-`) while degrading gracefully when media generation failed.
4. **Artifact Storage Note:** Generated `*.mp4` files are preserved locally under `e2e-artifacts-v2/<slug>/showcase.mp4` and in Supabase Storage, and excluded from git push via `.gitignore` (`e2e-artifacts-v2/**/*.mp4`).
