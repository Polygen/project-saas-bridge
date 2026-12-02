"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { getPublicKit } from "@/lib/api-client";
import type { SalesKitData } from "@/types/frontend-kit";
import { SalesKitDashboard } from "@/components/dashboard/SalesKitDashboard";

export default function SharedKitPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";
  const [kit, setKit] = useState<SalesKitData | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [notFound, setNotFound] = useState(!token);

  useEffect(() => {
    if (!token) return;

    let active = true;
    async function load() {
      const data = await getPublicKit(token);
      if (!active) return;
      if (!data) {
        setNotFound(true);
      } else {
        setKit(data);
      }
      setLoading(false);
    }

    void load();
    return () => {
      active = false;
    };
  }, [token]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F8FA] px-4">
        <p className="text-[14px] font-medium text-[#6E6E73]">
          Paylaşılan satış kiti yükleniyor…
        </p>
      </div>
    );
  }

  if (notFound || !kit) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#F8F8FA] px-4 text-center">
        <AlertCircle className="h-8 w-8 text-[#DC2626]" />
        <h1 className="text-[20px] font-semibold text-[#111827]">
          Paylaşılan satış kiti bulunamadı
        </h1>
        <p className="max-w-md text-[14px] text-[#6E6E73]">
          Bağlantı geçersiz veya süresi dolmuş olabilir.
        </p>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-black/[0.08] bg-white px-4 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F3F4F6]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Ana Sayfaya Dön</span>
        </Link>
      </div>
    );
  }

  return <SalesKitDashboard kitId={kit.id} initialKit={kit} />;
}
