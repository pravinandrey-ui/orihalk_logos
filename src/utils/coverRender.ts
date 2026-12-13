/**
 * Компоновка обложки: изображение + затемнение + текст на canvas.
 *
 * Зачем canvas, если превью в диалоге — живая вёрстка: читалки (EPUB, FB2) и
 * «Скачать PNG» не умеют CSS-наложение, поэтому текст нужно **впечатать** в
 * картинку один раз и уже её отдавать в экспорт.
 *
 * Модуль работает только в браузере. Если canvas недоступен, функции честно
 * возвращают `null`: экспорт уходит без обложки, а не падает с белым экраном.
 */
import { assetDataUri, type BookAsset, type BookCover } from '../types/cover';
import { base64Bytes, loadImageElement } from './imageIngest';

/** Пропорции обложки: 2:3 — стандарт книжной полки. */
const COVER_RATIO = 2 / 3;
/** Миниатюра карточки книги: 56×84 на экране, 240×360 — с запасом для retina. */
const COVER_THUMB_WIDTH = 240;
const THUMB_HEIGHT = Math.round(COVER_THUMB_WIDTH / COVER_RATIO);

/** Пропорциональный кегль: 1/12 ширины для названия, 1/22 — для подписи. */
const TITLE_RATIO = 1 / 12;
const SUBTITLE_RATIO = 1 / 24;

interface CoverRenderOptions {
  width?: number;
}

function createCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

/** Разбивка строки по ширине: canvas не умеет переносить текст сам. */
function wrapText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const probe = current ? `${current} ${word}` : word;
    if (context.measureText(probe).width <= maxWidth || !current) current = probe;
    else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines) return lines;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

