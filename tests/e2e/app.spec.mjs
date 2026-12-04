import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const STORAGE_KEY = 'gkl-project-v1';
const BACKUP_KEY = 'gkl-project-v1:backup';

function trackPageErrors(page) {
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  return errors;
}

async function addStructure(page, kind) {
  const addBtn = page.locator('button[data-action="add"]');
  await addBtn.click();
  await page.locator(`#typeChooser button[data-action="new"][data-value="${kind}"]`).click();
}

async function assertNoHorizontalOverflow(page) {
  const metrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth
  }));
  expect(metrics.docScrollWidth, `documentElement.scrollWidth (${metrics.docScrollWidth}) > innerWidth (${metrics.innerWidth})`).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.bodyScrollWidth, `body.scrollWidth (${metrics.bodyScrollWidth}) > innerWidth (${metrics.innerWidth})`).toBeLessThanOrEqual(metrics.innerWidth);
}

test('Готовый docs/index.html запускается без ошибок по HTTP и file://, содержит метаданные и noscript', async ({ browser, page }) => {
  const errors = trackPageErrors(page);
  await page.goto('/');
  await expect(page).toHaveTitle('Калькулятор гипсокартона');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /КНАУФ/);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#172f2b');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', /^data:image\/svg\+xml/);
  await expect(page.locator('#items .item')).toHaveCount(1);
  await expect(page.locator('#result .badge')).toHaveText('КНАУФ С 625');
  expect(errors).toEqual([]);

  // Проверка прямого открытия собранного docs/index.html по file://
  const fileUrl = pathToFileURL(resolve('docs/index.html')).href;
  const filePage = await browser.newPage();
  const fileErrors = trackPageErrors(filePage);
  await filePage.goto(fileUrl);
  await expect(filePage.locator('#result .badge')).toHaveText('КНАУФ С 625');
  await expect(filePage.locator('#purchaseRows table tbody tr').first()).toBeVisible();
  expect(fileErrors).toEqual([]);
  await filePage.close();

  // Проверка fallback <noscript> при отключённом JavaScript
  const noJsContext = await browser.newContext({ javaScriptEnabled: false });
  const noJsPage = await noJsContext.newPage();
  await noJsPage.goto('/');
  await expect(noJsPage.locator('noscript .notice')).toBeVisible();
  await expect(noJsPage.locator('noscript .notice')).toContainText('Для работы калькулятора требуется JavaScript.');
  await noJsContext.close();
});

test('Все 3 вида конструкций, изменение размеров, слоёв, проёмов и переключение слоёв схемы', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.goto('/');

  // 1. Облицовка стены: смена размеров и слоёв С 625 -> С 626
  await page.locator('#editor input[data-key="length"]').fill('5,4');
  await page.locator('#editor input[data-key="height"]').fill('2,8');
  await expect(page.locator('#result')).toContainText('15,12 м²');
  await page.locator('#editor button[data-action="layer"][data-value="2"]').click();
  await expect(page.locator('#result .badge')).toHaveText('КНАУФ С 626');
  await expect(page.locator('#result')).toContainText('TN 3,5 × 35');

  // 2. Перегородка: добавление, 2 слоя, дверь + смена на окно + откосы + удаление проёма
  await addStructure(page, 'partition');
  await expect(page.locator('#result .badge')).toHaveText('КНАУФ С 111');
  await page.locator('#editor button[data-action="layer"][data-value="2"]').click();
  await expect(page.locator('#result .badge')).toHaveText('КНАУФ С 112');

  const openingsDetails = page.locator('#editor details').filter({ hasText: 'Двери и окна' });
  await openingsDetails.locator('summary').click();
  await page.locator('#editor button[data-action="add-opening"]').click();
  await expect(page.locator('#editor .opening')).toHaveCount(1);
  await expect(page.locator('#result')).toContainText('UA 75');
  await expect(page.locator('#result')).toContainText('40,8 м²');

  await page.locator('#editor select[data-key="opening.0.type"]').selectOption('window');
  await expect(page.locator('#editor input[data-key="opening.0.bottom"]')).toBeVisible();
  await page.locator('#editor input[data-key="opening.0.height"]').fill('1,2');
  await page.locator('#editor input[data-key="opening.0.returns"]').check();
  await expect(page.locator('#result')).toContainText('откосы');

  // Переключение схемы каркаса/слоёв
  const diagram = page.locator('#result details.diagram');
  await diagram.locator('summary').click();
  await expect(diagram.locator('svg')).toBeVisible();
  await diagram.locator('button[data-action="plan"][data-value="frame"]').click();
  await expect(diagram.locator('button[data-action="plan"][data-value="frame"]')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('#editor button[data-action="remove-opening"]').click();
  await expect(page.locator('#editor .opening')).toHaveCount(0);

  // 3. Подвесной потолок: добавление, размеры, опускание -> прямой подвес и нониус, 2 слоя
  await addStructure(page, 'ceiling');
  await expect(page.locator('#result .badge')).toHaveText('КНАУФ П 112.1');
  await page.locator('#editor input[data-key="length"]').fill('5');
  await page.locator('#editor input[data-key="width"]').fill('4');
  await expect(page.locator('#result')).toContainText('20 м²');
  await page.locator('#editor input[data-key="drop"]').fill('120');
  await expect(page.locator('#result')).toContainText('Подвес прямой универсальный');
  await page.locator('#editor input[data-key="drop"]').fill('470');
  await expect(page.locator('#result')).toContainText('Верхняя часть нониус-подвеса');
  await page.locator('#editor button[data-action="layer"][data-value="2"]').click();
  await expect(page.locator('#result .badge')).toHaveText('КНАУФ П 112.2');

  // Быстрая оценка по площади
  await page.locator('#editor button[data-action="mode"][data-value="area"]').click();
  await page.locator('#editor input[data-key="area"]').fill('25');
  await page.locator('#editor input[data-key="perimeter"]').fill('20');
  await expect(page.locator('#purchaseRows')).toContainText('Ориентир по конструкциям без замеров');

  expect(errors).toEqual([]);
});

