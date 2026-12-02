import { describe, expect, it } from "vitest";
import {
  cleanHtml,
  extractReviewsAndFaqsFromNetworkJson,
  redactPii,
} from "@/lib/pipeline/html-cleaner";

describe("redactPii", () => {
  it("redacts emails, phones, TC-like 11-digit IDs, and credit cards", () => {
    const input = [
      "Contact: seller.support@example.com",
      "Phone TR: +90 532 123 45 67 or 05321234567",
      "Phone US: +1 (555) 234-5678",
      "TC: 12345678901",
      "Card: 4532-0151-1283-0366",
      "Price: 1.499,90 TL | SKU-4200",
    ].join("\n");

    const { text, count } = redactPii(input);

    expect(text).not.toContain("seller.support@example.com");
    expect(text).not.toContain("532 123 45 67");
    expect(text).not.toContain("05321234567");
    expect(text).not.toContain("234-5678");
    expect(text).not.toContain("12345678901");
    expect(text).not.toContain("4532-0151-1283-0366");

    expect(text).toContain("[REDACTED_EMAIL]");
    expect(text).toContain("[REDACTED_PHONE]");
    expect(text).toContain("[REDACTED_ID]");
    expect(text).toContain("[REDACTED_CARD]");
    expect(text).toContain("1.499,90 TL");
    expect(text).toContain("SKU-4200");
    expect(count).toBeGreaterThanOrEqual(6);
  });

  it("does not redact normal product text or prices", () => {
    const input = "Wireless Headphones ANC Pro - 2.499,00 TL - 40h battery";
    const { text, count } = redactPii(input);
    expect(text).toBe(input);
    expect(count).toBe(0);
  });

  it("redacts Turkish IBANs with and without spaces (KVKK)", () => {
    const input = [
      "IBAN 1: TR330006100519786457841326",
      "IBAN 2: TR33 0006 1005 1978 6457 8413 26",
      "Valid SKU: TR-2026-PRO",
    ].join("\n");

    const { text, count } = redactPii(input);

    expect(text).not.toContain("TR330006100519786457841326");
    expect(text).not.toContain("TR33 0006 1005 1978 6457 8413 26");
    expect(text).toContain("[REDACTED_IBAN]");
    expect(text).toContain("TR-2026-PRO");
    expect(count).toBe(2);
  });
});

