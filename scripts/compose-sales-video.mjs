/**
 * bakbence — Hızlı Dönüşüm Videosu Compositor (1280x720, 30 FPS, ~1.5-2.5 sn render)
 * Fal.ai ham ürün videosunu sol %56 alana (20px yuvarlatılmış maske) yerleştirir,
 * sağ %44 stüdyo panelinde en çok övülen 3 müşteri özelliğini sıralı fade-in ile bindirir.
 *
 * CLI Kullanımı:
 *   node scripts/compose-sales-video.mjs --input public/demo/airfryer-raw.mp4 --output public/demo/airfryer-sales.mp4 --data data.json
 * Programatik Kullanım (Backend):
 *   import { composeSalesVideo } from "../scripts/compose-sales-video.mjs";
 *   await composeSalesVideo({ rawVideoPath, outputPath, product, features });
 */

import fs from "fs";
import os from "os";
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { Resvg } from "@resvg/resvg-js";
import ffmpegPath from "ffmpeg-static";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

function escapeXml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(text, maxCharsPerLine, maxLines = 2) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length + 3) {
    lines[maxLines - 1] = lines[maxLines - 1].replace(/[.,;:]?$/, "…");
  }
  return lines;
}

function getFontFiles() {
  const fontsDir = path.join(ROOT_DIR, "public", "fonts");
  return ["Sans-Regular.ttf", "Sans-SemiBold.ttf", "Sans-Bold.ttf"]
    .map((f) => path.join(fontsDir, f))
    .filter((p) => fs.existsSync(p));
}

function renderSvgToPng(svgString, outPath) {
  const resvg = new Resvg(svgString, {
    font: {
      fontFiles: getFontFiles(),
      loadSystemFonts: false,
      defaultFontFamily: "Segoe UI",
    },
    fitTo: { mode: "width", value: 1280 },
  });
  const png = resvg.render().asPng();
  fs.writeFileSync(outPath, png);
}

function loadEmbeddedLogoGroup() {
  const svgPath = path.join(ROOT_DIR, "public", "bakbence-logo.svg");
  if (!fs.existsSync(svgPath)) return "";
  const raw = fs.readFileSync(svgPath, "utf8");
  const mEyeglass = raw.match(/<clipPath id="bb-eyeglasses-clip"[^>]*><path d="([^"]+)"/);
  const mB1 = raw.match(/<clipPath id="wordmark-b-first-clip"[^>]*><path d="([^"]+)"/);
  const mA = raw.match(/<path id="wordmark-a" d="([^"]+)"/);
  const mK = raw.match(/<path id="wordmark-k" d="([^"]+)"/);
  const mB2 = raw.match(/<clipPath id="wordmark-b-second-clip"[^>]*><path d="([^"]+)"/);
  const mE1 = raw.match(/<path id="wordmark-e-first" d="([^"]+)"/);
  const mN = raw.match(/<path id="wordmark-n" d="([^"]+)"/);
  const mC = raw.match(/<path id="wordmark-c" d="([^"]+)"/);
  const mE2 = raw.match(/<path id="wordmark-e-last" d="([^"]+)"/);
  if (!mEyeglass || !mB1 || !mA || !mK || !mB2 || !mE1 || !mN || !mC || !mE2) {
    return "";
  }
  return `
    <g transform="translate(1124, 654) scale(0.072) translate(-232, -185)">
      <path d="${mEyeglass[1]}" fill="#5B21B6" fill-rule="evenodd"/>
      <path d="${mB1[1]}" fill="#450AAC" fill-rule="evenodd"/>
      <path d="${mA[1]}" fill="#121924" fill-rule="evenodd"/>
      <path d="${mK[1]}" fill="#121924" fill-rule="evenodd"/>
      <path d="${mB2[1]}" fill="#6B1DFF" fill-rule="evenodd"/>
      <path d="${mE1[1]}" fill="#121924" fill-rule="evenodd"/>
      <path d="${mN[1]}" fill="#121924" fill-rule="evenodd"/>
      <path d="${mC[1]}" fill="#121924" fill-rule="evenodd"/>
      <path d="${mE2[1]}" fill="#121924" fill-rule="evenodd"/>
    </g>
  `;
}