test('Создание, дублирование, удаление с подтверждением, сохранение после reload и пустой проект', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.goto('/');

  await page.locator('#editor input[data-key="name"]').fill('Стена гостиной');
  await page.locator('#editor input[data-key="length"]').fill('6,2');

  // Дублирование
  await page.locator('#editor button[data-action="duplicate"]').click();
  await expect(page.locator('#items .item')).toHaveCount(2);
  await expect(page.locator('#items .item[aria-current="true"]')).toContainText('Стена гостиной (копия)');
  await expect(page.locator('#editor input[data-key="length"]')).toHaveValue('6,2');

  // Перезагрузка страницы сохраняет обе конструкции и изменения
  await page.reload();
  await expect(page.locator('#items .item')).toHaveCount(2);
  await expect(page.locator('#items .item[aria-current="true"]')).toContainText('Стена гостиной (копия)');
  await expect(page.locator('#editor input[data-key="length"]')).toHaveValue('6,2');

  // Отмена удаления оставляет конструкцию
  page.once('dialog', async dialog => {
    expect(dialog.type()).toBe('confirm');
    expect(dialog.message()).toContain('Стена гостиной (копия)');
    await dialog.dismiss();
  });
  await page.locator('#editor button[data-action="remove"]').click();
  await expect(page.locator('#items .item')).toHaveCount(2);

  // Подтверждение удаления удаляет обе конструкции -> пустой проект
  for (let remaining = 2; remaining > 0; remaining--) {
    page.once('dialog', async dialog => { await dialog.accept(); });
    await page.locator('#editor button[data-action="remove"]').click();
    await expect(page.locator('#items .item')).toHaveCount(remaining - 1);
  }
  await expect(page.locator('#editor')).toContainText('Добавьте облицовку стены, перегородку или потолок.');

  // После перезагрузки пустой проект сохраняется пустым (не подменяется на дефолтную конструкцию)
  await page.reload();
  await expect(page.locator('#items .item')).toHaveCount(0);
  await expect(page.locator('#editor')).toContainText('Добавьте облицовку стены, перегородку или потолок.');

  expect(errors).toEqual([]);
});

