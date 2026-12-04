import {
  boardTypeValues,
  boardValues,
  defaultSettings,
  edgeValues,
  fixingValues,
  hangerValues,
  isOneOf,
  kindValues,
  layerValues,
  makeId,
  makeInput,
  modeValues,
  mountKeys,
  openingTypeValues,
  profileLengthValues,
  sectionValues,
  settingKeys,
  steelValues,
  stepValues,
  studLengthValues,
  supportValues,
  widthModeValues,
  type Input,
  type Mount,
  type MountKey,
  type OpeningInput,
  type Settings
} from './model.js';

export const STORAGE_KEY = 'gkl-project-v1';
export const BACKUP_KEY = 'gkl-project-v1:backup';

export interface ProjectState {
  items: Input[];
  active: string;
  settings: Settings;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type LoadStatus = 'empty' | 'ok' | 'recovered' | 'corrupted' | 'unavailable' | 'conflict';
export type SaveStatus = 'saved' | 'paused' | 'unavailable' | 'backup-failed';
export type RecheckStatus = 'unavailable' | 'synced' | 'conflict' | 'recovered' | 'corrupted' | 'save-failed';

export interface LoadResult {
  state: ProjectState;
  status: LoadStatus;
  raw?: string;
  issues: string[];
  skippedItems: number;
  repairedFields: number;
}

export interface SaveResult {
  ok: boolean;
  status: SaveStatus;
  message: string;
  backedUp?: boolean;
}

export interface RecheckResult {
  ok: boolean;
  status: RecheckStatus;
  message: string;
}

export interface ProjectStore {
  readonly state: ProjectState;
  readonly loadStatus: LoadStatus;
  readonly protectedRaw: string | undefined;
  readonly pendingState: ProjectState | undefined;
  readonly issues: readonly string[];
  readonly skippedItems: number;
  readonly repairedFields: number;
  readonly autosavePaused: boolean;
  readonly statusMessage: string;
  save(): SaveResult;
  recheckStorage(): RecheckResult;
  loadFromStorage(): boolean;
  saveWithBackup(): SaveResult;
  overwriteWithoutBackup(): SaveResult;
}

export const STATUS_SAVED = 'Замеры сохраняются на устройстве';
export const STATUS_UNAVAILABLE = 'Не удалось прочитать хранилище браузера. Автосохранение приостановлено, чтобы не перезаписать возможные данные.';
export const STATUS_SAVE_FAILED = 'Не удалось сохранить замеры в браузере. Изменения доступны только до закрытия страницы.';
export const STATUS_PAUSED_RECOVERED = 'Автосохранение приостановлено: исходная повреждённая запись сохранена в браузере без изменений.';
export const STATUS_PAUSED_CORRUPTED = 'Автосохранение приостановлено: сохранённые данные повреждены и не перезаписаны.';
export const STATUS_PAUSED_CONFLICT = 'В хранилище найден ранее сохранённый проект. Выберите, загрузить его или сохранить текущий.';
export const STATUS_PAUSED_UNAVAILABLE_EDIT = 'Изменения не сохраняются автоматически: хранилище не прочитано. Проверьте доступ к хранилищу.';
export const STATUS_PAUSED_EDIT = 'Изменения не перезаписывают сохранённую запись. Сохраните проект вручную, чтобы возобновить автосохранение.';
export const STATUS_BACKUP_FAILED = 'Не удалось создать резервную копию исходной записи. Исходные данные в браузере не изменены; скопируйте их вручную.';
export const STATUS_SAVE_AFTER_BACKUP_FAILED = 'Резервная копия создана, но не удалось сохранить текущий проект в браузере.';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function defaultState(): ProjectState {
  const first = makeInput('lining');
  return { items: [first], active: first.id, settings: { ...defaultSettings } };
}

function resolveStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit === null) return null;
  if (explicit !== undefined) return explicit;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function normalizeSettings(raw: unknown, issues: string[]): { settings: Settings; repaired: number } {
  const settings: Settings = { ...defaultSettings };
  if (raw === undefined) return { settings, repaired: 0 };
  if (!isRecord(raw)) {
    issues.push('Настройки упаковок повреждены и восстановлены по умолчанию.');
    return { settings, repaired: 1 };
  }
  let repaired = 0;
  for (const key of settingKeys) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value === 'string') settings[key] = value;
    else repaired++;
  }
  if (repaired > 0) {
    issues.push('Некорректные значения в настройках упаковок заменены значениями по умолчанию.');
  }
  return { settings, repaired };
}