function buildBaseFrameSvg(product) {
  const brandMeta = escapeXml(
    [product.brand, product.variantLock].filter(Boolean).join(" · ").toUpperCase()
  );
  const nameLines = wrapText(product.name || "Ürün Satış Kiti", 28, 2);
  const priceTag = product.priceLabel ? escapeXml(product.priceLabel) : "";
  const logoGroup = loadEmbeddedLogoGroup();

  // Sol video penceresi: x=24, y=24, w=696, h=672, rx=20 (even-odd kesim ile şeffaf pencere!)
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
  <path
    d="M0 0 H1280 V720 H0 Z M44 24 H700 A20 20 0 0 1 720 44 V676 A20 20 0 0 1 700 696 H44 A20 20 0 0 1 24 676 V44 A20 20 0 0 1 44 24 Z"
    fill="#FFFFFF"
    fill-rule="evenodd"
  />
  <!-- İnce video çerçevesi saç çizgisi -->
  <rect x="24" y="24" width="696" height="672" rx="20" fill="none" stroke="rgba(17,24,39,0.08)" stroke-width="1.5"/>

  <!-- Sağ Panel Üst: Marka & Varyant + Ürün Adı -->
  <text x="760" y="64" font-family="Segoe UI" font-size="13" font-weight="600" letter-spacing="1.2" fill="#6E6E73">${brandMeta}</text>
  ${nameLines
    .map(
      (line, idx) =>
        `<text x="760" y="${102 + idx * 34}" font-family="Segoe UI" font-size="27" font-weight="700" fill="#111827">${escapeXml(line)}</text>`
    )
    .join("\n  ")}
  ${
    priceTag
      ? `<rect x="760" y="${116 + (nameLines.length - 1) * 34}" width="118" height="30" rx="7" fill="#F6F3FF"/>
         <text x="819" y="${136 + (nameLines.length - 1) * 34}" text-anchor="middle" font-family="Segoe UI" font-size="15" font-weight="700" fill="#5B21B6">${priceTag}</text>`
      : ""
  }

  <line x1="760" y1="194" x2="1244" y2="194" stroke="rgba(17,24,39,0.08)" stroke-width="1"/>

  <!-- Alt Şerit: İnce Ayırıcı + Güven Metni + Gerçek bakbence SVG izi -->
  <line x1="760" y1="636" x2="1244" y2="636" stroke="rgba(17,24,39,0.08)" stroke-width="1"/>
  <text x="760" y="672" font-family="Segoe UI" font-size="13" font-weight="500" fill="#86868B">Gerçek kullanıcı deneyimlerinden derlendi</text>
  ${logoGroup}
</svg>`;
}

function buildFeatureCardSvg(feature, index) {
  const yBase = 228 + index * 134;
  const num = `0${index + 1}`;
  const titleLines = wrapText(feature.title || "", 34, 1);
  const summaryLines = wrapText(feature.summary || "", 48, 2);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
  <rect x="760" y="${yBase}" width="484" height="114" rx="14" fill="#F8F8FA" stroke="rgba(17,24,39,0.07)" stroke-width="1"/>
  <text x="782" y="${yBase + 40}" font-family="Segoe UI" font-size="22" font-weight="700" fill="rgba(17,24,39,0.2)">${num}</text>
  <text x="826" y="${yBase + 38}" font-family="Segoe UI" font-size="17" font-weight="700" fill="#111827">${escapeXml(titleLines[0] || "")}</text>
  ${summaryLines
    .map(
      (line, idx) =>
        `<text x="826" y="${yBase + 66 + idx * 21}" font-family="Segoe UI" font-size="13.5" font-weight="400" fill="#4B5563">${escapeXml(line)}</text>`
    )
    .join("\n  ")}
</svg>`;
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const bin = ffmpegPath || "ffmpeg";
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stderr);
      else reject(new Error(`FFmpeg exited ${code}: ${stderr.slice(-400)}`));
    });
  });
}

