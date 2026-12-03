export const sources = {
  facing: ['С 61 · 21.03.2024', 'https://www.knauf.ru/upload/iblock/b9d/yben0d1xz643kgvl7hsbhlwp120q2rcq/15_IL_C61_Oblitsovka_sten_KNAUF_listami_21_03_2024_v01_Preview.pdf'],
  facingNodes: ['Альбом облицовок · 26.02.2025, таблица высот и узлы С 625 / С 626', 'https://www.knauf.ru/upload/iblock/89e/mwppvvllfaoda9tf2601ng1cyyjdbwgx/102_0007-Albom-RCH-_Oblitsovka-poelementnoy-sborki-iz-KNAUF_listov_-_26_02_2025_-v01-Preview.pdf'],
  partition: ['Альбом перегородок · 06.03.2023, табл. 13, разделы 8.3–8.6 и дверные узлы', 'https://www.knauf.ru/upload/for_content/promo/102_0004-Albom-RCH-_Peregorodki-iz-KNAUF_listov_-_06_03_2023_-v11-Previe....pdf'],
  ceiling: ['Альбом потолков · 18.02.2025, табл. 16, листы П 112.1 и П 112.2', 'https://www.knauf.ru/upload/iblock/16e/8h7c3z35upmxuw098s9cc2f9lnxpedfg/102_0003-Albom-RCH-_Potolki-iz-KNAUF_listov-i-KNAUF_superlistov_-_18_02_2025_-v01-Preview.pdf#page=32'],
  catalog: ['Облицовки С 61 · Комплектные системы, 07.04.2025, страница PDF 53', 'https://www.knauf.ru/upload/iblock/dad/6az63tnycolnyrldufi2uzm96e2teyxy/Katalog-KS-KNAUF-_07_04_2025_-v02-Preview.pdf#page=53'],
  partitionNorm: ['Перегородки С 11 · Комплектные системы, 07.04.2025, страница PDF 81', 'https://www.knauf.ru/upload/iblock/dad/6az63tnycolnyrldufi2uzm96e2teyxy/Katalog-KS-KNAUF-_07_04_2025_-v02-Preview.pdf#page=81'],
  nonius: ['Верхняя часть нониус-подвеса · карточка КНАУФ, диапазон регулировки', 'https://www.knauf.ru/catalog/komplektuyushchie/podvesy-soediniteli-udliniteli/podvesy/nonius-podves/knauf-nonius-podves-verkhnyaya-chast/'],
  anchor: ['Анкер-клин · карточка КНАУФ, 6×40 и основания', 'https://www.knauf.ru/catalog/krepyezhnye-izdeliya/ankery/knauf-anker-klin/']
} as const;

// Нагрузочные классы П 112.1 и П 112.2. Используются только строки с
// подтверждённой несущей способностью подвеса 0,4 кН и поперечным монтажом листа.
export function ceilingGrid(layers: number, extra: number) {
  const mass = 3.2 + 10.2 * layers + extra;
  const loadClass = mass <= 15 ? 0 : mass <= 30 ? 1 : mass <= 50 ? 2 : -1;
  const hangerStep = [1050, 800, 700][loadClass];
  return hangerStep ? { mass, mainStep: 800, carrierStep: 500, hangerStep,
    mainEdge: 100, carrierEdge: 100, hangerEdge: 150 } : undefined;
}

export function noniusTop(drop: number, layers: number, verifiedLength = 0, min = 0, max = 0) {
  const clearance = drop - 2 * 27 - 12.5 * layers;
  if (verifiedLength >= 200 && verifiedLength <= 1000 && verifiedLength % 100 === 0
    && min > 0 && max >= min && clearance >= min && clearance <= max) {
    return { clearance, length: verifiedLength };
  }
  return { clearance, length: clearance >= 350 && clearance <= 450 ? 400 : 0 };
}

// В пределах первого выпуска стойки цельные, ПС 0,6 мм, ГСП-А 12,5 мм.
export function wallHeightLimit(kind: string, layers: number, section: number, step: number) {
  if (kind === 'lining' && layers === 1 && section === 50) return 0;
  // Верхняя граница поддерживаемых цельных стоек. Для ПС50 на шаге 600
  // дополнительно ограничиваем С 111 значением 2,75 м.
  return kind === 'partition' && layers === 1 && section === 50 && step === 600 ? 2750 : 3010;
}

export function doorUA(width: number, weight: number, section: number) {
  if (weight <= 0 || width > 1510) return undefined;
  const limits = width <= 1010 ? [50,75,100] : width <= 1260 ? [50,60,80] : [50,50,65];
  return weight <= limits[[50,75,100].indexOf(section)];
}

export const fastenerSteps = { wallFinal: 250, wallFirst: 750, ceilingFinal: 150, ceilingFirst: 500, boundary: 1000 };
export const norms = {
  'С 625': { board: 1, rail: 0.7, stud: 2, tape: 1.2, tn25: 14, tn35: 0 },
  'С 626': { board: 2, rail: 0.7, stud: 2, tape: 1.2, tn25: 6, tn35: 14 },
  'С 111': { board: 2, rail: 0.7, stud: 2, tape: 1.2, tn25: 29, tn35: 0 },
  'С 112': { board: 4, rail: 0.7, stud: 2, tape: 1.2, tn25: 13, tn35: 29 }
};
