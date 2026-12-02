# Sales Kit API & Realtime Contract

Frontend integration reference for the Sales Kit backend.
Source of truth for schemas and types: [`src/lib/schemas/sales-kit.ts`](../src/lib/schemas/sales-kit.ts), [`src/types/sales-kit.ts`](../src/types/sales-kit.ts), [`src/lib/supabase/realtime.ts`](../src/lib/supabase/realtime.ts).

---

## Conventions

- **Auth:** Cookie-based Supabase session (`@supabase/ssr`). Anonymous sessions are supported and auto-provisioned when needed.
- **IDs & Tokens:** All `id`, `user_id`, and `share_token` values are UUID v4 strings.
- **Error Envelope:**
  ```json
  { "error": "Human-readable message", "code": "OPTIONAL_ERROR_CODE", "details": {} }
  ```
- **Signed Media URLs:** Storage bucket `sales-kits` is private. Read endpoints (`GET /api/kits/[id]`, `GET /api/public/kits/[token]`) generate fresh short-lived signed URLs (`3600s` TTL) on every request. Do **not** cache signed URLs long-term; re-fetch the kit if a URL expires.

### V2 Pipeline Notes

- **Adaptive Acquisition & Discovery:** Uses adaptive Scrape.do rendering/extraction paired with Google Shopping/Search discovery to locate and verify product and competitor sources.
- **Default Media Models:** Lifestyle image editing defaults to `fal-ai/nano-banana-2/edit` and image-to-video generation defaults to `minimax/h3-max-turbo/image-to-video`.
- **Wiro Workflows:** Supports Wiro workflow execution alongside the standard pipeline.
- **Backwards Compatibility:** All existing API routes, request/response envelopes, and `SalesKit` / `PublicSalesKit` schemas remain 100% backwards-compatible.

---

## 1. Auth — `POST /api/auth/anonymous`

Establishes a Supabase session for the browser if none exists (signs in anonymously via `ensureSessionUser` and sets Supabase session `Set-Cookie` headers). Safe to call idempotently on app boot; if a session already exists, returns the current user.

### Request
No body required.

### Response — `200 OK`
```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "isAnonymous": true
}
```

### Errors
| Status | Cause | Body |
| --- | --- | --- |
| `503` | Anonymous sign-ins disabled in Supabase or auth provider unavailable | `{ "error": "..." }` |

> **Note:** `POST /api/kits` also calls `ensureSessionUser` automatically, so clients can call `POST /api/kits` directly without pre-calling `/api/auth/anonymous`.

---

## 2. Create Sales Kit — `POST /api/kits`

Validates and SSRF-guards `source_url`, ensures a user session (auto-creating an anonymous session if needed), creates the `sales_kits` row immediately, schedules the background pipeline (`after()`), and returns `202 Accepted`.

- **Rate Limit:** `10` requests per `60s` sliding window keyed by `user:<userId>` (fallback `ip:<x-forwarded-for|x-real-ip>`).

### Request
```json
{
  "source_url": "https://www.example.com/product/wireless-mouse",
  "title": "Optional Custom Title"
}
```
- `source_url` (`string`, required): Non-empty `http://` or `https://` URL. Private/loopback/metadata/link-local IPs and `.localhost`/`.local`/`.internal`/`.localdomain` hosts are rejected.
- `title` (`string`, optional): Trimmed, `1..200` chars. Defaults to URL hostname (or `"Sales Kit"`).

### Response — `202 Accepted`
Returns the newly created `SalesKit` row immediately:
```json
{
  "id": "a1b2c3d4-e5f6-4789-abcd-0123456789ab",
  "user_id": "550e8400-e29b-41d4-a716-446655440000",
  "share_token": "f1e2d3c4-b5a6-4789-abcd-0123456789ab",
  "title": "www.example.com",
  "status": "processing",
  "source_url": "https://www.example.com/product/wireless-mouse",
  "payload": {
    "stage": "queued",
    "progress": 5,
    "stageMessage": "İstek sıraya alındı"
  },
  "file_path": null,
  "created_at": "2026-12-02T10:00:00.000Z",
  "updated_at": "2026-12-02T10:00:00.000Z"
}
```

### Errors
| Status | Cause | Headers / Body |
| --- | --- | --- |
| `400` | Invalid JSON, Zod validation failure, or SSRF/unsafe URL (`UrlGuardError`) | `{ "error": "...", "code"?: "UNSAFE_URL", "details"?: ... }` |
| `401` | Session verification failed | `{ "error": "Unauthorized" }` |
| `429` | Rate limit exceeded | Header: `Retry-After: <seconds>`<br>`{ "error": "Rate limit exceeded" }` |
| `503` | Anonymous auth unavailable / disabled on Supabase | `{ "error": "..." }` |