async function resolveInputVideo(rawVideoPath, tmpDir) {
  if (/^https?:\/\//i.test(rawVideoPath)) {
    const localCopy = path.join(tmpDir, "input.mp4");
    const res = await fetch(rawVideoPath);
    if (!res.ok) throw new Error(`Ham video indirilemedi: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(localCopy, buf);
    return localCopy;
  }
  return path.resolve(rawVideoPath);
}

/**
 * Ana Compositor Fonksiyonu
 */
export async function composeSalesVideo({
  rawVideoPath,
  outputPath,
  product,
  features = [],
}) {
  if (!rawVideoPath || !outputPath) {
    throw new Error("rawVideoPath ve outputPath zorunludur.");
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bakbence-vid-"));
  try {
    const localVideo = await resolveInputVideo(rawVideoPath, tmpDir);
    const topFeatures = features.slice(0, 3);

    const basePng = path.join(tmpDir, "base.png");
    renderSvgToPng(buildBaseFrameSvg(product), basePng);

    const featurePngs = topFeatures.map((f, idx) => {
      const p = path.join(tmpDir, `feat-${idx}.png`);
      renderSvgToPng(buildFeatureCardSvg(f, idx), p);
      return p;
    });

    const outDir = path.dirname(path.resolve(outputPath));
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

    const inputs = ["-y", "-i", localVideo, "-loop", "1", "-i", basePng];
    for (const fp of featurePngs) {
      inputs.push("-loop", "1", "-i", fp);
    }

    const delays = [0.35, 1.15, 1.95];
    const filterParts = [
      "color=c=white:s=1280x720:r=30[bg]",
      "[0:v]fps=30,scale=696:672:force_original_aspect_ratio=increase,crop=696:672,setsar=1[vid]",
      "[bg][vid]overlay=24:24:shortest=1[stage0]",
      "[stage0][1:v]overlay=0:0:shortest=1[stage1]",
    ];

    let lastLabel = "stage1";
    featurePngs.forEach((_, idx) => {
      const inputIdx = idx + 2;
      const fadedLabel = `f${idx}`;
      const nextLabel = `stage${idx + 2}`;
      const startSec = delays[idx] ?? 0.35 + idx * 0.8;
      filterParts.push(
        `[${inputIdx}:v]format=rgba,fade=t=in:st=${startSec}:d=0.45:alpha=1[${fadedLabel}]`
      );
      filterParts.push(
        `[${lastLabel}][${fadedLabel}]overlay=0:0:shortest=1[${nextLabel}]`
      );
      lastLabel = nextLabel;
    });

    const ffmpegArgs = [
      ...inputs,
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      `[${lastLabel}]`,
      "-map",
      "0:a?",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "20",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      "-shortest",
      path.resolve(outputPath),
    ];

    const t0 = Date.now();
    await runFfmpeg(ffmpegArgs);
    const elapsedMs = Date.now() - t0;
    const stats = fs.statSync(path.resolve(outputPath));

    return {
      outputPath: path.resolve(outputPath),
      bytes: stats.size,
      elapsedMs,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// CLI Çalıştırma Desteği
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const idx = args.indexOf(flag);
    return idx !== -1 ? args[idx + 1] : null;
  };

  const input = getArg("--input");
  const output = getArg("--output");
  const dataFile = getArg("--data");

  if (!input || !output || !dataFile) {
    console.error(
      "Kullanım: node scripts/compose-sales-video.mjs --input <raw.mp4> --output <sales.mp4> --data <data.json>"
    );
    process.exit(1);
  }

  const parsed = JSON.parse(fs.readFileSync(path.resolve(dataFile), "utf8"));
  composeSalesVideo({
    rawVideoPath: input,
    outputPath: output,
    product: parsed.product,
    features: parsed.features,
  })
    .then((res) => {
      console.log(
        `[bakbence:video] Hazır: ${res.outputPath} (${(res.bytes / 1024).toFixed(1)} KB, ${res.elapsedMs} ms)`
      );
    })
    .catch((err) => {
      console.error("[bakbence:video] Hata:", err);
      process.exit(1);
    });
}
