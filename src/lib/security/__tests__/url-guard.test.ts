import { describe, expect, it } from "vitest";
import {
  assertSafeExternalUrl,
  isPrivateIp,
  isSafeExternalUrl,
  UrlGuardError,
} from "@/lib/security/url-guard";

describe("url-guard", () => {
  describe("allows safe public HTTP(S) URLs", () => {
    it.each([
      "https://example.com/product/123",
      "http://shop.example.org/items?sku=abc",
      "https://www.trendyol.com/brand/product-p-12345",
      "https://8.8.8.8/path",
      "https://[2606:4700:4700::1111]/",
    ])("allows %s", (url) => {
      expect(isSafeExternalUrl(url)).toBe(true);
      const parsed = assertSafeExternalUrl(url);
      expect(parsed).toBeInstanceOf(URL);
    });
  });

  describe("blocks malformed URLs and non-http(s) schemes", () => {
    it.each([
      "",
      "   ",
      "not-a-url",
      "file:///etc/passwd",
      "ftp://example.com/file",
      "javascript:alert(1)",
      "data:text/html,<h1>hi</h1>",
      "gopher://127.0.0.1:70/",
    ])("blocks %s", (url) => {
      expect(isSafeExternalUrl(url)).toBe(false);
      expect(() => assertSafeExternalUrl(url)).toThrow(UrlGuardError);
    });
  });

  describe("blocks localhost, internal, and metadata hostnames", () => {
    it.each([
      "http://localhost/admin",
      "https://localhost:3000/api",
      "http://localhost./",
      "http://sub.localhost/test",
      "http://printer.local/",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://metadata.goog/computeMetadata/v1/",
      "http://service.internal/",
    ])("blocks %s", (url) => {
      expect(isSafeExternalUrl(url)).toBe(false);
      expect(() => assertSafeExternalUrl(url)).toThrow(UrlGuardError);
    });
  });

  describe("blocks private, loopback, link-local, and metadata IPs", () => {
    it.each([
      "http://127.0.0.1/",
      "http://127.255.255.254/",
      "http://0.0.0.0/",
      "http://10.0.0.1/",
      "http://172.16.0.1/",
      "http://172.31.255.255/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://169.254.170.2/v2/credentials",
      "http://100.64.0.1/",
      "http://100.100.100.200/latest/meta-data/",
      "http://224.0.0.1/",
      "http://255.255.255.255/",
      // Encoded IPv4 bypasses normalized by URL parser
      "http://2130706433/",
      "http://0x7f000001/",
      // IPv6 loopback, unspecified, ULA, link-local, metadata, IPv4-mapped
      "http://[::1]/",
      "http://[::]/",
      "http://[fc00::1]/",
      "http://[fd00:ec2::254]/latest/meta-data/",
      "http://[fe80::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:169.254.169.254]/",
      "http://[::ffff:10.0.0.5]/",
    ])("blocks %s", (url) => {
      expect(isSafeExternalUrl(url)).toBe(false);
      expect(() => assertSafeExternalUrl(url)).toThrow(UrlGuardError);
    });
  });

  describe("isPrivateIp", () => {
    it("identifies private vs public IPs accurately", () => {
      expect(isPrivateIp("172.15.255.255")).toBe(false);
      expect(isPrivateIp("172.16.0.0")).toBe(true);
      expect(isPrivateIp("172.31.255.255")).toBe(true);
      expect(isPrivateIp("172.32.0.0")).toBe(false);
      expect(isPrivateIp("1.1.1.1")).toBe(false);
      expect(isPrivateIp("::1")).toBe(true);
      expect(isPrivateIp("2606:4700:4700::1111")).toBe(false);
    });
  });
});
