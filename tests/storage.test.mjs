import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculate, purchase } from '../.compiled/calc.js';
import { defaultSettings, makeInput } from '../.compiled/model.js';
import { renderResult } from '../.compiled/render.js';
import {
  BACKUP_KEY,
  STATUS_BACKUP_FAILED,
  STATUS_PAUSED_CONFLICT,
  STATUS_PAUSED_CORRUPTED,
  STATUS_PAUSED_EDIT,
  STATUS_PAUSED_RECOVERED,
  STATUS_PAUSED_UNAVAILABLE_EDIT,
  STATUS_SAVED,
  STATUS_SAVE_AFTER_BACKUP_FAILED,
  STATUS_SAVE_FAILED,
  STATUS_UNAVAILABLE,
  STORAGE_KEY,
  createProjectStore,
  loadProject,
  parseProjectPayload
} from '../.compiled/storage.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    data: map,
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); }
  };
}

function verifyCalculable(state) {
  const results = state.items.map(item => calculate(item));
  const order = purchase(results, state.settings);
  for (const res of results) {
    const html = renderResult(res, state.settings, '1:1');
    assert.equal(typeof html, 'string');
  }
  return { results, order };
}

test('Повреждённый JSON и неверная корневая структура не ломают старт и не перезаписываются молча', () => {
  for (const raw of ['{broken json', '', 'null', '[]', '42', '{}', '{"items":"bad"}']) {
    const storage = memoryStorage({ [STORAGE_KEY]: raw });
    const store = createProjectStore(storage);

    assert.equal(store.loadStatus, 'corrupted');
    assert.equal(store.autosavePaused, true);
    assert.equal(store.protectedRaw, raw);
    assert.equal(store.statusMessage, STATUS_PAUSED_CORRUPTED);
    assert.ok(store.issues.length > 0);
    assert.equal(store.state.items.length, 1);
    assert.equal(store.state.active, store.state.items[0].id);
    verifyCalculable(store.state);

    // Обычное редактирование и save() не должны молча стереть исходный payload
    store.state.items[0].length = '5,5';
    const saveRes = store.save();
    assert.equal(saveRes.ok, false);
    assert.equal(saveRes.status, 'paused');
    assert.equal(store.statusMessage, STATUS_PAUSED_EDIT);
    assert.equal(storage.getItem(STORAGE_KEY), raw);
    assert.equal(storage.getItem(BACKUP_KEY), null);
  }
});

test('null и необъекты в items отбрасываются с сохранением корректных конструкций и резервной копией', () => {
  const wall = { ...makeInput('partition', 'part-1'), name: 'Перегородка кухни', length: '5,2', height: '2,7', layers: 2 };
  const ceiling = { ...makeInput('ceiling', 'ceil-1'), name: 'Потолок зала', length: '6', width: '4', drop: '500' };
  const raw = JSON.stringify({
    items: [null, 42, 'строка', [], { name: 'без kind' }, { kind: 'invalid' }, wall, ceiling],
    active: 'ceil-1',
    settings: { ...defaultSettings, tapeRoll: '25' }
  });
  const storage = memoryStorage({ [STORAGE_KEY]: raw });
  const store = createProjectStore(storage);

  assert.equal(store.loadStatus, 'recovered');
  assert.equal(store.skippedItems, 6);
  assert.equal(store.autosavePaused, true);
  assert.equal(store.protectedRaw, raw);
  assert.equal(store.statusMessage, STATUS_PAUSED_RECOVERED);
  assert.equal(store.state.items.length, 2);
  assert.equal(store.state.items[0].id, 'part-1');
  assert.equal(store.state.items[0].length, '5,2');
  assert.equal(store.state.items[1].id, 'ceil-1');
  assert.equal(store.state.active, 'ceil-1');
  assert.equal(store.state.settings.tapeRoll, '25');
  verifyCalculable(store.state);

  // До явного подтверждения исходная запись в хранилище не тронута
  store.state.items[0].length = '5,4';
  assert.equal(store.save().status, 'paused');
  assert.equal(storage.getItem(STORAGE_KEY), raw);

  // Явное сохранение переносит исходный payload в BACKUP_KEY и сохраняет текущий проект
  const confirm = store.saveWithBackup();
  assert.equal(confirm.ok, true);
  assert.equal(confirm.status, 'saved');
  assert.equal(confirm.backedUp, true);
  assert.equal(store.autosavePaused, false);
  assert.equal(store.protectedRaw, undefined);
  assert.equal(store.statusMessage, STATUS_SAVED);
  assert.equal(storage.getItem(BACKUP_KEY), raw);

  // Повторная загрузка после явного сохранения проходит чисто
  const reloaded = createProjectStore(storage);
  assert.equal(reloaded.loadStatus, 'ok');
  assert.equal(reloaded.state.items.length, 2);
  assert.equal(reloaded.state.items[0].length, '5,4');
  assert.equal(reloaded.state.active, 'ceil-1');
});