---

## 3. Poll / Read Kit — `GET /api/kits/[id]`

Fetches a kit owned by the authenticated user.

- **Automatic Pending Video Sync:** If `payload.media.status === "processing"` and `payload.media.videoRequestId` is present, the endpoint polls fal.ai (`syncPendingVideoMedia`), uploads completed video to `sales-kits/<userId>/<kitId>/showcase.mp4`, and persists the updated `payload.media` (degrades gracefully on transient fal.ai/storage errors).
- **Fresh Signed URLs:** Resolves fresh signed Storage URLs (`3600s` TTL) into:
  - `payload.media.lifestyleImageUrl`
  - `payload.media.videoPosterUrl`
  - `payload.media.videoUrl`

### Path Parameters
- `id`: Kit UUID.

### Response — `200 OK`
Returns `SalesKit`:
```ts
interface SalesKit {
  id: string;
  user_id: string;
  share_token?: string;
  title: string;
  status: "draft" | "processing" | "ready" | "failed";
  source_url: string | null;
  payload: SalesKitPayload;
  file_path: string | null;
  created_at: string;
  updated_at: string;
}
```

### Errors
| Status | Cause | Body |
| --- | --- | --- |
| `400` | `id` is not a valid UUID | `{ "error": "Invalid kit ID" }` |
| `401` | Missing or invalid session | `{ "error": "Unauthorized" }` |
| `404` | Kit not found or not owned by user (RLS) | `{ "error": "Sales kit not found" }` |

---

## 4. Public Share Read — `GET /api/public/kits/[token]`

Public read-only endpoint for shared kit links. **No authentication required.**

- Syncs pending video if `payload.media.status === "processing"` and `videoRequestId` exists.
- Attaches fresh signed Storage URLs (`lifestyleImageUrl`, `videoPosterUrl`, `videoUrl`).
- Sanitizes output via `publicSalesKitSchema` (strips `user_id` and `file_path`).
- Sets `Cache-Control: private, no-store`.

### Path Parameters
- `token`: `share_token` UUID.

### Response — `200 OK`
Returns `PublicSalesKit` (`Omit<SalesKit, "user_id" | "file_path">`):
```json
{
  "id": "a1b2c3d4-e5f6-4789-abcd-0123456789ab",
  "share_token": "f1e2d3c4-b5a6-4789-abcd-0123456789ab",
  "title": "Logitech MX Master 3S",
  "status": "ready",
  "source_url": "https://www.example.com/product/mx-master-3s",
  "payload": { "...": "..." },
  "created_at": "2026-12-02T10:00:00.000Z",
  "updated_at": "2026-12-02T10:02:15.000Z"
}
```

### Errors
| Status | Cause | Body |
| --- | --- | --- |
| `400` | `token` is not a valid UUID | `{ "error": "..." }` |
| `404` | No kit matches `share_token` | `{ "error": "Sales kit not found" }` |

---

## 4b. Public Permanent Video Redirect — `GET /api/public/kits/[token]/video`

Public permanent video link endpoint for shared kits and exported PDFs. **No authentication required.**

- Validates UUID `token`.
- Looks up the kit via `share_token` and checks `payload.media.videoPath`.
- Generates a fresh signed Storage URL (`3600s` TTL) on each request and returns a `302` redirect.
- Sets `Cache-Control: private, no-store`.

### Path Parameters
- `token`: `share_token` UUID.

### Response — `302 Found`
- **Headers:**
  - `Location`: Fresh signed Supabase Storage URL for the kit's MP4 video.
  - `Cache-Control: private, no-store`

### Errors
| Status | Cause | Body |
| --- | --- | --- |
| `400` | `token` is not a valid UUID | `{ "error": "Invalid share token" }` |
| `404` | Kit not found or `payload.media.videoPath` is missing | `{ "error": "Sales kit not found" }` / `{ "error": "Video not found" }` |

---

## 5. PDF Export — `GET /api/kits/[id]/pdf`

Generates and downloads a Turkish UTF-8 (`DejaVuSans`, regular + bold) PDF report for the kit, including:
- Product identity, pricing analysis, competitor prices & stock status (`Rakip Fiyat ve Stok Durumu`), customer insights (praises/complaints with verbatim `Kanıt:` quotes when present), generated sales copy & FAQ
- Embedded lifestyle image (downloaded from Storage `lifestyleImagePath`)
- Video cover image + clickable permanent video link (`/api/public/kits/<share_token>/video` when `share_token` is present, falling back to a signed URL otherwise) when available

