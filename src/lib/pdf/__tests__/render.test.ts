import { isValidElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { renderSalesKitPdf } from "@/lib/pdf/render";
import { SalesKitDocument } from "@/lib/pdf/sales-kit-document";
import type { SalesKit } from "@/types/sales-kit";

function collectText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    const type = node.type;
    if (typeof type === "function") {
      return collectText((type as (props: unknown) => ReactNode)(node.props));
    }
    return collectText(node.props?.children);
  }
  return "";
}

const BASE_IDS = {
  id: "11111111-1111-4111-8111-111111111111",
  user_id: "22222222-2222-4222-8222-222222222222",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

// Valid 1x1 transparent PNG
const ONE_BY_ONE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

describe("renderSalesKitPdf", () => {
  it("renders a valid PDF buffer for a full SalesKit payload", async () => {
    const fullKit: SalesKit = {
      ...BASE_IDS,
      title: "Wireless Noise-Cancelling Headphones",
      status: "ready",
      source_url: "https://example.com/products/headphones",
      file_path: "kits/headphones.pdf",
      payload: {
        stage: "ready",
        product: {
          name: "Studio ANC Pro",
          brand: "Acme Audio",
          category: "Audio / Headphones",
          sku: "ACM-ANC-01",
          variants: ["Matte Black", "Silver"],
          imageUrls: ["https://example.com/images/headphones.jpg"],
          specs: {
            Battery: "40 hours",
            Weight: "250g",
          },
          sourceUrl: "https://example.com/products/headphones",
        },
        pricing: {
          minPrice: 2499,
          maxPrice: 3299,
          medianPrice: 2899,
          currency: "TRY",
          marketPosition: "Mid-premium competitive",
          sourceUrls: [
            "https://competitor-a.example.com/anc",
            "https://competitor-b.example.com/anc",
          ],
        },
        insights: [
          {
            text: "Active noise cancellation blocks commute noise effectively.",
            category: "praise",
            count: 42,
            sourceUrls: ["https://competitor-a.example.com/anc#reviews"],
          },
          {
            text: "Ear cushions can feel warm after two hours.",
            category: "complaint",
            count: 9,
            sourceUrls: ["https://competitor-b.example.com/anc#reviews"],
          },
        ],
        copy: {
          salesTitle: "Studio ANC Pro — All-Day Silence & Crisp Sound",
          description:
            "Engineered for focus with 40-hour battery life and adaptive noise cancellation.",
          faqAnswers: [
            {
              question: "Does it support multipoint Bluetooth?",
              answer: "Yes, it connects to two devices simultaneously.",
              sourceUrls: ["https://example.com/products/headphones#faq"],
            },
          ],
        },
        media: {
          lifestyleImageUrl: "https://cdn.example.com/lifestyle.png",
          lifestyleImagePath: "media/lifestyle.png",
          videoRequestId: "req-123",
          videoUrl: "https://cdn.example.com/promo.mp4",
          videoPath: "media/promo.mp4",
          status: "ready",
        },
      },
    };

    const buffer = await renderSalesKitPdf(fullKit);

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(100);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("renders a valid PDF buffer for a minimal/empty SalesKit payload", async () => {
    const emptyKit: SalesKit = {
      ...BASE_IDS,
      title: "Empty Draft Kit",
      status: "draft",
      source_url: null,
      file_path: null,
      payload: {},
    };

    const buffer = await renderSalesKitPdf(emptyKit);

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(100);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("handles partial or unvalidated payload sections gracefully", async () => {
    const partialKit: SalesKit = {
      ...BASE_IDS,
      title: "Partial Processing Kit",
      status: "processing",
      source_url: "https://example.com/item",
      file_path: null,
      payload: {
        stage: "analyzing",
        error: "Temporary warning on media generation",
        product: {
          name: "Compact Espresso Maker",
          sourceUrl: "https://example.com/item",
        },
        insights: "unexpected-non-array",
      },
    };

    const buffer = await renderSalesKitPdf(partialKit);

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(100);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("renders Turkish characters (ğĞşŞıİöÖüÜçÇ) cleanly using BakbenceSans (SegoeUI)", async () => {
    const turkishKit: SalesKit = {
      ...BASE_IDS,
      title: "Türkçe Ürün Başlığı: ğĞşŞıİöÖüÜçÇ",
      status: "ready",
      source_url: "https://example.com/urun",
      file_path: null,
      payload: {
        stage: "ready",
        product: {
          name: "Şarjlı Öğütücü — ğĞşŞıİöÖüÜçÇ",
          brand: "Çınar Teknoloji",
          category: "Mutfak Gereçleri",
          variants: ["Siyah", "Gümüş"],
          imageUrls: [],
          specs: { Güç: "150W", Ağırlık: "450g" },
          sourceUrl: "https://example.com/urun",
        },
        insights: [
          {
            text: "Çok sessiz çalışıyor ve şık görünüyor.",
            category: "praise",
            count: 15,
            sourceUrls: [],
          },
          {
            text: "Şarj kablosu biraz kısa.",
            category: "complaint",
            count: 3,
            sourceUrls: [],
          },
        ],
        copy: {
          salesTitle: "Günlük Kullanım İçin İdeal Seçim",
          description: "Üstün öğütme performansı ve şık tasarım.",
          faqAnswers: [
            {
              question: "Şarjı ne kadar gider?",
              answer: "Tek şarjla yaklaşık 30 kullanım sağlar.",
              sourceUrls: [],
            },
          ],
        },
      },
    };

    const buffer = await renderSalesKitPdf(turkishKit);

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(100);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(buffer.toString("latin1")).toContain("SegoeUI");
  });

  it("embeds lifestyle image, video cover image, and clickable video link", async () => {
    const mediaKit: SalesKit = {
      ...BASE_IDS,
      title: "Medyalı Ürün Kiti",
      status: "ready",
      source_url: "https://example.com/item",
      file_path: null,
      payload: {
        media: {
          lifestyleImageUrl: "https://cdn.example.com/lifestyle.png",
          videoUrl: "https://cdn.example.com/promo.mp4",
          status: "ready",
        },
      },
    };

    const buffer = await renderSalesKitPdf(mediaKit, {
      media: {
        lifestyleImageSrc: ONE_BY_ONE_PNG,
        videoCoverSrc: ONE_BY_ONE_PNG,
        videoLinkUrl: "https://cdn.example.com/promo.mp4",
      },
    });

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(100);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(buffer.toString("latin1")).toContain("https://cdn.example.com/promo.mp4");
  });

  it("generates and embeds a QR code image when videoLinkUrl is provided", async () => {
    const qrKit: SalesKit = {
      ...BASE_IDS,
      title: "QR Kodlu Video Kiti",
      status: "ready",
      source_url: "https://example.com/item",
      file_path: null,
      payload: {},
    };

    const withQrBuffer = await renderSalesKitPdf(qrKit, {
      media: {
        videoLinkUrl: "https://bakbence.example.com/api/public/kits/abc/video",
      },
    });
    const withoutQrBuffer = await renderSalesKitPdf(qrKit);

    expect(withQrBuffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(withQrBuffer.toString("latin1")).toContain(
      "https://bakbence.example.com/api/public/kits/abc/video",
    );
    expect(withQrBuffer.length).toBeGreaterThan(withoutQrBuffer.length);
  });

  it("degrades gracefully when resolved media is omitted or partial", async () => {
    const kitWithoutPayloadMedia: SalesKit = {
      ...BASE_IDS,
      title: "Kısmi Medya Kiti",
      status: "ready",
      source_url: null,
      file_path: null,
      payload: {},
    };

    const linkOnlyBuffer = await renderSalesKitPdf(kitWithoutPayloadMedia, {
      media: {
        videoLinkUrl: "https://cdn.example.com/only-link.mp4",
      },
    });

    expect(Buffer.isBuffer(linkOnlyBuffer)).toBe(true);
    expect(linkOnlyBuffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(linkOnlyBuffer.toString("latin1")).toContain(
      "https://cdn.example.com/only-link.mp4",
    );

    const emptyMediaBuffer = await renderSalesKitPdf(kitWithoutPayloadMedia, {
      media: {},
    });

    expect(Buffer.isBuffer(emptyMediaBuffer)).toBe(true);
    expect(emptyMediaBuffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("renders competitor stock status and insight evidence quotes", async () => {
    const kitWithCompetitorsAndEvidence: SalesKit = {
      ...BASE_IDS,
      title: "Rakip ve Kanıt Kiti",
      status: "ready",
      source_url: "https://example.com/item",
      file_path: null,
      payload: {
        competitors: [
          {
            sourceUrl: "https://comp-a.example.com/p",
            title: "Rakip A Kulaklık",
            price: 2750,
            currency: "TRY",
            inStock: true,
            variantMatch: true,
            reviews: [],
            questions: [],
          },
          {
            sourceUrl: "https://comp-b.example.com/p",
            title: "Rakip B Kulaklık",
            price: null,
            currency: "TRY",
            inStock: false,
            variantMatch: true,
            reviews: [],
            questions: [],
          },
        ],
        insights: [
          {
            text: "Pil ömrü beklentileri aşıyor.",
            category: "praise",
            count: 18,
            sourceUrls: ["https://comp-a.example.com/p#reviews"],
            evidence: [
              "Şarjı bir hafta rahat gidiyor.",
              "Uzun yolculukta hiç yarı yolda bırakmadı.",
            ],
          },
        ],
      },
    };

    const text = collectText(
      SalesKitDocument({ kit: kitWithCompetitorsAndEvidence }),
    );
    expect(text).toContain("Rakip Fiyat ve Stok Durumu");
    expect(text).toContain("Rakip A Kulaklık");
    expect(text).toContain("2750 TRY");
    expect(text).toContain("Stokta");
    expect(text).toContain("https://comp-a.example.com/p");
    expect(text).toContain("Rakip B Kulaklık");
    expect(text).toContain("Fiyat yok");
    expect(text).toContain("Stok Yok");
    expect(text).toContain("https://comp-b.example.com/p");
    expect(text).toContain('Kanıt:');
    expect(text).toContain('"Şarjı bir hafta rahat gidiyor."');
    expect(text).toContain('"Uzun yolculukta hiç yarı yolda bırakmadı."');

    const buffer = await renderSalesKitPdf(kitWithCompetitorsAndEvidence);
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
