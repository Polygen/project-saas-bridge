import { describe, expect, it } from "vitest";
import { renderSalesKitPdf } from "@/lib/pdf/render";
import type { SalesKit } from "@/types/sales-kit";

const BASE_IDS = {
  id: "11111111-1111-4111-8111-111111111111",
  user_id: "22222222-2222-4222-8222-222222222222",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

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
});