### Path Parameters
- `id`: Kit UUID.

### Response — `200 OK`
- **Headers:**
  - `Content-Type: application/pdf`
  - `Content-Disposition: attachment; filename="sales-kit-<id>.pdf"`
  - `Cache-Control: private, no-store`
- **Body:** Binary PDF buffer.

### Errors
| Status | Cause | Body |
| --- | --- | --- |
| `400` | `id` is not a valid UUID | `{ "error": "Invalid kit ID" }` |
| `401` | Missing or invalid session | `{ "error": "Unauthorized" }` |
| `404` | Kit not found or not owned by user | `{ "error": "Sales kit not found" }` |

---

## 6. Pipeline Stages, Progress, DataQuality & Realtime

### Pipeline Stages & Progress

| `payload.stage` | `status` | `payload.progress` | `payload.stageMessage` | Payload Additions |
| --- | --- | --- | --- | --- |
| `queued` | `processing` | `5` | `"İstek sıraya alındı"` | Initial row |
| `acquiring` | `processing` | `20` | `"Ürün sayfası ve rakipler taranıyor"` | — |
| `acquiring` (early hook) | `processing` | `35` | `"Ürün kimliği çıkarıldı, medya ve rakip analizi başladı"` | `product` (media starts in parallel) |
| `analyzing` | `processing` | `60` | `"Pazar ve müşteri içgörüleri analiz ediliyor"` | `product`, `competitors`, `verifiedSourceUrls` |
| `generating_media` | `processing` | `80` | `"Satış metni hazır, medya tamamlanıyor"` | `pricing`, `insights`, `copy`, `dataQuality` |
| `ready` | `ready` | `100` | `"Satış kiti hazır"` | `media` (video may still be `processing` asynchronously) |
| `failed` | `failed` | *(last)* | `"İşlem başarısız oldu"` | `error` (secrets redacted) |

### `SalesKitPayload` Key Fields

```ts
interface DataQuality {
  verifiedSourceCount: number; // total verified URLs (source + competitors)
  hasMinimumSources: boolean;  // true when verifiedSourceCount >= 2
  hasPricing: boolean;
  hasReviews: boolean;
  hasQuestions: boolean;
}

interface MediaAssets {
  lifestyleImageUrl?: string | null;
  lifestyleImagePath?: string | null;
  videoRequestId?: string | null;
  videoUrl?: string | null;
  videoPath?: string | null;
  videoPosterPath?: string | null;
  videoPosterUrl?: string | null;
  error?: string | null;
  status: "pending" | "processing" | "ready" | "failed";
}
```

> **UI Tip:** When `status === "ready"` and `payload.media?.status === "processing"`, show the kit immediately and poll `GET /api/kits/[id]` (or `GET /api/public/kits/[token]`) every few seconds until `payload.media.status` becomes `"ready"` or `"failed"`. Also re-fetch via `GET /api/kits/[id]` when Realtime reports `status === "ready"` so the client receives fresh signed Storage URLs.

### Supabase Realtime (`subscribeToSalesKitProgress`)

Use `subscribeToSalesKitProgress` from `src/lib/supabase/realtime.ts` to listen to `UPDATE` events on `public.sales_kits` filtered by `id=eq.${kitId}`:

```tsx
"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { subscribeToSalesKitProgress } from "@/lib/supabase/realtime";
import type { SalesKit, SalesKitPayload } from "@/types/sales-kit";

export function useSalesKitProgress(initialKit: SalesKit) {
  const [kit, setKit] = useState<SalesKit>(initialKit);

  useEffect(() => {
    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );

    const unsubscribe = subscribeToSalesKitProgress(
      supabase,
      initialKit.id,
      async (updatedKit) => {
        setKit(updatedKit);

        // Realtime payload contains storage paths; fetch GET /api/kits/[id]
        // once ready to obtain fresh signed URLs (and sync pending video).
        if (updatedKit.status === "ready") {
          const res = await fetch(`/api/kits/${updatedKit.id}`);
          if (res.ok) {
            setKit(await res.json());
          }
        }
      },
    );

    return unsubscribe;
  }, [initialKit.id]);

  const payload = kit.payload as SalesKitPayload;
  return {
    kit,
    stage: payload.stage ?? "queued",
    progress: payload.progress ?? 0,
    stageMessage: payload.stageMessage ?? "",
    dataQuality: payload.dataQuality,
  };
}
```
