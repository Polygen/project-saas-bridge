"use client";

import React, { useState } from "react";
import { X, CheckCircle2 } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

interface PilotModalProps {
  open: boolean;
  onClose: () => void;
  defaultPlan?: string;
}

export function PilotModal({
  open,
  onClose,
  defaultPlan = "10 Kredilik Pilot Paket",
}: PilotModalProps) {
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [submitted, setSubmitted] = useState(false);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitted(true);
  };

  const handleResetAndClose = () => {
    setSubmitted(false);
    setEmail("");
    setCompany("");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pilot-modal-title"
      onClick={handleResetAndClose}
    >
      <div
        className="panel animate-fade-up relative w-full max-w-md p-7 shadow-[0_24px_64px_rgba(17,24,39,0.14)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleResetAndClose}
          aria-label="Kapat"
          className="apple-transition absolute right-5 top-5 flex h-8 w-8 items-center justify-center rounded-[8px] bg-[#F3F4F6] text-[#6E6E73] hover:bg-black/10 hover:text-[#111827]"
        >
          <X className="h-4 w-4" />
        </button>

        {submitted ? (
          <div className="py-4 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#ECFDF5] text-[#10B981]">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h3
              id="pilot-modal-title"
              className="text-xl font-semibold tracking-[-0.025em] text-[#111827]"
            >
              Pilot talebiniz alındı
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#6E6E73]">
              <span className="font-medium text-[#111827]">{defaultPlan}</span>{" "}
              için kredi aktivasyon bağlantısını{" "}
              <span className="font-medium text-[#111827]">{email}</span>{" "}
              adresine aynı gün içinde iletiyoruz.
            </p>
            <button
              type="button"
              onClick={handleResetAndClose}
              className="btn-primary-obsidian mt-6 w-full rounded-[10px] py-3 text-sm font-medium"
            >
              <span>Tamam</span>
            </button>
          </div>
        ) : (
          <>
            <div className="inline-flex items-center gap-2 rounded-[6px] bg-[#F6F3FF] px-2.5 py-1 text-[11px] font-semibold tracking-[0.04em] text-[#5B21B6] uppercase">
              <BrandLogo variant="emblem" height={13} />
              <span>{defaultPlan}</span>
            </div>
            <h3
              id="pilot-modal-title"
              className="mt-3.5 text-2xl font-semibold tracking-[-0.025em] text-[#111827]"
            >
              Kredi paketi ile devam edin
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#6E6E73]">
              Abonelik zorunluluğu olmadan kategori ekibiniz için anında kredi
              tanımlayalım.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="pilot-email"
                  className="mb-1.5 block text-xs font-medium text-[#111827]"
                >
                  Kurumsal E-posta
                </label>
                <input
                  id="pilot-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ad.soyad@sirketiniz.com"
                  className="apple-transition w-full rounded-[10px] border border-black/10 bg-[#F3F4F6] px-3.5 py-2.5 text-sm text-[#111827] outline-none placeholder:text-[#86868B] focus:border-[#5B21B6]/50 focus:bg-white focus:ring-4 focus:ring-[#5B21B6]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="pilot-company"
                  className="mb-1.5 block text-xs font-medium text-[#111827]"
                >
                  E-Ticaret Sitesi / Marka
                </label>
                <input
                  id="pilot-company"
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Örn: magazaniz.com"
                  className="apple-transition w-full rounded-[10px] border border-black/10 bg-[#F3F4F6] px-3.5 py-2.5 text-sm text-[#111827] outline-none placeholder:text-[#86868B] focus:border-[#5B21B6]/50 focus:bg-white focus:ring-4 focus:ring-[#5B21B6]/15"
                />
              </div>

              <button
                type="submit"
                className="btn-primary-obsidian w-full rounded-[10px] py-3 text-sm font-medium"
              >
                <span>Pilot Kredisi Talep Et</span>
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