describe("cleanHtml", () => {
  const sampleHtml = `
    <!doctype html>
    <html>
      <head>
        <title>AeroRun Pro Sneaker | Shop</title>
        <meta name="description" content="Lightweight running shoe. Email info@shop.com" />
        <meta property="og:image" content="https://cdn.shop.com/og-shoe.jpg" />
        <style>.hidden { display: none; } body { color: red; }</style>
        <script>window.__SECRET__ = "do-not-keep";</script>
      </head>
      <body>
        <nav><a href="/">Home</a><a href="/cart">Cart</a></nav>
        <svg><path d="M0 0 L10 10" /></svg>
        <main>
          <h1>AeroRun Pro Running Shoe</h1>
          <h2>Specifications</h2>
          <p>Breathable mesh upper, 240g weight, price 3.299 TL.</p>
          <p>Review by customer: Call me at +90 555 987 65 43, TC 23456789012</p>
          <img src="/images/shoe-front.jpg" alt="Front" />
          <img data-src="https://cdn.shop.com/shoe-side.webp" alt="Side" />
          <img src="https://cdn.shop.com/og-shoe.jpg" alt="Duplicate" />
          <img src="data:image/png;base64,AAAA" alt="Inline" />
          <img src="/icons/star.svg" alt="Icon" />
        </main>
        <footer>Copyright 2026 Shop Inc. All rights reserved.</footer>
      </body>
    </html>
  `;

  it("strips scripts, styles, nav, footer, and svg while keeping headings, meta, and text", () => {
    const cleaned = cleanHtml(sampleHtml, {
      sourceUrl: "https://shop.example.com/products/aerorun",
    });

    expect(cleaned.title).toBe("AeroRun Pro Sneaker | Shop");
    expect(cleaned.metaDescription).toBe(
      "Lightweight running shoe. Email [REDACTED_EMAIL]",
    );
    expect(cleaned.headings).toEqual([
      "AeroRun Pro Running Shoe",
      "Specifications",
    ]);
    expect(cleaned.text).toContain("Breathable mesh upper");
    expect(cleaned.text).toContain("3.299 TL");
    expect(cleaned.text).not.toContain("window.__SECRET__");
    expect(cleaned.text).not.toContain("display: none");
    expect(cleaned.text).not.toContain("Cart");
    expect(cleaned.text).not.toContain("Copyright 2026");
    expect(cleaned.text).not.toContain("M0 0 L10 10");
  });

  it("redacts PII across text and meta fields and reports redactedCount", () => {
    const cleaned = cleanHtml(sampleHtml, {
      sourceUrl: "https://shop.example.com/products/aerorun",
    });

    expect(cleaned.text).not.toContain("555 987 65 43");
    expect(cleaned.text).not.toContain("23456789012");
    expect(cleaned.text).toContain("[REDACTED_PHONE]");
    expect(cleaned.text).toContain("[REDACTED_ID]");
    expect(cleaned.redactedCount).toBeGreaterThanOrEqual(3);
  });

  it("extracts deduplicated absolute product image URLs and filters data URIs and svgs", () => {
    const cleaned = cleanHtml(sampleHtml, {
      sourceUrl: "https://shop.example.com/products/aerorun",
    });

    expect(cleaned.imageUrls).toEqual([
      "https://cdn.shop.com/og-shoe.jpg",
      "https://shop.example.com/images/shoe-front.jpg",
      "https://cdn.shop.com/shoe-side.webp",
    ]);
  });

  it("truncates cleaned text to maxTextLength", () => {
    const longHtml = `<main><p>${"word ".repeat(200)}</p></main>`;
    const cleaned = cleanHtml(longHtml, { maxTextLength: 50 });
    expect(cleaned.text.length).toBeLessThanOrEqual(50);
  });

  it("preserves JSON-LD Product, Offer, AggregateRating, Review, and FAQPage before stripping scripts", () => {
    const jsonLdHtml = `
      <!doctype html>
      <html>
        <head>
          <title>Pro Espresso Machine</title>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Product",
                  "name": "Pro Espresso Machine",
                  "sku": "ESP-900",
                  "brand": { "@type": "Brand", "name": "BaristaLab" },
                  "image": ["https://cdn.example.com/esp-1.jpg", "/esp-2.jpg"],
                  "offers": {
                    "@type": "AggregateOffer",
                    "lowPrice": "14999.50",
                    "priceCurrency": "TL",
                    "availability": "https://schema.org/InStock"
                  },
                  "aggregateRating": {
                    "@type": "AggregateRating",
                    "ratingValue": "4.8",
                    "reviewCount": "142"
                  },
                  "review": [
                    {
                      "@type": "Review",
                      "reviewBody": "Great crema! Contact me at buyer@example.com"
                    },
                    {
                      "@type": "Review",
                      "description": "Heats up in 30 seconds."
                    }
                  ]
                },
                {
                  "@type": "FAQPage",
                  "mainEntity": [
                    {
                      "@type": "Question",
                      "name": "Is the water tank removable?",
                      "acceptedAnswer": {
                        "@type": "Answer",
                        "text": "Yes, 2L removable tank. Call 05321234567 for parts."
                      }
                    }
                  ]
                }
              ]
            }
          </script>
        </head>
        <body>
          <main><h1>Pro Espresso Machine</h1></main>
        </body>
      </html>
    `;

    const cleaned = cleanHtml(jsonLdHtml, {
      sourceUrl: "https://store.example.com/p/esp-900",
    });

    expect(cleaned.structuredData).toEqual({
      price: 14999.5,
      currency: "TRY",
      inStock: true,
      sku: "ESP-900",
      brand: "BaristaLab",
      rating: 4.8,
      reviewCount: 142,
    });
    expect(cleaned.imageUrls).toEqual([
      "https://cdn.example.com/esp-1.jpg",
      "https://store.example.com/esp-2.jpg",
    ]);
    expect(cleaned.extractedReviews).toEqual([
      "Great crema! Contact me at [REDACTED_EMAIL]",
      "Heats up in 30 seconds.",
    ]);
    expect(cleaned.extractedQuestions).toEqual([
      "Is the water tank removable? — Yes, 2L removable tank. Call [REDACTED_PHONE] for parts.",
    ]);
    expect(cleaned.dataCompleteness).toEqual({
      hasTitle: true,
      hasPrice: true,
      hasImages: true,
      hasReviews: true,
      hasQuestions: true,
    });
    expect(cleaned.redactedCount).toBeGreaterThanOrEqual(2);
    expect(cleaned.text).not.toContain("BaristaLab");
  });

  it("extracts structured fields from __NEXT_DATA__ and window.__*STATE__ scripts", () => {
    const hydrationHtml = `
      <!doctype html>
      <html>
        <head><title>Hydrated Product</title></head>
        <body>
          <main><h1>Hydrated Product</h1></main>
          <script id="__NEXT_DATA__" type="application/json">
            {
              "props": {
                "pageProps": {
                  "product": {
                    "price": 249.99,
                    "currency": "$",
                    "inStock": false,
                    "images": ["https://cdn.example.com/next-1.jpg"]
                  }
                }
              }
            }
          </script>
          <script>
            window.__INITIAL_STATE__ = {
              "reviews": [
                { "comment": "Solid build, IBAN TR330006100519786457841326" }
              ],
              "faqs": [
                { "soru": "Garanti süresi nedir?" }
              ]
            };
            window.__OTHER__ = true;
          </script>
        </body>
      </html>
    `;

    const cleaned = cleanHtml(hydrationHtml, {
      sourceUrl: "https://shop.example.com/p/hydrated",
    });

    expect(cleaned.structuredData).toMatchObject({
      price: 249.99,
      currency: "USD",
      inStock: false,
    });
    expect(cleaned.imageUrls).toContain("https://cdn.example.com/next-1.jpg");
    expect(cleaned.extractedReviews).toEqual([
      "Solid build, IBAN [REDACTED_IBAN]",
    ]);
    expect(cleaned.extractedQuestions).toEqual(["Garanti süresi nedir?"]);
    expect(cleaned.redactedCount).toBeGreaterThanOrEqual(1);
  });

  it("normalizes currency symbols and codes", () => {
    const makeHtml = (currency: string) => `
      <html><head>
        <title>Item</title>
        <script type="application/ld+json">
          {"@type":"Product","offers":{"@type":"Offer","price":100,"priceCurrency":"${currency}","availability":"OutOfStock"}}
        </script>
      </head><body><main>Item</main></body></html>
    `;

    expect(cleanHtml(makeHtml("₺")).structuredData?.currency).toBe("TRY");
    expect(cleanHtml(makeHtml("TL")).structuredData?.currency).toBe("TRY");
    expect(cleanHtml(makeHtml("$")).structuredData?.currency).toBe("USD");
    expect(cleanHtml(makeHtml("€")).structuredData?.currency).toBe("EUR");
    expect(cleanHtml(makeHtml("€")).structuredData?.inStock).toBe(false);
  });
});

