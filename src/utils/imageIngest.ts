/**
 * Приём картинки из файла: уменьшение до разумной стороны и base64 без префикса.
 *
 * Приложение хранит изображения в `assets` как base64 — это дорого по размеру,
 * поэтому файл фотоаппарата (5–10 МБ) превращается в картинку с длинной стороной
 * 1600 px: на экране этого достаточно, а квота браузера не съедается за две
 * иллюстрации.
 *
 * Всё, что касается canvas, живёт здесь: остальной код получает готовые байты и
 * размеры и не знает, как картинка уменьшалась.
 */

/** Длинная сторона иллюстрации главы после уменьшения. */
export const MAX_ILLUSTRATION_SIDE = 1600;
/** Длинная сторона обложки: превью и EPUB-обложка больше не требуют. */
export const MAX_COVER_SIDE = 1200;
/** Качество JPEG: 0.85 — визуально неотличимо, но вдвое легче исходника. */
const JPEG_QUALITY = 0.85;

interface IngestedImage {
  mime: string;
  /** base64 без префикса `data:`. */
  data: string;
  width: number;
  height: number;
  sizeBytes: number;
}

/** Размер base64-строки в байтах (для показа «сколько заняла картинка»). */
export function base64Bytes(data: string): number {
  if (!data) return 0;
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((data.length * 3) / 4) - padding);
}

function scaleToFit(width: number, height: number, maxSide: number) {
  const longest = Math.max(width, height);
  if (longest <= maxSide || longest === 0) return { width, height };
  const factor = maxSide / longest;
  return { width: Math.round(width * factor), height: Math.round(height * factor) };
}

function createCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  return canvas;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}

function stripDataUrlPrefix(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}

/** Изображение из `data:`-URI — единый загрузчик для приёма и компоновки. */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new Error('Изображения недоступны в этом окружении'));
      return;
    }
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Не удалось открыть изображение'));
    image.src = src;
  });
}

/**
 * Прочитать файл картинки: уменьшить до `maxSide` по длинной стороне и отдать
 * base64. Без canvas (юнит-тесты, экзотический браузер) отдаём исходный файл —
 * лучше большая картинка, чем потерянная.
 */
export async function readImageFile(
  file: File,
  maxSide: number = MAX_ILLUSTRATION_SIDE
): Promise<IngestedImage> {
  const original = await readAsDataUrl(file);
  const mime = file.type || 'image/jpeg';
  const fallback: IngestedImage = {
    mime,
    data: stripDataUrlPrefix(original),
    width: 0,
    height: 0,
    sizeBytes: file.size || base64Bytes(stripDataUrlPrefix(original)),
  };

  const canvas = createCanvas(1, 1);
  if (!canvas) return fallback;

  try {
    const image = await loadImageElement(original);
    const size = scaleToFit(image.naturalWidth, image.naturalHeight, maxSide);
    const target = createCanvas(size.width, size.height);
    const context = target?.getContext('2d');
    if (!target || !context) return fallback;
    context.drawImage(image, 0, 0, size.width, size.height);
    const encoded = target.toDataURL('image/jpeg', JPEG_QUALITY);
    const data = stripDataUrlPrefix(encoded);
    return {
      mime: 'image/jpeg',
      data,
      width: size.width,
      height: size.height,
      sizeBytes: base64Bytes(data),
    };
  } catch {
    return fallback;
  }
}

/** Человеческий размер картинки: «840 КБ» вместо «860 160 байт». */
export function formatImageSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}
