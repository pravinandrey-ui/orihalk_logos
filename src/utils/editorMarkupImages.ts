/**
 * Блочный маркер иллюстрации: разбор, сборка и подсчёт.
 *
 * Листовой модуль: только работа со строкой. Совместно используется разбором
 * подсветки (`editorMarkup.ts`), HTML-выгрузкой (`editorMarkupHtml.ts`) и
 * экспортом (`epubExport`, `fb2Export`, `manuscriptExport`).
 */

/**
 * Блочный маркер иллюстрации: `![[img:<assetId>|Подпись]]` целой строкой.
 *
 * Почему маркер в тексте, а не якорь в стороне: оба редактора — текстовые
 * (`textarea` и `contentEditable`), и привязка «картинка между этими двумя
 * абзацами» не пережила бы правок. Строка-маркер переживает всё: её можно
 * скопировать, откатить версией, потерять и найти. Байты при этом лежат в
 * отдельном store (`assets`), в тексте — только id и подпись.
 */
export interface ImageMarker {
  assetId: string;
  caption: string;
}

/** Строка целиком — маркер иллюстрации. */
const IMAGE_LINE = /^!\[\[img:([^\]|\s]+)(?:\|([^\]]*))?\]\]$/;

/** Подсказка-подпись для поля и экспорта. */
export const IMAGE_LOST_NOTE = 'Иллюстрация потеряна — файл не найден в хранилище';

/** Разобрать строку-маркер иллюстрации (`null` — это обычная строка). */
export function parseImageMarker(line: string | null | undefined): ImageMarker | null {
  if (!line) return null;
  const match = IMAGE_LINE.exec(line.trim());
  if (!match) return null;
  return { assetId: match[1], caption: (match[2] ?? '').trim() };
}

/** Собрать строку-маркер: подпись не должна ломать блочную строку. */
export function formatImageMarker(assetId: string, caption?: string): string {
  const clean = (caption ?? '').replace(/[\r\n]+/g, ' ').trim();
  return clean ? `![[img:${assetId}|${clean}]]` : `![[img:${assetId}]]`;
}

/**
 * Сколько иллюстраций в тексте. Страж потерь сравнивает это число до и после
 * этапа, правящего текст: молча потерянная картинка — это дефект, а не «модель
 * так решила».
 */
export function countImageMarkers(text: string | null | undefined): number {
  if (!text) return 0;
  let count = 0;
  for (const line of text.split('\n')) if (parseImageMarker(line)) count += 1;
  return count;
}

/**
 * Маркеры → человеческий текст для «плоских» выгрузок (TXT, Markdown).
 *
 * Картинку в `.txt` не вставить, но и молча выкинуть её нельзя: структура главы
 * должна остаться видимой, поэтому на месте кадра стоит строка
 * `[Иллюстрация: подпись]`.
 */
export function imageMarkersToText(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .split('\n')
    .map(line => {
      const marker = parseImageMarker(line);
      if (!marker) return line;
      return marker.caption ? `[Иллюстрация: ${marker.caption}]` : '[Иллюстрация]';
    })
    .join('\n');
}
