import { describe, expect, it } from "vitest";
import { cleanHtml, redactPii } from "@/lib/pipeline/html-cleaner";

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
});
