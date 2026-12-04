import { BUILTIN_PACKS } from '../packs/builtinPacks';
import type { ParamValue, VisualPack } from '../types/viewwave';

const STORAGE_KEY = 'view-wave:custom-packs:v1';
const PARAM_OVERRIDES_KEY = 'view-wave:pack-params:v1';

export function loadSavedCustomPacks(): VisualPack[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is VisualPack => isValidPackShape(item));
  } catch {
    return [];
  }
}

export function saveCustomPacks(packs: VisualPack[]): void {
  try {
    const customOnly = packs.filter((p) => !p.builtIn);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(customOnly));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function loadParamOverrides(): Record<string, Record<string, ParamValue>> {
  try {
    const raw = localStorage.getItem(PARAM_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, Record<string, ParamValue>>)
      : {};
  } catch {
    return {};
  }
}

export function saveParamOverrides(overrides: Record<string, Record<string, ParamValue>>): void {
  try {
    localStorage.setItem(PARAM_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore quota errors
  }
}

export function loadAllPacks(): VisualPack[] {
  const overrides = loadParamOverrides();
  const custom = loadSavedCustomPacks();

  const mergedBuiltins = BUILTIN_PACKS.map((pack) => ({
    ...pack,
    paramValues: {
      ...pack.paramValues,
      ...(overrides[pack.id] ?? {}),
    },
  }));

  const mergedCustom = custom.map((pack) => ({
    ...pack,
    builtIn: false,
    paramValues: {
      ...pack.paramValues,
      ...(overrides[pack.id] ?? {}),
    },
  }));

  return [...mergedBuiltins, ...mergedCustom];
}

export function isValidPackShape(value: unknown): value is VisualPack {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    typeof obj.name !== 'string' ||
    (obj.mode !== '2d' && obj.mode !== '3d') ||
    (obj.kind !== 'shader-2d' && obj.kind !== 'scene-3d')
  ) {
    return false;
  }
  if (obj.kind === 'shader-2d' && typeof obj.fragmentShader !== 'string') {
    return false;
  }
  if (!Array.isArray(obj.paramsSchema) || !obj.paramValues || typeof obj.paramValues !== 'object') {
    return false;
  }
  return true;
}

export function exportPackJson(pack: VisualPack): string {
  const payload: VisualPack = {
    ...pack,
    builtIn: false,
    updatedAt: new Date().toISOString(),
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportedPackJson(rawJson: string): VisualPack {
  const parsed = JSON.parse(rawJson) as unknown;
  if (!isValidPackShape(parsed)) {
    throw new Error('Invalid View Wave pack file format.');
  }
  const now = new Date().toISOString();
  return {
    ...parsed,
    id: `pack-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    builtIn: false,
    createdAt: parsed.createdAt || now,
    updatedAt: now,
  };
}
