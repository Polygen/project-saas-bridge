# V2-07 Multi-Category fal.ai Model Benchmark

**Total benchmark spend:** `$0.5675` (`3 × $0.08` nano-banana-2 + `3 × $0.0675` seedream-v5-pro + `1 × $0.125` minimax-h3-max-turbo; baseline artifacts reused at `$0`).  
**Multimodal QC:** Wiro `google/gemini-3-flash` (`inputAll: [refUrl, genUrl]`, `thinkingLevel: "minimal"`).

## 1. Ad Image Comparison (3 Categories)

| Category | Model | Cost | Latency | Score (0-10) | Deformed | Misleading | QC Pass |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Electronics (`logitech-mx-master-3s`) | `fal-ai/flux/dev/image-to-image` (baseline) | $0.0300 | — | 3 | Yes | Yes | FAIL |
| Electronics (`logitech-mx-master-3s`) | `fal-ai/nano-banana-2/edit` | $0.0800 | 11.87s | 3 | Yes | Yes | FAIL |
| Electronics (`logitech-mx-master-3s`) | `bytedance/seedream/v5/pro/edit` | $0.0675 | 111.90s | 4 | Yes | Yes | FAIL |
| Book / Text (`atomik-aliskanliklar`) | `fal-ai/flux/dev/image-to-image` (baseline) | $0.0300 | — | 4 | Yes | Yes | FAIL |
| Book / Text (`atomik-aliskanliklar`) | `fal-ai/nano-banana-2/edit` | $0.0800 | **11.23s** | **7** | No | No | **PASS** |
| Book / Text (`atomik-aliskanliklar`) | `bytedance/seedream/v5/pro/edit` | $0.0675 | 114.28s | **7** | No | No | **PASS** |
| Kitchen (`philips-airfryer-xxl`) | `fal-ai/flux/dev/image-to-image` (baseline) | $0.0300 | — | 4 | Yes | Yes | FAIL |
| Kitchen (`philips-airfryer-xxl`) | `fal-ai/nano-banana-2/edit` | $0.0800 | **12.11s** | **7** | No | No | **PASS** |
| Kitchen (`philips-airfryer-xxl`) | `bytedance/seedream/v5/pro/edit` | $0.0675 | 134.42s | **7** | No | No | **PASS** |

### Image Summary
- **Baseline (`fal-ai/flux/dev/image-to-image`)**: **0/3 passed** (avg score `3.67/10`, consistent text/interface distortion).
- **`fal-ai/nano-banana-2/edit`**: **2/3 passed** (Book `7/10`, Kitchen `7/10`), **avg latency `11.74s`**.
- **`bytedance/seedream/v5/pro/edit`**: **2/3 passed** (Book `7/10`, Kitchen `7/10`), **avg latency `120.20s`** (~10x slower).

## 2. 5–8s Ad Video Comparison (`logitech-mx-master-3s`)

| Model | Cost | Latency | `ffprobe` Duration | In 5–8s Range | Resolution / Size |
| --- | --- | --- | --- | --- | --- |
| `fal-ai/ltx-video/image-to-video` (baseline) | $0.020 | 69.00s | 5.042s | Yes | 1.06 MB |
| `minimax/h3-max-turbo/image-to-video` | $0.125 | **8.60s** | **5.167s** | Yes | 1344×768 (768P), 7.24 MB |

## 3. Winning Model Recommendation

- **Recommended Image Model:** **`fal-ai/nano-banana-2/edit`** (`$0.08/img`, `output_format: "jpeg"`, `resolution: "1K"`). Ties Seedream v5 Pro on product/text fidelity (`2/3` pass rate vs `0/3` baseline) while running **10x faster** (`11.74s` avg vs `120.20s`), keeping total pipeline time well within the `<180s` demo target.
- **Recommended Video Model:** **`minimax/h3-max-turbo/image-to-video`** (`$0.125` for 5s @ 768P, `prompt_expansion_mode: "disabled"`). Runs **8x faster** than LTX-Video (`8.60s` vs `69.00s`) with crisp `1344×768` output and exact `5.167s` duration.
