import fs from "fs";
import path from "path";
import { EventEmitter } from "events";
import type {
  SalesKitData,
  StreamEventPayload,
  StreamEventType,
} from "@/types/sales-kit";
import { DEMO_SAMPLE_KIT_ID, getSampleSalesKit } from "@/lib/sample-kit";

const DATA_DIR = path.join(process.cwd(), ".data", "kits");

declare global {
  var __bakbenceEventBus: EventEmitter | undefined;
  var __bakbenceKitCache: Map<string, SalesKitData> | undefined;
}

function getEventBus(): EventEmitter {
  if (!globalThis.__bakbenceEventBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(100);
    globalThis.__bakbenceEventBus = emitter;
  }
  return globalThis.__bakbenceEventBus;
}

function getMemoryCache(): Map<string, SalesKitData> {
  if (!globalThis.__bakbenceKitCache) {
    globalThis.__bakbenceKitCache = new Map<string, SalesKitData>();
  }
  return globalThis.__bakbenceKitCache;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "");
}

function getKitFilePath(id: string): string {
  return path.join(DATA_DIR, `${sanitizeId(id)}.json`);
}

export function saveKit(kit: SalesKitData): void {
  const safeId = sanitizeId(kit.id);
  getMemoryCache().set(safeId, kit);
  try {
    ensureDataDir();
    fs.writeFileSync(getKitFilePath(safeId), JSON.stringify(kit, null, 2), "utf-8");
  } catch (err) {
    console.error("[bakbence:store] Failed to persist kit:", err);
  }
}

export function getKit(id: string): SalesKitData | null {
  const safeId = sanitizeId(id);
  if (!safeId) return null;

  if (safeId === DEMO_SAMPLE_KIT_ID) {
    const cachedSample = getMemoryCache().get(safeId);
    if (cachedSample) return cachedSample;
    const sample = getSampleSalesKit();
    saveKit(sample);
    return sample;
  }

  const cached = getMemoryCache().get(safeId);
  if (cached) return cached;

  try {
    const filePath = getKitFilePath(safeId);
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw) as SalesKitData;
      getMemoryCache().set(safeId, parsed);
      return parsed;
    }
  } catch (err) {
    console.error("[bakbence:store] Failed to read kit:", err);
  }
  return null;
}

export function updateKit(
  id: string,
  updater: (current: SalesKitData) => SalesKitData,
  eventType?: StreamEventType,
  message?: string
): SalesKitData | null {
  const current = getKit(id);
  if (!current) return null;
  const updated = updater(structuredClone(current));
  saveKit(updated);

  if (eventType) {
    emitKitEvent(id, {
      type: eventType,
      stage: updated.status,
      kit: updated,
      message,
      timestamp: new Date().toISOString(),
    });
  }
  return updated;
}

export function emitKitEvent(id: string, payload: StreamEventPayload): void {
  const bus = getEventBus();
  bus.emit(`kit:${sanitizeId(id)}`, payload);
}

export function subscribeToKit(
  id: string,
  listener: (payload: StreamEventPayload) => void
): () => void {
  const bus = getEventBus();
  const channel = `kit:${sanitizeId(id)}`;
  bus.on(channel, listener);
  return () => {
    bus.off(channel, listener);
  };
}