function normalizeItem(raw: unknown, seenIds: Set<string>): { item: Input; repaired: number } | null {
  if (!isRecord(raw) || !isOneOf(raw.kind, kindValues)) return null;
  const base = makeInput(raw.kind);
  let repaired = 0;

  const pickEnum = <const T extends readonly unknown[]>(value: unknown, allowed: T, fallback: T[number]): T[number] => {
    if (isOneOf(value, allowed)) return value;
    repaired++;
    return fallback;
  };
  const pickOptionalEnum = <const T extends readonly unknown[]>(value: unknown, allowed: T, fallback: T[number]): T[number] => {
    if (value === undefined) return fallback;
    if (isOneOf(value, allowed)) return value;
    repaired++;
    return fallback;
  };
  const pickString = (value: unknown, fallback: string): string => {
    if (typeof value === 'string') return value;
    repaired++;
    return fallback;
  };
  const pickOptionalString = (value: unknown, fallback: string): string => {
    if (value === undefined) return fallback;
    if (typeof value === 'string') return value;
    repaired++;
    return fallback;
  };

  let id: string;
  if (typeof raw.id === 'string' && raw.id.trim().length > 0 && !seenIds.has(raw.id)) {
    id = raw.id;
  } else {
    repaired++;
    id = makeId();
    while (seenIds.has(id)) id = makeId();
  }
  seenIds.add(id);

  const mounts = {} as Record<MountKey, Mount>;
  if (!isRecord(raw.mounts)) {
    repaired++;
    for (const key of mountKeys) mounts[key] = { ...base.mounts[key] };
  } else {
    for (const key of mountKeys) {
      const rawMount = raw.mounts[key];
      if (!isRecord(rawMount)) {
        repaired++;
        mounts[key] = { ...base.mounts[key] };
      } else {
        mounts[key] = {
          support: pickEnum(rawMount.support, supportValues, base.mounts[key].support),
          fixing: pickEnum(rawMount.fixing, fixingValues, base.mounts[key].fixing)
        };
      }
    }
  }

  const openings: OpeningInput[] = [];
  if (!Array.isArray(raw.openings)) {
    repaired++;
  } else {
    for (const entry of raw.openings) {
      if (!isRecord(entry)) {
        repaired++;
        continue;
      }
      const returns = typeof entry.returns === 'boolean' ? entry.returns : (repaired++, false);
      openings.push({
        type: pickEnum(entry.type, openingTypeValues, 'door'),
        x: pickString(entry.x, ''),
        bottom: pickString(entry.bottom, ''),
        width: pickString(entry.width, ''),
        height: pickString(entry.height, ''),
        weight: pickString(entry.weight, ''),
        returns
      });
    }
  }

  const item: Input = {
    id,
    name: pickString(raw.name, base.name),
    kind: raw.kind,
    mode: pickEnum(raw.mode, modeValues, base.mode),
    widthMode: pickEnum(raw.widthMode, widthModeValues, base.widthMode),
    length: pickString(raw.length, base.length),
    height: pickString(raw.height, base.height),
    width: pickString(raw.width, base.width),
    area: pickString(raw.area, base.area),
    layers: pickEnum(raw.layers, layerValues, 1),
    board: pickEnum(raw.board, boardValues, 2500),
    guide: pickEnum(raw.guide, profileLengthValues, 3000),
    stud: pickEnum(raw.stud, studLengthValues, 3000),
    ceilingStock: pickEnum(raw.ceilingStock, profileLengthValues, 3000),
    section: pickEnum(raw.section, sectionValues, 75),
    step: pickEnum(raw.step, stepValues, 600),
    steel: pickOptionalEnum(raw.steel, steelValues, 0.6),
    boardType: pickOptionalEnum(raw.boardType, boardTypeValues, 'standard'),
    hanger: pickOptionalEnum(raw.hanger, hangerValues, 'auto'),
    perimeter: pickOptionalString(raw.perimeter, ''),
    left: pickEnum(raw.left, edgeValues, 'wall'),
    right: pickEnum(raw.right, edgeValues, 'wall'),
    openings,
    mounts,
    slab: pickEnum(raw.slab, supportValues, base.slab),
    drop: pickString(raw.drop, base.drop),
    extra: pickString(raw.extra, base.extra),
    topLength: pickString(raw.topLength, base.topLength),
    topMin: pickString(raw.topMin, base.topMin),
    topMax: pickString(raw.topMax, base.topMax)
  };

  return { item, repaired };
}

