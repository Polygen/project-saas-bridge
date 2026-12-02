import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";

export default function KitNotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-white px-6 text-center text-[#111827]">
      <BrandLogo variant="navbar" height={28} />
      <h1 className="mt-7 text-[26px] font-bold tracking-[-0.03em]">
        Satış kiti bulunamadı
      </h1>
      <p className="mt-2 max-w-md text-[14.5px] text-[#6E6E73]">
        Aradığınız satış kiti linki geçersiz veya henüz oluşturulmamış olabilir.
        Yeni bir ürün linkiyle hemen analiz başlatabilirsiniz.
      </p>
      <Link
        href="/"
        className="btn-primary-obsidian mt-6 inline-flex items-center rounded-full px-6 py-2.5 text-[13.5px] font-medium"
      >
        <span>Ana Sayfaya Dön</span>
      </Link>
    </div>
  );
}