test('Непустой items только из повреждённых элементов считается corrupted и не теряет сырую запись', () => {
  const raw = JSON.stringify({ items: [null, 'bad', 123, {}, { kind: 'roof' }], active: 'x' });
  const storage = memoryStorage({ [STORAGE_KEY]: raw });
  const store = createProjectStore(storage);

  assert.equal(store.loadStatus, 'corrupted');
  assert.equal(store.skippedItems, 5);
  assert.equal(store.autosavePaused, true);
  assert.equal(store.state.items.length, 1);
  assert.equal(storage.getItem(STORAGE_KEY), raw);
  verifyCalculable(store.state);
});

test('Неполные вложенные поля mounts, openings и settings нормализуются без падения и потери валидных замеров', () => {
  const raw = JSON.stringify({
    items: [
      {
        id: 'wall-partial',
        name: 'Стена с проёмом',
        kind: 'partition',
        length: '6,2',
        height: '2,8',
        mounts: {
          floor: { support: 'solidBrick' },
          top: null,
          left: 'broken'
        },
        openings: [
          null,
          'bad',
          { type: 'door', x: '1,4', width: '0,9', height: '2', weight: '25' },
          { type: 'window', x: '3,5' }
        ]
      }
    ],
    active: 'wall-partial',
    settings: { tapeRoll: '50', screwPack: null, anchorPack: 100, fittingPack: {} }
  });
  const storage = memoryStorage({ [STORAGE_KEY]: raw });
  const store = createProjectStore(storage);

  assert.equal(store.loadStatus, 'recovered');
  assert.equal(store.autosavePaused, true);
  assert.ok(store.repairedFields > 0);
  const [item] = store.state.items;
  assert.equal(item.length, '6,2');
  assert.equal(item.height, '2,8');
  assert.equal(item.mounts.floor.support, 'solidBrick');
  assert.equal(item.mounts.floor.fixing, 'anchor');
  assert.deepEqual(item.mounts.top, { support: 'concrete', fixing: 'anchor' });
  assert.deepEqual(item.mounts.left, { support: 'concrete', fixing: 'anchor' });
  assert.deepEqual(item.mounts.right, { support: 'concrete', fixing: 'anchor' });
  assert.equal(item.openings.length, 2);
  assert.deepEqual(item.openings[0], {
    type: 'door', x: '1,4', bottom: '', width: '0,9', height: '2', weight: '25', returns: false
  });
  assert.deepEqual(item.openings[1], {
    type: 'window', x: '3,5', bottom: '', width: '', height: '', weight: '', returns: false
  });
  assert.deepEqual(store.state.settings, {
    tapeRoll: '50',
    screwPack: defaultSettings.screwPack,
    anchorPack: defaultSettings.anchorPack,
    fittingPack: defaultSettings.fittingPack
  });

  const { results } = verifyCalculable(store.state);
  assert.equal(results[0].width, 6200);
  assert.equal(results[0].height, 2800);
  // Дверь 900x2000 корректно учлась, а неполное окно не сфабриковало ложный вырез
  assert.equal(results[0].holes.length, 1);
  assert.equal(storage.getItem(STORAGE_KEY), raw);
});