export function parseProjectPayload(raw: string): LoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      state: defaultState(),
      status: 'corrupted',
      raw,
      issues: ['Сохранённая запись не является корректным JSON.'],
      skippedItems: 0,
      repairedFields: 0
    };
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.items)) {
    return {
      state: defaultState(),
      status: 'corrupted',
      raw,
      issues: ['Структура сохранённого проекта повреждена: отсутствует список конструкций.'],
      skippedItems: 0,
      repairedFields: 0
    };
  }

  const issues: string[] = [];
  const { settings, repaired: settingsRepaired } = normalizeSettings(parsed.settings, issues);
  let repairedFields = settingsRepaired;
  let skippedItems = 0;
  let itemFieldsRepaired = 0;
  const seenIds = new Set<string>();
  const items: Input[] = [];

  for (const entry of parsed.items) {
    const normalized = normalizeItem(entry, seenIds);
    if (!normalized) {
      skippedItems++;
    } else {
      items.push(normalized.item);
      itemFieldsRepaired += normalized.repaired;
    }
  }
  repairedFields += itemFieldsRepaired;

  if (parsed.items.length > 0 && items.length === 0) {
    return {
      state: defaultState(),
      status: 'corrupted',
      raw,
      issues: ['Ни одну из сохранённых конструкций не удалось прочитать: все записи повреждены.'],
      skippedItems,
      repairedFields
    };
  }

  let active = '';
  if (items.length > 0) {
    active = typeof parsed.active === 'string' && items.some(item => item.id === parsed.active)
      ? parsed.active
      : items[0].id;
  }

  if (skippedItems > 0) {
    issues.unshift('Пропущено повреждённых конструкций: ' + skippedItems + '.');
  }
  if (itemFieldsRepaired > 0) {
    issues.push('Часть некорректных или неполных полей конструкций заменена безопасными значениями по умолчанию.');
  }

  const damaged = skippedItems > 0 || repairedFields > 0;
  return {
    state: { items, active, settings },
    status: damaged ? 'recovered' : 'ok',
    raw,
    issues,
    skippedItems,
    repairedFields
  };
}

export function loadProject(explicitStorage?: StorageLike | null): LoadResult {
  const storage = resolveStorage(explicitStorage);
  if (!storage) {
    return {
      state: defaultState(),
      status: 'unavailable',
      issues: [STATUS_UNAVAILABLE],
      skippedItems: 0,
      repairedFields: 0
    };
  }

  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return {
      state: defaultState(),
      status: 'unavailable',
      issues: [STATUS_UNAVAILABLE],
      skippedItems: 0,
      repairedFields: 0
    };
  }

  if (raw === null) {
    return {
      state: defaultState(),
      status: 'empty',
      issues: [],
      skippedItems: 0,
      repairedFields: 0
    };
  }

  return parseProjectPayload(raw);
}