/** Кроп-вписывание (`object-fit: cover`) в размер canvas. */
function drawCoverImage(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  width: number,
  height: number
): void {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  context.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

/**
 * Нарисовать обложку: картинка, скрим и текст.
 *
 * Пустое изображение тоже валидно: получится текстовая обложка на тёмной
 * подложке — лучше, чем ничего, и остаётся честной.
 */
function paintCover(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  image: HTMLImageElement | null,
  cover: BookCover
): void {
  context.fillStyle = '#1c1917';
  context.fillRect(0, 0, width, height);
  if (image) drawCoverImage(context, image, width, height);

  if (!cover.showText) return;

  const align = cover.align === 'left' ? 'left' : 'center';
  const textColor = cover.ink === 'dark' ? '#1c1917' : '#fafaf9';
  const padding = width * 0.09;
  const lines: Array<{ text: string; size: number; weight: string; gap: number }> = [];
  if (cover.title?.trim()) {
    lines.push({ text: cover.title.trim(), size: width * TITLE_RATIO, weight: '700', gap: 0.35 });
  }
  if (cover.author?.trim()) {
    lines.push({
      text: cover.author.trim(),
      size: width * SUBTITLE_RATIO,
      weight: '500',
      gap: 0.5,
    });
  }
  if (cover.tagline?.trim()) {
    lines.push({
      text: cover.tagline.trim(),
      size: width * SUBTITLE_RATIO * 0.9,
      weight: '400',
      gap: 0.4,
    });
  }
  if (lines.length === 0) return;

  // Скрим: и для светлого, и для тёмного текста он нужен — иначе на пёстрой
  // картинке не читается ничего. Направление зависит от положения текста.
  if (cover.scrim) {
    const from = cover.position === 'top' ? 0 : height;
    const to = cover.position === 'top' ? height * 0.6 : height * 0.4;
    const gradient = context.createLinearGradient(0, from, 0, to);
    const tint = cover.ink === 'dark' ? '250, 250, 249' : '12, 10, 9';
    gradient.addColorStop(0, `rgba(${tint}, 0.82)`);
    gradient.addColorStop(1, `rgba(${tint}, 0)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }

  // Раскладка снизу вверх: блок текста прижат к выбранному краю.
  let cursor = cover.position === 'top' ? padding : height - padding;
  const prepared = lines.map(line => {
    context.font = `${line.weight} ${Math.round(line.size)}px Georgia, 'Times New Roman', serif`;
    const wrapped = wrapText(context, line.text, width - padding * 2, line === lines[0] ? 3 : 2);
    return { ...line, wrapped };
  });
  if (cover.position === 'bottom') cursor = height - padding;

  const blocks: Array<{ text: string; size: number; weight: string }> = [];
  for (const line of prepared) {
    for (const text of line.wrapped) {
      blocks.push({ text, size: line.size, weight: line.weight });
    }
  }

  context.textBaseline = 'alphabetic';
  context.textAlign = align;
  const x = align === 'center' ? width / 2 : padding;
  const drawOrder = cover.position === 'top' ? blocks : [...blocks].reverse();

  context.shadowColor = cover.ink === 'dark' ? 'rgba(250,250,249,0.55)' : 'rgba(0,0,0,0.55)';
  context.shadowBlur = width * 0.02;
  for (const block of drawOrder) {
    context.font = `${block.weight} ${Math.round(block.size)}px Georgia, 'Times New Roman', serif`;
    context.fillStyle = textColor;
    if (cover.position === 'top') {
      cursor += block.size;
      context.fillText(block.text, x, cursor);
      cursor += block.size * 0.28;
    } else {
      context.fillText(block.text, x, cursor);
      cursor -= block.size * 1.28;
    }
  }
  context.shadowBlur = 0;
}

async function renderToDataUri(
  image: HTMLImageElement | null,
  cover: BookCover,
  width: number,
  mime: 'image/jpeg' | 'image/png' = 'image/jpeg'
): Promise<string | null> {
  const height = Math.round(width / COVER_RATIO);
  const canvas = createCanvas(width, height);
  const context = canvas?.getContext('2d');
  if (!canvas || !context) return null;
  paintCover(context, canvas.width, canvas.height, image, cover);
  return canvas.toDataURL(mime, 0.9);
}

/** Обложка с вписанным текстом — для EPUB/FB2 и «Скачать PNG». */
export async function renderCoverPng(
  cover: BookCover,
  asset: BookAsset | undefined,
  options: CoverRenderOptions = {}
): Promise<string | null> {
  const width = options.width ?? 900;
  if (!cover.showText && asset) {
    // Без текста компоновка не нужна: отдаём исходную картинку как есть.
    return assetDataUri(asset);
  }
  let image: HTMLImageElement | null = null;
  if (asset) {
    try {
      image = await loadImageElement(assetDataUri(asset));
    } catch {
      image = null;
    }
  }
  return renderToDataUri(image, cover, width, 'image/png');
}

/**
 * Миниатюра карточки книги: 240×360, JPEG. Текст в неё вписывается тем же
 * способом, что и в большую обложку, поэтому превью на карточке и файл в
 * читалке выглядят одинаково.
 */
export async function renderCoverThumb(
  cover: BookCover,
  asset: BookAsset | undefined
): Promise<{ mime: string; data: string; width: number; height: number; sizeBytes: number } | null> {
  if (!asset) return null;
  let image: HTMLImageElement;
  try {
    image = await loadImageElement(assetDataUri(asset));
  } catch {
    return null;
  }
  const dataUri = await renderToDataUri(image, cover, COVER_THUMB_WIDTH, 'image/jpeg');
  if (!dataUri) return null;
  const comma = dataUri.indexOf(',');
  const data = comma >= 0 ? dataUri.slice(comma + 1) : dataUri;
  return {
    mime: 'image/jpeg',
    data,
    width: COVER_THUMB_WIDTH,
    height: THUMB_HEIGHT,
    sizeBytes: base64Bytes(data),
  };
}

/** Скачать обложку PNG (кнопка «Скачать обложку PNG»). */
export function downloadDataUri(dataUri: string, filename: string): void {
  if (typeof document === 'undefined') return;
  const link = document.createElement('a');
  link.href = dataUri;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