test('Произвольные enum и опасные числовые конфигурации отклоняются и не вызывают зависаний', () => {
  const raw = JSON.stringify({
    items: [
      {
        id: 'dup',
        name: 999,
        kind: 'lining',
        mode: 'turbo',
        widthMode: 'diagonal',
        length: '4,8',
        height: '2,5',
        width: '3',
        area: '12',
        layers: 1000000,
        board: 0,
        guide: -3000,
        stud: 0.001,
        ceilingStock: 0,
        section: 999,
        step: 0,
        steel: 2.5,
        boardType: 'plywood',
        hanger: 'rope',
        perimeter: 123,
        left: 'corner',
        right: null,
        slab: 'lava',
        drop: null,
        extra: {},
        topLength: [],
        topMin: false,
        topMax: 500,
        mounts: { floor: { support: 'glass', fixing: 'glue' }, top: { support: 'concrete', fixing: 'anchor' }, left: {}, right: {} },
        openings: [{ type: 'arch', x: 1, bottom: null, width: {}, height: [], weight: true, returns: 'yes' }]
      },
      {
        ...makeInput('ceiling', 'dup'),
        ceilingStock: -100,
        board: 1,
        layers: 0
      }
    ],
    active: 'dup',
    settings: 'broken'
  });

  const loaded = parseProjectPayload(raw);
  assert.equal(loaded.status, 'recovered');
  assert.equal(loaded.state.items.length, 2);
  const [wall, ceiling] = loaded.state.items;
  assert.notEqual(wall.id, ceiling.id);
  assert.equal(wall.mode, 'measure');
  assert.equal(wall.widthMode, 'length');
  assert.equal(wall.layers, 1);
  assert.equal(wall.board, 2500);
  assert.equal(wall.guide, 3000);
  assert.equal(wall.stud, 3000);
  assert.equal(wall.ceilingStock, 3000);
  assert.equal(wall.section, 75);
  assert.equal(wall.step, 600);
  assert.equal(wall.steel, 0.6);
  assert.equal(wall.boardType, 'standard');
  assert.equal(wall.hanger, 'auto');
  assert.equal(wall.left, 'wall');
  assert.equal(wall.right, 'wall');
  assert.equal(wall.slab, 'concrete');
  assert.deepEqual(wall.mounts.floor, { support: 'concrete', fixing: 'anchor' });
  assert.equal(wall.openings[0].type, 'door');
  assert.equal(wall.openings[0].returns, false);
  assert.equal(ceiling.ceilingStock, 3000);
  assert.equal(ceiling.board, 2500);
  assert.equal(ceiling.layers, 1);

  verifyCalculable(loaded.state);
});

test('Неверный или отсутствующий active безопасно переназначается на первую конструкцию или пустую строку', () => {
  const first = makeInput('lining', 'id-1');
  const second = makeInput('ceiling', 'id-2');

  for (const active of ['missing-id', '', null, 123, undefined]) {
    const loaded = parseProjectPayload(JSON.stringify({
      items: [first, second],
      active,
      settings: defaultSettings
    }));
    assert.equal(loaded.status, 'ok');
    assert.equal(loaded.state.active, 'id-1');
    assert.equal(loaded.state.items.length, 2);
  }

  const emptyWithStaleActive = parseProjectPayload(JSON.stringify({
    items: [],
    active: 'stale-id',
    settings: defaultSettings
  }));
  assert.equal(emptyWithStaleActive.status, 'ok');
  assert.deepEqual(emptyWithStaleActive.state.items, []);
  assert.equal(emptyWithStaleActive.state.active, '');
});

test('Совместимость со старыми корректными записями (v1 без steel, boardType, hanger, perimeter)', () => {
  const legacyWall = {
    id: 'legacy-1',
    name: 'Старая облицовка',
    kind: 'lining',
    mode: 'measure',
    widthMode: 'length',
    length: '4,2',
    height: '2,6',
    width: '3',
    area: '12',
    layers: 1,
    board: 2500,
    guide: 3000,
    stud: 3000,
    ceilingStock: 3000,
    section: 75,
    step: 600,
    left: 'wall',
    right: 'free',
    openings: [{ type: 'door', x: '1,2', bottom: '0,9', width: '0,9', height: '2', weight: '25', returns: false }],
    mounts: {
      floor: { support: 'concrete', fixing: 'anchor' },
      top: { support: 'concrete', fixing: 'anchor' },
      left: { support: 'solidBrick', fixing: 'anchor' },
      right: { support: 'concrete', fixing: 'anchor' }
    },
    slab: 'concrete',
    drop: '470',
    extra: '0',
    topLength: '',
    topMin: '',
    topMax: ''
  };
  const storage = memoryStorage({
    [STORAGE_KEY]: JSON.stringify({
      items: [legacyWall],
      active: 'legacy-1',
      settings: { tapeRoll: '20' }
    })
  });
  const store = createProjectStore(storage);

  assert.equal(store.loadStatus, 'ok');
  assert.equal(store.autosavePaused, false);
  assert.equal(store.repairedFields, 0);
  assert.equal(store.issues.length, 0);
  assert.equal(store.statusMessage, STATUS_SAVED);
  const [loaded] = store.state.items;
  assert.equal(loaded.name, 'Старая облицовка');
  assert.equal(loaded.length, '4,2');
  assert.equal(loaded.right, 'free');
  assert.equal(loaded.steel, 0.6);
  assert.equal(loaded.boardType, 'standard');
  assert.equal(loaded.hanger, 'auto');
  assert.equal(loaded.perimeter, '');
  assert.equal(store.state.settings.tapeRoll, '20');
  assert.equal(store.state.settings.screwPack, defaultSettings.screwPack);
  verifyCalculable(store.state);
});