describe("extractReviewsAndFaqsFromNetworkJson", () => {
  it("recursively discovers, deduplicates, caps, and redacts reviews and questions", () => {
    const payloads: unknown[] = [
      {
        data: {
          items: [
            { reviewBody: "  Harika ürün!  ", id: 1 },
            { reviewText: "Harika ürün!", id: 2 },
            { yorum: "Email: test@example.com çok hızlı kargo" },
            { comment: "TC 12345678901 ile aldım" },
          ],
          qna: [
            { question: "Kargo ücretsiz mi?" },
            { questionText: "Kargo ücretsiz mi?" },
            { soru: "Beni 05321234567 arar mısınız?" },
          ],
        },
      },
      Array.from({ length: 30 }, (_, i) => ({
        reviewBody: `Review #${i + 1}`,
      })),
    ];

    const result = extractReviewsAndFaqsFromNetworkJson(payloads);

    expect(result.reviews).toContain("Harika ürün!");
    expect(result.reviews).toContain("Email: [REDACTED_EMAIL] çok hızlı kargo");
    expect(result.reviews).toContain("TC [REDACTED_ID] ile aldım");
    expect(result.reviews.length).toBeLessThanOrEqual(25);
    expect(result.questions).toEqual([
      "Kargo ücretsiz mi?",
      "Beni [REDACTED_PHONE] arar mısınız?",
    ]);
  });
});