export function createProjectStore(explicitStorage?: StorageLike | null): ProjectStore {
  const loaded = loadProject(explicitStorage);
  const state = loaded.state;
  let loadStatus: LoadStatus = loaded.status;
  let issues = [...loaded.issues];
  let skippedItems = loaded.skippedItems;
  let repairedFields = loaded.repairedFields;
  let protectedRaw = (loadStatus === 'corrupted' || loadStatus === 'recovered') ? loaded.raw : undefined;
  let pendingState: ProjectState | undefined;
  let autosavePaused = loadStatus === 'corrupted' || loadStatus === 'recovered' || loadStatus === 'unavailable';
  let statusMessage = loadStatus === 'unavailable'
    ? STATUS_UNAVAILABLE
    : loadStatus === 'corrupted'
      ? STATUS_PAUSED_CORRUPTED
      : loadStatus === 'recovered'
        ? STATUS_PAUSED_RECOVERED
        : STATUS_SAVED;

  function writeMain(): boolean {
    const storage = resolveStorage(explicitStorage);
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  function writeBackup(raw: string): boolean {
    const storage = resolveStorage(explicitStorage);
    if (!storage) return false;
    try {
      storage.setItem(BACKUP_KEY, raw);
      return true;
    } catch {
      return false;
    }
  }

  function replaceStateInPlace(next: ProjectState) {
    const cloned = structuredClone(next);
    state.items.splice(0, state.items.length, ...cloned.items);
    state.active = cloned.active;
    for (const key of settingKeys) {
      state.settings[key] = cloned.settings[key];
    }
  }

  function save(): SaveResult {
    if (autosavePaused) {
      statusMessage = loadStatus === 'unavailable'
        ? STATUS_PAUSED_UNAVAILABLE_EDIT
        : loadStatus === 'conflict'
          ? STATUS_PAUSED_CONFLICT
          : STATUS_PAUSED_EDIT;
      return { ok: false, status: 'paused', message: statusMessage };
    }
    if (writeMain()) {
      statusMessage = STATUS_SAVED;
      return { ok: true, status: 'saved', message: statusMessage };
    }
    statusMessage = STATUS_SAVE_FAILED;
    return { ok: false, status: 'unavailable', message: statusMessage };
  }

  function recheckStorage(): RecheckResult {
    if (!autosavePaused && loadStatus !== 'unavailable') {
      return { ok: true, status: 'synced', message: statusMessage };
    }
    const checked = loadProject(explicitStorage);
    if (checked.status === 'unavailable') {
      loadStatus = 'unavailable';
      autosavePaused = true;
      issues = [...checked.issues];
      statusMessage = STATUS_UNAVAILABLE;
      return { ok: false, status: 'unavailable', message: statusMessage };
    }
    if (checked.status === 'empty') {
      protectedRaw = undefined;
      pendingState = undefined;
      issues = [];
      skippedItems = 0;
      repairedFields = 0;
      autosavePaused = false;
      if (writeMain()) {
        loadStatus = 'ok';
        statusMessage = STATUS_SAVED;
        return { ok: true, status: 'synced', message: statusMessage };
      }
      loadStatus = 'empty';
      statusMessage = STATUS_SAVE_FAILED;
      return { ok: false, status: 'save-failed', message: statusMessage };
    }
    if (checked.status === 'ok') {
      loadStatus = 'conflict';
      protectedRaw = checked.raw;
      pendingState = checked.state;
      issues = [];
      skippedItems = 0;
      repairedFields = 0;
      autosavePaused = true;
      statusMessage = STATUS_PAUSED_CONFLICT;
      return { ok: false, status: 'conflict', message: statusMessage };
    }
    if (checked.status === 'recovered') {
      loadStatus = 'recovered';
      protectedRaw = checked.raw;
      pendingState = checked.state;
      issues = [...checked.issues];
      skippedItems = checked.skippedItems;
      repairedFields = checked.repairedFields;
      autosavePaused = true;
      statusMessage = STATUS_PAUSED_RECOVERED;
      return { ok: false, status: 'recovered', message: statusMessage };
    }
    loadStatus = 'corrupted';
    protectedRaw = checked.raw;
    pendingState = undefined;
    issues = [...checked.issues];
    skippedItems = checked.skippedItems;
    repairedFields = checked.repairedFields;
    autosavePaused = true;
    statusMessage = STATUS_PAUSED_CORRUPTED;
    return { ok: false, status: 'corrupted', message: statusMessage };
  }

  function loadFromStorage(): boolean {
    if (!pendingState) return false;
    replaceStateInPlace(pendingState);
    pendingState = undefined;
    if (loadStatus === 'conflict') {
      loadStatus = 'ok';
      protectedRaw = undefined;
      issues = [];
      skippedItems = 0;
      repairedFields = 0;
      autosavePaused = false;
      statusMessage = STATUS_SAVED;
    } else if (loadStatus === 'recovered') {
      statusMessage = STATUS_PAUSED_RECOVERED;
    }
    return true;
  }

  function saveWithBackup(): SaveResult {
    if (protectedRaw === undefined) return save();
    if (!writeBackup(protectedRaw)) {
      statusMessage = STATUS_BACKUP_FAILED;
      return { ok: false, status: 'backup-failed', message: statusMessage, backedUp: false };
    }
    if (!writeMain()) {
      statusMessage = STATUS_SAVE_AFTER_BACKUP_FAILED;
      return { ok: false, status: 'unavailable', message: statusMessage, backedUp: true };
    }
    protectedRaw = undefined;
    pendingState = undefined;
    issues = [];
    skippedItems = 0;
    repairedFields = 0;
    loadStatus = 'ok';
    autosavePaused = false;
    statusMessage = STATUS_SAVED;
    return { ok: true, status: 'saved', message: statusMessage, backedUp: true };
  }

  function overwriteWithoutBackup(): SaveResult {
    if (!writeMain()) {
      statusMessage = STATUS_SAVE_FAILED;
      return { ok: false, status: 'unavailable', message: statusMessage, backedUp: false };
    }
    protectedRaw = undefined;
    pendingState = undefined;
    issues = [];
    skippedItems = 0;
    repairedFields = 0;
    loadStatus = 'ok';
    autosavePaused = false;
    statusMessage = STATUS_SAVED;
    return { ok: true, status: 'saved', message: statusMessage, backedUp: false };
  }

  return {
    get state() { return state; },
    get loadStatus() { return loadStatus; },
    get protectedRaw() { return protectedRaw; },
    get pendingState() { return pendingState; },
    get issues() { return issues; },
    get skippedItems() { return skippedItems; },
    get repairedFields() { return repairedFields; },
    get autosavePaused() { return autosavePaused; },
    get statusMessage() { return statusMessage; },
    save,
    recheckStorage,
    loadFromStorage,
    saveWithBackup,
    overwriteWithoutBackup
  };
}