test('Пустой проект корректно сохраняется и восстанавливается без подмены на конструкцию по умолчанию', () => {
  const storage = memoryStorage();
  const store = createProjectStore(storage);
  assert.equal(store.loadStatus, 'empty');
  assert.equal(store.state.items.length, 1);

  // Удаляем последнюю конструкцию и сохраняем пустой проект
  store.state.items.splice(0, 1);
  store.state.active = '';
  const saveRes = store.save();
  assert.equal(saveRes.ok, true);
  assert.equal(store.statusMessage, STATUS_SAVED);

  // Повторная загрузка должна восстановить именно пустой проект
  const reloaded = createProjectStore(storage);
  assert.equal(reloaded.loadStatus, 'ok');
  assert.equal(reloaded.autosavePaused, false);
  assert.deepEqual(reloaded.state.items, []);
  assert.equal(reloaded.state.active, '');
  assert.equal(reloaded.statusMessage, STATUS_SAVED);
  verifyCalculable(reloaded.state);
});

test('Исключения чтения и записи хранилища обрабатываются безопасно и с правдивым статусом', () => {
  // 1. Ошибка при чтении (например, SecurityError)
  const throwingReadStorage = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('SecurityError'); }
  };
  const readStore = createProjectStore(throwingReadStorage);
  assert.equal(readStore.loadStatus, 'unavailable');
  assert.equal(readStore.statusMessage, STATUS_UNAVAILABLE);
  assert.equal(readStore.state.items.length, 1);
  verifyCalculable(readStore.state);

  // 2. Полностью отсутствующее хранилище (null)
  const nullLoaded = loadProject(null);
  assert.equal(nullLoaded.status, 'unavailable');

  // 3. Ошибка записи (QuotaExceededError) с последующим восстановлением записи
  let failWrites = true;
  const backing = new Map();
  const flakyStorage = {
    getItem(key) { return backing.has(key) ? backing.get(key) : null; },
    setItem(key, value) {
      if (failWrites) throw new Error('QuotaExceededError');
      backing.set(key, String(value));
    }
  };
  const flakyStore = createProjectStore(flakyStorage);
  assert.equal(flakyStore.statusMessage, STATUS_SAVED);

  flakyStore.state.items[0].length = '7,5';
  const failedSave = flakyStore.save();
  assert.equal(failedSave.ok, false);
  assert.equal(failedSave.status, 'unavailable');
  assert.equal(flakyStore.statusMessage, STATUS_SAVE_FAILED);

  failWrites = false;
  const okSave = flakyStore.save();
  assert.equal(okSave.ok, true);
  assert.equal(okSave.status, 'saved');
  assert.equal(flakyStore.statusMessage, STATUS_SAVED);
  assert.ok(backing.get(STORAGE_KEY).includes('"7,5"'));

  // 4. Ошибка записи резервной копии не перезаписывает повреждённый основной ключ
  const corruptedRaw = '{bad';
  let failBackup = true;
  let failMain = false;
  const guardedBacking = new Map([[STORAGE_KEY, corruptedRaw]]);
  const guardedStorage = {
    getItem(key) { return guardedBacking.has(key) ? guardedBacking.get(key) : null; },
    setItem(key, value) {
      if (key === BACKUP_KEY && failBackup) throw new Error('QuotaExceededError');
      if (key === STORAGE_KEY && failMain) throw new Error('QuotaExceededError');
      guardedBacking.set(key, String(value));
    }
  };
  const guardedStore = createProjectStore(guardedStorage);
  const backupFailRes = guardedStore.saveWithBackup();
  assert.equal(backupFailRes.ok, false);
  assert.equal(backupFailRes.status, 'backup-failed');
  assert.equal(backupFailRes.backedUp, false);
  assert.equal(guardedStore.statusMessage, STATUS_BACKUP_FAILED);
  assert.equal(guardedStore.autosavePaused, true);
  assert.equal(guardedBacking.get(STORAGE_KEY), corruptedRaw);
  assert.equal(guardedBacking.has(BACKUP_KEY), false);

  // 5. Если резервная копия записалась, но основной ключ не записался — статус правдив и исходные данные целы
  failBackup = false;
  failMain = true;
  const mainFailRes = guardedStore.saveWithBackup();
  assert.equal(mainFailRes.ok, false);
  assert.equal(mainFailRes.status, 'unavailable');
  assert.equal(mainFailRes.backedUp, true);
  assert.equal(guardedStore.statusMessage, STATUS_SAVE_AFTER_BACKUP_FAILED);
  assert.equal(guardedStore.autosavePaused, true);
  assert.equal(guardedBacking.get(BACKUP_KEY), corruptedRaw);
  assert.equal(guardedBacking.get(STORAGE_KEY), corruptedRaw);

  // 6. Явная перезапись после устранения ошибки записи снимает паузу
  failMain = false;
  const overwriteRes = guardedStore.overwriteWithoutBackup();
  assert.equal(overwriteRes.ok, true);
  assert.equal(guardedStore.autosavePaused, false);
  assert.equal(guardedStore.statusMessage, STATUS_SAVED);
});

