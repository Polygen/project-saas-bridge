/**
 * KVKK Uyumlu Anonimleştirme Yardımcıları
 * Yorum ve soru metinlerindeki kişisel verileri (e-posta, telefon, kullanıcı adı, profil URL, TCKN)
 * LLM'e gönderilmeden önce ve sonrasında temizler.
 */

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_RE = /(?:\+?90[\s-]?)?0?5\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/g;
const HANDLE_RE = /@[a-zA-Z0-9_.-]{2,30}/g;
const PROFILE_URL_RE =
  /https?:\/\/[^\s]*\/(profil|profile|user|users|uye|hesabim|member)[^\s]*/gi;
const TCKN_RE = /\b[1-9]\d{10}\b/g;
const MASKED_NAME_RE = /\b[A-ZÇĞİÖŞÜ][a-zçğıöşü]*\*+\s+[A-ZÇĞİÖŞÜ][a-zçğıöşü]*\*+/g;

export function sanitizeKvkkText(input: string): string {
  if (!input) return "";
  return input
    .replace(EMAIL_RE, "[anonim]")
    .replace(PHONE_RE, "[anonim]")
    .replace(HANDLE_RE, "[anonim]")
    .replace(PROFILE_URL_RE, "")
    .replace(TCKN_RE, "[anonim]")
    .replace(MASKED_NAME_RE, "Müşteri")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function sanitizeKvkkStringArray(items: string[]): string[] {
  return items
    .map((item) => sanitizeKvkkText(item))
    .filter((item) => item.length > 0);
}
