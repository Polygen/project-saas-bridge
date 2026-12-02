import type { Metadata } from "next";
import { SalesKitDashboard } from "@/components/dashboard/SalesKitDashboard";

export const metadata: Metadata = {
  title: "Satış Kiti Kokpiti — bakbence",
  description:
    "Canlı pazar verisi, KVKK uyumlu müşteri sinyalleri, öncelikli ticari aksiyonlar, satış metni ve medya stüdyosu.",
};

export default async function KitPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SalesKitDashboard kitId={id} />;
}