test('Исключение самого геттера globalThis.localStorage безопасно перехватывается', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('Access denied'); }
  });
  try {
    const store = createProjectStore();
    assert.equal(store.loadStatus, 'unavailable');
    assert.equal(store.autosavePaused, true);
    assert.equal(store.statusMessage, STATUS_UNAVAILABLE);
    const saveRes = store.save();
    assert.equal(saveRes.ok, false);
    assert.equal(saveRes.status, 'paused');
    assert.equal(store.statusMessage, STATUS_PAUSED_UNAVAILABLE_EDIT);
    const recheck = store.recheckStorage();
    assert.equal(recheck.ok, false);
    assert.equal(recheck.status, 'unavailable');
    const overwrite = store.overwriteWithoutBackup();
    assert.equal(overwrite.ok, false);
    assert.equal(overwrite.status, 'unavailable');
    assert.equal(store.statusMessage, STATUS_SAVE_FAILED);
    assert.equal(store.autosavePaused, true);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

test('Регрессия: при ошибке getItem и рабочем setItem существующий проект не затирается; поддерживается безопасная проверка и решение конфликта', () => {
  const existingWall = { ...makeInput('partition', 'saved-wall'), name: 'Сохранённая перегородка', length: '6,4', height: '2,8', layers: 2 };
  const existingRaw = JSON.stringify({
    items: [existingWall],
    active: 'saved-wall',
    settings: { ...defaultSettings, screwPack: '250' }
  });

  // Сценарий A: getItem сначала падает, setItem доступен; затем getItem восстанавливается и пользователь загружает сохранённый проект
  let failRead = true;
  let setCalls = 0;
  const backingA = new Map([[STORAGE_KEY, existingRaw]]);
  const storageA = {
    getItem(key) {
      if (failRead) throw new Error('TransientReadError');
      return backingA.has(key) ? backingA.get(key) : null;
    },
    setItem(key, value) {
      setCalls++;
      backingA.set(key, String(value));
    }
  };

  const storeA = createProjectStore(storageA);
  assert.equal(storeA.loadStatus, 'unavailable');
  assert.equal(storeA.autosavePaused, true);
  assert.equal(storeA.statusMessage, STATUS_UNAVAILABLE);

  // Редактирование и автосохранение НЕ должны вызывать setItem и затирать существующий проект
  storeA.state.items[0].name = 'Временная конструкция';
  storeA.state.items[0].length = '9,1';
  const blockedSave = storeA.save();
  assert.equal(blockedSave.ok, false);
  assert.equal(blockedSave.status, 'paused');
  assert.equal(storeA.statusMessage, STATUS_PAUSED_UNAVAILABLE_EDIT);
  assert.equal(setCalls, 0);
  assert.equal(backingA.get(STORAGE_KEY), existingRaw);

  // Повторная проверка пока чтение недоступно оставляет данные нетронутыми
  const stillDown = storeA.recheckStorage();
  assert.equal(stillDown.ok, false);
  assert.equal(stillDown.status, 'unavailable');
  assert.equal(setCalls, 0);
  assert.equal(backingA.get(STORAGE_KEY), existingRaw);

  // Доступ на чтение восстанавливается: безопасная проверка обнаруживает конфликт без перезаписи
  failRead = false;
  const conflict = storeA.recheckStorage();
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 'conflict');
  assert.equal(storeA.loadStatus, 'conflict');
  assert.equal(storeA.autosavePaused, true);
  assert.equal(storeA.protectedRaw, existingRaw);
  assert.equal(storeA.pendingState?.items[0].name, 'Сохранённая перегородка');
  assert.equal(storeA.statusMessage, STATUS_PAUSED_CONFLICT);
  assert.equal(setCalls, 0);
  assert.equal(backingA.get(STORAGE_KEY), existingRaw);

  // Даже после обнаружения конфликта автосохранение не перезаписывает сохранённую запись
  assert.equal(storeA.save().status, 'paused');
  assert.equal(setCalls, 0);
  assert.equal(backingA.get(STORAGE_KEY), existingRaw);

  // Явное решение 1: загрузить сохранённый проект
  assert.equal(storeA.loadFromStorage(), true);
  assert.equal(storeA.loadStatus, 'ok');
  assert.equal(storeA.autosavePaused, false);
  assert.equal(storeA.protectedRaw, undefined);
  assert.equal(storeA.pendingState, undefined);
  assert.equal(storeA.statusMessage, STATUS_SAVED);
  assert.equal(storeA.state.items.length, 1);
  assert.equal(storeA.state.items[0].id, 'saved-wall');
  assert.equal(storeA.state.items[0].name, 'Сохранённая перегородка');
  assert.equal(storeA.state.settings.screwPack, '250');

  // После разрешения конфликта обычное автосохранение снова работает
  storeA.state.items[0].length = '6,6';
  assert.equal(storeA.save().ok, true);
  assert.equal(setCalls, 1);
  assert.ok(backingA.get(STORAGE_KEY).includes('"6,6"'));

  // Сценарий B: при конфликте пользователь решает сохранить текущий проект с резервной копией старого
  let failReadB = true;
  const backingB = new Map([[STORAGE_KEY, existingRaw]]);
  const storageB = {
    getItem(key) {
      if (failReadB) throw new Error('TransientReadError');
      return backingB.has(key) ? backingB.get(key) : null;
    },
    setItem(key, value) { backingB.set(key, String(value)); }
  };
  const storeB = createProjectStore(storageB);
  storeB.state.items[0].name = 'Новый проект сессии';
  assert.equal(storeB.save().status, 'paused');
  assert.equal(backingB.get(STORAGE_KEY), existingRaw);

  failReadB = false;
  assert.equal(storeB.recheckStorage().status, 'conflict');
  const savedWithBackup = storeB.saveWithBackup();
  assert.equal(savedWithBackup.ok, true);
  assert.equal(savedWithBackup.backedUp, true);
  assert.equal(storeB.loadStatus, 'ok');
  assert.equal(storeB.autosavePaused, false);
  assert.equal(backingB.get(BACKUP_KEY), existingRaw);
  assert.ok(backingB.get(STORAGE_KEY).includes('Новый проект сессии'));

  // Сценарий C: после восстановления чтения хранилище оказалось пустым — безопасно сохраняет текущий проект
  let failReadC = true;
  const backingC = new Map();
  const storageC = {
    getItem(key) {
      if (failReadC) throw new Error('TransientReadError');
      return backingC.has(key) ? backingC.get(key) : null;
    },
    setItem(key, value) { backingC.set(key, String(value)); }
  };
  const storeC = createProjectStore(storageC);
  storeC.state.items[0].name = 'Проект без конфликта';
  assert.equal(storeC.save().status, 'paused');
  assert.equal(backingC.has(STORAGE_KEY), false);

  failReadC = false;
  const synced = storeC.recheckStorage();
  assert.equal(synced.ok, true);
  assert.equal(synced.status, 'synced');
  assert.equal(storeC.loadStatus, 'ok');
  assert.equal(storeC.autosavePaused, false);
  assert.ok(backingC.get(STORAGE_KEY).includes('Проект без конфликта'));
});