test('Повреждённое хранилище не затирается молча и позволяет сохранить с резервной копией', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.goto('/');
  await page.evaluate(key => {
    localStorage.setItem(key, '{broken-json');
  }, STORAGE_KEY);

  await page.reload();
  await expect(page.locator('#storageNotice')).toBeVisible();
  await expect(page.locator('#storageNotice')).toContainText('Не удалось прочитать сохранённый проект');

  // Редактирование НЕ перезаписывает повреждённую запись
  await page.locator('#editor input[data-key="name"]').fill('Новый черновик');
  const rawAfterEdit = await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY);
  expect(rawAfterEdit).toBe('{broken-json');

  // Явное сохранение с резервной копией переносит исходную запись в BACKUP_KEY и снимает паузу
  await page.locator('#storageNotice button[data-action="save-backup"]').click();
  await expect(page.locator('#storageNotice')).toBeHidden();
  const [savedMain, savedBackup] = await page.evaluate(([k, b]) => [localStorage.getItem(k), localStorage.getItem(b)], [STORAGE_KEY, BACKUP_KEY]);
  expect(savedBackup).toBe('{broken-json');
  expect(savedMain).toContain('Новый черновик');

  expect(errors).toEqual([]);
});

test('Недоступное чтение хранилища при рабочем setItem сохраняет существующий проект и решает конфликт по выбору пользователя', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.goto('/');

  // Сначала сохраняем реальный проект пользователя
  await page.locator('#editor input[data-key="name"]').fill('Реальный проект пользователя');
  await page.locator('#editor input[data-key="length"]').fill('7,5');
  await page.locator('#shopping details summary').first().click();
  await page.locator('#shopping input[data-key="settings.screwPack"]').fill('250');

  const savedRawBefore = await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY);
  expect(savedRawBefore).toContain('Реальный проект пользователя');

  // Эмулируем временную ошибку getItem при рабочем setItem (через initScript)
  await page.addInitScript(() => {
    window.__blockRead = true;
    window.__origGetItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (window.__blockRead) throw new Error('SimulatedReadError');
      return window.__origGetItem.call(this, key);
    };
  });

  await page.reload();
  await expect(page.locator('#storageNotice')).toBeVisible();
  await expect(page.locator('#storageNotice')).toContainText('Не удалось прочитать хранилище браузера');

  // Редактируем временную сессию — существующий проект в localStorage не должен быть перезаписан!
  await page.locator('#editor input[data-key="name"]').fill('Случайная правка');
  const rawDuringOutage = await page.evaluate(key => window.__origGetItem.call(localStorage, key), STORAGE_KEY);
  expect(rawDuringOutage).toBe(savedRawBefore);

  // Восстанавливаем чтение и нажимаем «Проверить хранилище» -> конфликт, без перезаписи
  await page.evaluate(() => { window.__blockRead = false; });
  await page.locator('#storageNotice button[data-action="recheck-storage"]').click();
  await expect(page.locator('#storageNotice')).toContainText('В хранилище найден ранее сохранённый проект');
  await expect(page.locator('#storageNotice')).toContainText('Реальный проект пользователя');
  expect(await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY)).toBe(savedRawBefore);

  // Выбираем «Загрузить сохранённый проект» -> восстанавливается проект и настройки упаковок
  await page.locator('#storageNotice button[data-action="load-saved"]').click();
  await expect(page.locator('#storageNotice')).toBeHidden();
  await expect(page.locator('#items .item[aria-current="true"]')).toContainText('Реальный проект пользователя');
  await expect(page.locator('#editor input[data-key="length"]')).toHaveValue('7,5');
  await expect(page.locator('#shopping input[data-key="settings.screwPack"]')).toHaveValue('250');

  expect(errors).toEqual([]);
});

test('Полностью заблокированное хранилище (чтение и запись падают) не ломает работу калькулятора', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new Error('SecurityError'); };
    Storage.prototype.setItem = () => { throw new Error('SecurityError'); };
  });

  await page.goto('/');
  await expect(page.locator('#storageNotice')).toBeVisible();
  await expect(page.locator('#storageNotice')).toContainText('Не удалось прочитать хранилище браузера');

  // Расчёты в памяти продолжают работать без ошибок
  await page.locator('#editor input[data-key="length"]').fill('5,5');
  await expect(page.locator('#result')).toContainText('13,75 м²');
  await page.locator('#storageNotice button[data-action="recheck-storage"]').click();
  await expect(page.locator('#storageNotice')).toBeVisible();

  expect(errors).toEqual([]);
});

