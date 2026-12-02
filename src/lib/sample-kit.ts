import type { SalesKitData } from "@/types/frontend-kit";

export const DEMO_SAMPLE_KIT_ID = "demo-philips-airfryer-xxl";

export const QUICK_TRY_PRESETS = [
  {
    label: "Philips Airfryer XXL",
    url: "https://www.hepsiburada.com/philips-premium-airfryer-xxl-hd9650-90-fritoz-p-HBV00000D5K8M",
    query: "Philips Airfryer XXL HD9650/90",
  },
  {
    label: "Logitech MX Master 3S",
    url: "https://www.amazon.com.tr/dp/B09HM94VDS",
    query: "Logitech MX Master 3S Kablosuz Mouse",
  },
  {
    label: "Royal Canin 2 kg",
    url: "https://www.trendyol.com/royal-canin/sterilised-37-kisirlastirilmis-kedi-mamasi-2-kg-p-3285626",
    query: "Royal Canin Sterilised 37 Kısırlaştırılmış Kedi Maması 2 kg",
  },
] as const;

export function getSampleSalesKit(): SalesKitData {
  const createdAt = "2026-12-02T09:15:00.000Z";
  return {
    id: DEMO_SAMPLE_KIT_ID,
    status: "completed",
    createdAt,
    product: {
      name: "Philips Premium Airfryer XXL HD9650/90",
      brand: "Philips",
      variantLock: "HD9650/90 · XXL 7.3 L",
      originalUrl:
        "https://www.hepsiburada.com/philips-premium-airfryer-xxl-hd9650-90-fritoz-p-HBV00000D5K8M",
      originalSite: "Hepsiburada",
      originalImageUrl: "/demo/airfryer-studio.jpg",
      primaryPrice: 7499,
      inStock: true,
    },
    market: {
      minPrice: 6890,
      maxPrice: 8250,
      medianPrice: 7690,
      percentilePosition: 45,
      positionLabel: "Pazar ortalamasının %2,5 altında",
      listings: [
        {
          siteName: "Amazon TR",
          variantMatched: "HD9650/90 · XXL 7.3 L",
          price: 6890,
          currency: "TRY",
          inStock: true,
          url: "https://www.amazon.com.tr/dp/B07D5Q6W6Y",
        },
        {
          siteName: "Trendyol",
          variantMatched: "HD9650/90 · XXL 7.3 L",
          price: 7299,
          currency: "TRY",
          inStock: true,
          url: "https://www.trendyol.com/philips/hd9650-90-airfryer-xxl-p-36954122",
        },
        {
          siteName: "Hepsiburada",
          variantMatched: "HD9650/90 · XXL 7.3 L",
          price: 7499,
          currency: "TRY",
          inStock: true,
          url: "https://www.hepsiburada.com/philips-premium-airfryer-xxl-hd9650-90-fritoz-p-HBV00000D5K8M",
          isPrimarySource: true,
        },
        {
          siteName: "MediaMarkt",
          variantMatched: "HD9650/90 · XXL 7.3 L",
          price: 7899,
          currency: "TRY",
          inStock: true,
          url: "https://www.mediamarkt.com.tr/tr/product/_philips-hd9650-90-airfryer-xxl-1215490.html",
        },
        {
          siteName: "Vatan Bilgisayar",
          variantMatched: "HD9650/90 · XXL 7.3 L",
          price: 7999,
          currency: "TRY",
          inStock: false,
          url: "https://www.vatanbilgisayar.com/philips-hd9650-90-airfryer-xxl.html",
        },
        {
          siteName: "Teknosa",
          variantMatched: "HD9650/90 · XXL 7.3 L",
          price: 8250,
          currency: "TRY",
          inStock: true,
          url: "https://www.teknosa.com/philips-hd9650-90-airfryer-xxl-p-120084912",
        },
      ],
    },
    customerVoice: {
      praised: [
        {
          title: "Yağ Ayırma Teknolojisi ve Çıtır Pişirme",
          summary:
            "Tavuk ve patateste neredeyse sıfır yağ ile dışı çıtır, içi sulu sonuç alınması ana memnuniyet sebebi.",
          sourceIds: ["src-1", "src-2", "src-3"],
        },
        {
          title: "4–5 Kişilik Aile Porsiyonu Kapasitesi",
          summary:
            "7.3 L sepetin bütün tavuğu veya 1.4 kg patatesi tek seferde pişirmesi aileler için belirleyici.",
          sourceIds: ["src-1", "src-2"],
        },
        {
          title: "Ön Isıtmasız Hızlı Pişirme ve Sıcak Tutma",
          summary:
            "Fırından 1,5 kat hızlı servis ve 30 dk sıcak tutma modu günlük kullanımda öne çıkıyor.",
          sourceIds: ["src-2", "src-3"],
        },
      ],
      complaints: [
        {
          title: "Tezgâh Alanı ve Boyut Belirsizliği",
          summary:
            "Ürünün beklentiden büyük ve ağır gelmesi küçük mutfak tezgâhlarında yerleşim sürprizi yaratıyor.",
          sourceIds: ["src-1", "src-3"],
        },
        {
          title: "Sepet Izgarasında Temizlik Hassasiyeti",
          summary:
            "Yağlı yemek sonrası alt telin elde yıkanması ve sert süngerle çizilme riski sık dile getiriliyor.",
          sourceIds: ["src-2", "src-3"],
        },
        {
          title: "Kısa Güç Kablosu Uzunluğu",
          summary:
            "80 cm kablonun prizden uzak tezgâhlarda ek yerleşim planı gerektirdiği belirtiliyor.",
          sourceIds: ["src-1", "src-2"],
        },
      ],
      topQuestions: [
        {
          question:
            "Sepet ve yağ toplama haznesi bulaşık makinesinde güvenle yıkanabilir mi?",
          sourceIds: ["src-1", "src-3"],
        },
        {
          question:
            "HD9650/90 modelinde akıllı telefon uygulaması (Wi-Fi) desteği var mı?",
          sourceIds: ["src-1", "src-2"],
        },
        {
          question:
            "Tezgâhta ne kadar yer kaplar? Standart mutfak dolabı altına sığar mı?",
          sourceIds: ["src-2", "src-3"],
        },
        {
          question:
            "Tek seferde kaç kişilik yemek veya kaç kg patates pişirir?",
          sourceIds: ["src-1"],
        },
      ],
    },
    priorityActions: [
      {
        rank: 1,
        category: "İçerik Eksiği",
        title: "Gerçek porsiyon ve tezgâh ölçülerini ilk görselde netleştirin",
        rationale:
          "43 × 32 × 31 cm ölçülerinin ve 4–5 kişilik kapasitenin ilk görselde görünmesi boyut kaynaklı iadeleri düşürür.",
        sourceIds: ["src-1", "src-2", "src-3"],
      },
      {
        rank: 2,
        category: "Fiyat Konumu",
        title: "Fiyat avantajınızı hızlı teslimat ve garantiyle koruyun",
        rationale:
          "7.499 ₺ ile medyanın altındasınız; Amazon TR (6.890 ₺) farkına karşı fiyat kırmadan aynı gün kargoyu öne çıkarın.",
        sourceIds: ["src-1", "src-2", "src-4"],
      },
      {
        rank: 3,
        category: "Güven Sinyali",
        title: "Wi-Fi farkını ve bulaşık makinesi uyumunu SSS'ye sabitleyin",
        rationale:
          "HD9650/90'ın dijital dokunmatik (Wi-Fi'sız) olduğunu ve QuickClean sepetin makineye girdiğini netleştirin.",
        sourceIds: ["src-1", "src-2", "src-3"],
      },
    ],
    salesCopy: {
      optimizedTitle:
        "Philips Premium Airfryer XXL HD9650/90 — 7.3 L (1.4 kg) Aile Boyu, Fat Removal Teknolojili Sıcak Hava Fritözü",
      titleRationale:
        "Model kodu (HD9650/90), litre/kg kapasite netliği ve en çok övülen Fat Removal özelliği başlıkta birleştirildi.",
      shortDescription:
        "4–5 kişilik sofralar için tasarlanan Philips Premium Airfryer XXL HD9650/90, 7.3 litrelik geniş sepeti ve Fat Removal teknolojisiyle fazla yağı süzerek dışı çıtır, içi sulu sonuçlar verir. Ön ısıtma gerektirmeden fırından 1,5 kat hızlı pişirir; QuickClean çıkarılabilir parçaları bulaşık makinesinde kolayca temizlenir.",
      bulletHighlights: [
        "7.3 L / 1.4 kg XXL kapasite: Tek seferde bütün tavuk veya 5 porsiyon patates.",
        "Fat Removal Teknolojisi: Fazla yağı alt haznede toplayarak daha hafif sonuç sunar.",
        "Şeffaf tezgâh ölçüleri: 43,3 × 32,1 × 31,5 cm (kablo uzunluğu: 0,8 m).",
        "QuickClean yapışmaz sepet: Çıkarılabilir tüm parçalar bulaşık makinesinde yıkanabilir.",
      ],
      descriptionRationale:
        "Övülen pişirme performansı ile şikâyet edilen boyut, temizlik ve kablo belirsizliklerini tek metinde şeffafça dengeler.",
      topFaqQuestion:
        "Sepet ve yağ haznesi bulaşık makinesinde yıkanabilir mi? Bu modelde Wi-Fi var mı?",
      topFaqAnswer:
        "Evet, çıkarılabilir QuickClean yapışmaz sepet ve yağ toplama haznesi bulaşık makinesinde güvenle yıkanabilir; kaplama ömrü için elde yıkarken yumuşak sünger önerilir. HD9650/90 modeli 5 ön ayarlı dijital dokunmatik panele sahiptir ve Wi-Fi bağlantısı gerektirmez.",
      faqRationale:
        "En yüksek tekrar sıklığına sahip iki satın alma sorusu tek net cevapta birleştirilerek iade riski azaltıldı.",
    },
    media: {
      imageStatus: "ready",
      usageImageUrl: "/demo/airfryer-usage.jpg",
      imageRationale:
        "Tezgâh boyutu ve aile boyu sepet hacmi belirsizliğini gerçekçi mutfak tezgâhı ölçeğinde gidermek için kurgulandı.",
      videoStatus: "ready",
      videoProgress: 100,
      videoUrl: "/demo/airfryer-sales.mp4",
      rawVideoUrl: "/demo/airfryer-raw.mp4",
      videoCoverUrl: "/demo/airfryer-usage.jpg",
      videoDurationSec: 6,
      voiceoverUrl: null,
      videoRationale:
        "Ürünün fiziksel formunu ve dijital panelini koruyarak mutfak tezgâhındaki ölçeğini 6 saniyede gösterir.",
    },
    sources: [
      {
        id: "src-1",
        siteName: "Hepsiburada",
        url: "https://www.hepsiburada.com/philips-premium-airfryer-xxl-hd9650-90-fritoz-p-HBV00000D5K8M",
        dataType: "product",
        fetchedAt: createdAt,
      },
      {
        id: "src-2",
        siteName: "Trendyol",
        url: "https://www.trendyol.com/philips/hd9650-90-airfryer-xxl-p-36954122",
        dataType: "reviews",
        fetchedAt: createdAt,
      },
      {
        id: "src-3",
        siteName: "Amazon TR",
        url: "https://www.amazon.com.tr/dp/B07D5Q6W6Y",
        dataType: "qa",
        fetchedAt: createdAt,
      },
      {
        id: "src-4",
        siteName: "MediaMarkt",
        url: "https://www.mediamarkt.com.tr/tr/product/_philips-hd9650-90-airfryer-xxl-1215490.html",
        dataType: "price_stock",
        fetchedAt: createdAt,
      },
      {
        id: "src-5",
        siteName: "Vatan Bilgisayar",
        url: "https://www.vatanbilgisayar.com/philips-hd9650-90-airfryer-xxl.html",
        dataType: "price_stock",
        fetchedAt: createdAt,
      },
      {
        id: "src-6",
        siteName: "Teknosa",
        url: "https://www.teknosa.com/philips-hd9650-90-airfryer-xxl-p-120084912",
        dataType: "price_stock",
        fetchedAt: createdAt,
      },
    ],
  };
}
