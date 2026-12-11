import { reactive } from "vue";
import { defaultOutputDir, storeRead, storeWrite } from "./bridge";
import { nowIso, uid } from "./format";
import type { AppSettings, GradientScheme, OperationRecord } from "./types";

const HISTORY_FILE = "history.json";
const SETTINGS_FILE = "settings.json";
const GRADIENTS_FILE = "gradients.json";

const HISTORY_LIMIT = 10;

interface StoreState {
  ready: boolean;
  settings: AppSettings;
  systemDefaultDir: string;
  history: OperationRecord[];
  gradients: GradientScheme[];
  /** 记录读写失败时用于界面上的非阻塞提示 */
  warning: string;
}

export const store = reactive<StoreState>({
  ready: false,
  settings: { outputDir: null },
  systemDefaultDir: "",
  history: [],
  gradients: [],
  warning: "",
});

function safeParse<T>(raw: string, fallback: T): T {
  if (!raw || !raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

export async function initStore(): Promise<void> {
  const [rawSettings, rawHistory, rawGradients, sysDir] = await Promise.all([
    storeRead(SETTINGS_FILE).catch(() => ""),
    storeRead(HISTORY_FILE).catch(() => ""),
    storeRead(GRADIENTS_FILE).catch(() => ""),
    defaultOutputDir().catch(() => ""),
  ]);

  const settings = safeParse<AppSettings>(rawSettings, { outputDir: null });
  store.settings = {
    outputDir: typeof settings.outputDir === "string" && settings.outputDir ? settings.outputDir : null,
  };
  store.history = safeParse<OperationRecord[]>(rawHistory, [])
    .filter((item) => item && typeof item.id === "string")
    .slice(0, HISTORY_LIMIT);
  store.gradients = safeParse<GradientScheme[]>(rawGradients, []).filter(
    (item) => item && Array.isArray(item.stops),
  );
  store.systemDefaultDir = sysDir;
  store.ready = true;
}

/** 当前生效的输出目录：自定义优先，否则系统默认 */
export function effectiveOutputDir(): string {
  return store.settings.outputDir || store.systemDefaultDir || "";
}

export async function persistSettings(): Promise<{ ok: boolean; error?: unknown }> {
  try {
    await storeWrite(SETTINGS_FILE, JSON.stringify(store.settings, null, 2));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

export async function setOutputDir(dir: string | null): Promise<{ ok: boolean; error?: unknown }> {
  store.settings.outputDir = dir;
  return persistSettings();
}

export async function addRecord(input: {
  type: string;
  source: string;
  output: string;
  status: "success" | "failed";
  message: string;
}): Promise<void> {
  const record: OperationRecord = {
    id: uid("rec"),
    type: input.type,
    source: input.source,
    output: input.output,
    timestamp: nowIso(),
    status: input.status,
    message: input.message,
  };
  store.history = [record, ...store.history].slice(0, HISTORY_LIMIT);
  try {
    await storeWrite(HISTORY_FILE, JSON.stringify(store.history, null, 2));
    store.warning = "";
  } catch (error) {
    store.warning = "转换记录保存失败，本次结果不受影响，但历史可能不会保留。";
    void error;
  }
}

export async function clearHistory(): Promise<{ ok: boolean; error?: unknown }> {
  store.history = [];
  try {
    await storeWrite(HISTORY_FILE, JSON.stringify([], null, 2));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

export async function persistGradients(): Promise<{ ok: boolean; error?: unknown }> {
  try {
    await storeWrite(GRADIENTS_FILE, JSON.stringify(store.gradients, null, 2));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

export function gradientNameExists(name: string, excludeId?: string): boolean {
  const target = name.trim();
  return store.gradients.some(
    (item) => item.id !== excludeId && item.name.trim().toLowerCase() === target.toLowerCase(),
  );
}

export function addGradient(scheme: Omit<GradientScheme, "id" | "createdAt">): GradientScheme {
  const created: GradientScheme = { ...scheme, id: uid("grad"), createdAt: nowIso() };
  store.gradients = [created, ...store.gradients];
  return created;
}

export function removeGradient(id: string): void {
  store.gradients = store.gradients.filter((item) => item.id !== id);
}