test('Копирование списка закупки работает через Clipboard API и корректно переключается на fallback без дублей', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.addInitScript(() => {
    window.__copied = [];
    window.__failClipboard = false;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async text => {
          if (window.__failClipboard) throw new Error('NotAllowedError');
          window.__copied.push(text);
        }
      }
    });
  });

  await page.goto('/');
  await page.locator('#shopping button[data-action="copy"]').click();
  await expect(page.locator('#actionStatus')).toContainText('Список скопирован');
  const copied = await page.evaluate(() => window.__copied);
  expect(copied.length).toBe(1);
  expect(copied[0]).toContain('Калькулятор гипсокартона · список закупки');
  expect(copied[0]).toContain('КНАУФ-лист');

  // Fallback при отказе буфера обмена
  await page.evaluate(() => { window.__failClipboard = true; });
  await page.locator('#shopping button[data-action="copy"]').click();
  await expect(page.locator('#actionStatus')).toContainText('скопировать вручную');
  await expect(page.locator('[data-copy-fallback] textarea')).toHaveCount(1);
  await expect(page.locator('[data-copy-fallback] textarea')).toHaveValue(/КНАУФ-лист/);

  // Повторный клик не дублирует fallback textarea
  await page.locator('#shopping button[data-action="copy"]').click();
  await expect(page.locator('[data-copy-fallback] textarea')).toHaveCount(1);

  expect(errors).toEqual([]);
});

test('HTML-разметка в названии конструкции безопасно экранируется во всех разделах', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.goto('/');

  const payload = '<img src=x onerror="window.__xss=1"><b>"Стена & <script>window.__xss=2</script>"</b>';
  await page.locator('#editor input[data-key="name"]').fill(payload);

  // Раскрываем карту раскроя и ведомости по конструкциям
  await page.locator('#result details').filter({ hasText: 'Карта раскроя' }).locator('summary').click();
  await page.locator('#shopping details').filter({ hasText: 'Ведомости по конструкциям' }).locator('summary').click();

  const xssTriggered = await page.evaluate(() => Boolean(window.__xss));
  expect(xssTriggered).toBe(false);
  await expect(page.locator('#workspace img')).toHaveCount(0);
  await expect(page.locator('#items b, #result h2 b, #purchaseRows h3 b')).toHaveCount(0);
  await expect(page.locator('#items .item[aria-current="true"]')).toContainText('<img src=x');
  await expect(page.locator('#result h2')).toContainText('<img src=x');
  await expect(page.locator('#purchaseRows')).toContainText('<img src=x');

  expect(errors).toEqual([]);
});

test('Печать открывает детали на время window.print(), восстанавливает их и применяет print-стили', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.goto('/');

  await page.evaluate(() => {
    window.__printLog = [];
    window.print = () => {
      const details = [...document.querySelectorAll('details')];
      window.__printLog.push({
        total: details.length,
        openDuringPrint: details.filter(d => d.open).length
      });
    };
  });

  const openBefore = await page.evaluate(() => [...document.querySelectorAll('details')].filter(d => d.open).length);
  await page.locator('#shopping button[data-action="print"]').click();
  const printLog = await page.evaluate(() => window.__printLog);
  const openAfter = await page.evaluate(() => [...document.querySelectorAll('details')].filter(d => d.open).length);

  expect(printLog.length).toBe(1);
  expect(printLog[0].total).toBeGreaterThan(0);
  expect(printLog[0].openDuringPrint).toBe(printLog[0].total);
  expect(openAfter).toBe(openBefore);

  // Проверка @media print: служебные блоки скрыты, результаты и закупка видимы
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.mast')).toBeHidden();
  await expect(page.locator('.hero')).toBeHidden();
  await expect(page.locator('.workspace')).toBeHidden();
  await expect(page.locator('#method')).toBeHidden();
  await expect(page.locator('#result')).toBeVisible();
  await expect(page.locator('#shopping')).toBeVisible();
  await page.emulateMedia({ media: 'screen' });

  expect(errors).toEqual([]);
});

test('Некорректные значения размеров и упаковок явно сообщают об ошибке и не выдают молча недостоверную закупку', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.goto('/');

  // Некорректная длина стены
  const lengthInput = page.locator('#editor input[data-key="length"]');
  await lengthInput.fill('0');
  await expect(lengthInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#result .notice.error')).toContainText('Ошибка в исходных данных');
  await expect(page.locator('#result')).toContainText('Проверьте замеры');
  await expect(page.locator('#purchaseRows .notice')).toContainText('Ведомость объекта частичная');
  await expect(page.locator('#purchaseRows table')).toHaveCount(0);

  // Возвращаем корректную длину
  await lengthInput.fill('4,8');
  await expect(lengthInput).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#purchaseRows > .table-wrap > table')).toHaveCount(1);

  // Некорректные упаковки
  await page.locator('#shopping details').filter({ hasText: 'Рулоны и упаковки' }).locator('summary').click();
  const tapeInput = page.locator('#shopping input[data-key="settings.tapeRoll"]');
  const screwInput = page.locator('#shopping input[data-key="settings.screwPack"]');
  await tapeInput.fill('0');
  await screwInput.fill('12,5');

  await expect(tapeInput).toHaveAttribute('aria-invalid', 'true');
  await expect(screwInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#purchaseRows .notice.error')).toContainText('Проверьте настройки упаковок');
  await expect(page.locator('#purchaseRows .notice.error')).toContainText('Длина рулона');
  await expect(page.locator('#purchaseRows .notice.error')).toContainText('Шурупов в упаковке');
  await expect(page.locator('#purchaseRows')).toContainText('Уточните упаковку');
  await expect(page.locator('#purchaseRows')).not.toContainText('рул. × 1 м');

  // Исправление упаковок убирает ошибку
  await tapeInput.fill('30');
  await screwInput.fill('100');
  await expect(tapeInput).not.toHaveAttribute('aria-invalid', 'true');
  await expect(screwInput).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#purchaseRows .notice.error')).toHaveCount(0);
  await expect(page.locator('#purchaseRows')).toContainText('рул. × 30 м');

  expect(errors).toEqual([]);
});

test('Мобильный 360px и desktop без горизонтального переполнения страницы', async ({ page }) => {
  const errors = trackPageErrors(page);

  for (const viewport of [{ width: 360, height: 780 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/');

    // Проверяем на всех 3 конструкциях с длинным названием и раскрытыми деталями
    await page.locator('#editor input[data-key="name"]').fill('ОченьДлинноеНазваниеКонструкцииБезПробеловДляПроверкиПереноса360px');
    await addStructure(page, 'partition');
    await page.locator('#editor details').filter({ hasText: 'Двери и окна' }).locator('summary').click();
    await page.locator('#editor button[data-action="add-opening"]').click();
    await page.locator('#result details.diagram summary').click();
    await assertNoHorizontalOverflow(page);

    await addStructure(page, 'ceiling');
    await page.locator('#result details').filter({ hasText: 'Карта раскроя' }).locator('summary').click();
    await assertNoHorizontalOverflow(page);

    // Очистка для следующего viewport
    await page.evaluate(key => localStorage.removeItem(key), STORAGE_KEY);
  }

  expect(errors).toEqual([]);
});

test('Базовая доступность клавиатурой и наличие подписей у всех полей', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.goto('/');

  // Проверяем, что все видимые поля ввода имеют доступную подпись
  await page.locator('#editor details').filter({ hasText: 'Двери и окна' }).locator('summary').click();
  await page.locator('#editor button[data-action="add-opening"]').click();
  await page.locator('#editor details').filter({ hasText: 'Основания и крепления' }).locator('summary').click();
  await page.locator('#shopping details').filter({ hasText: 'Рулоны и упаковки' }).locator('summary').click();

  const unlabeled = await page.evaluate(() => {
    const controls = [...document.querySelectorAll('input, select, textarea')].filter(el => {
      const style = window.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && !el.closest('[hidden]');
    });
    return controls.filter(el => {
      const aria = (el.getAttribute('aria-label') || '').trim();
      const label = el.closest('label');
      const labelText = label ? label.textContent.trim() : '';
      return !aria && !labelText;
    }).map(el => el.outerHTML);
  });
  expect(unlabeled).toEqual([]);

  // Все кнопки имеют явный type="button"
  const buttonsWithoutType = await page.evaluate(() =>
    [...document.querySelectorAll('button')].filter(btn => btn.getAttribute('type') !== 'button').map(btn => btn.outerHTML)
  );
  expect(buttonsWithoutType).toEqual([]);

  // Клавиатурное управление меню добавления конструкции и закрытие по Escape
  const addBtn = page.locator('button[data-action="add"]');
  await addBtn.focus();
  await expect(addBtn).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(addBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#typeChooser')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(addBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#typeChooser')).toBeHidden();
  await expect(addBtn).toBeFocused();

  // Создание конструкции с клавиатуры
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); // Перегородка
  await expect(page.locator('#items .item')).toHaveCount(2);
  await expect(page.locator('#result .badge')).toHaveText('КНАУФ С 111');

  expect(errors).toEqual([]);
});
