/**
 * Изображения для глав и сущностей: промпт и вызов локального генератора.
 *
 * Приложение не рисует само: оно просит **локальный** OpenAI-совместимый
 * endpoint (`/v1/images/generations`). Если сервер запущен без image-модуля,
 * ошибка честно говорит, что включить; загрузка файла остаётся запасным путём.
 */
import type { Book } from '../types/book';
import type { EntityCanonFields } from '../types/entities';
import { useSettingsStore } from '../stores/useSettingsStore';

export type ImageSubjectKind = 'chapter' | 'character' | 'location' | 'item';

export interface ImageSubject {
  kind: ImageSubjectKind;
  id: string;
  name: string;
  /** План/описание/текст — то, из чего собирается кадр. */
  brief: string;
}

export interface IllustrationPrompt {
  prompt: string;
  negativePrompt: string;
}

function clean(value: string | undefined, max = 600): string {
  return (value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function entitySubject(
  kind: Extract<ImageSubjectKind, 'character' | 'location' | 'item'>,
  entity: EntityCanonFields & { id: string; name: string; description?: string }
): ImageSubject {
  const facts = (entity.canonFacts || []).map(f => clean(f, 120)).filter(Boolean);
  return {
    kind,
    id: entity.id,
    name: entity.name,
    brief: [clean(entity.description, 320), ...facts.slice(0, 4)].filter(Boolean).join('; '),
  };
}

/** Все субъекты книги для выбора в диалоге: главы и три вида сущностей. */
export function listImageSubjects(book: Book): ImageSubject[] {
  const chapters = book.chapters.map(chapter => ({
    kind: 'chapter' as const,
    id: chapter.id,
    name: `Глава ${chapter.number}. ${chapter.title || 'Без названия'}`,
    brief: clean(chapter.plan || chapter.content, 600),
  }));
  return [
    ...chapters,
    ...book.entities.characters.map(entity => entitySubject('character', entity)),
    ...book.entities.locations.map(entity => entitySubject('location', entity)),
    ...book.entities.items.map(entity => entitySubject('item', entity)),
  ];
}

/** Детерминированный заказ художнику: жанр, субъект, свет, композиция. */
export function buildIllustrationPrompt(book: Book, subject: ImageSubject): IllustrationPrompt {
  const genre = clean(book.genre, 80) || 'contemporary fiction';
  const style = clean(book.styleConfig?.customToneInstructions, 160);
  const subjectLine =
    subject.kind === 'chapter'
      ? `a key scene from a novel: ${subject.name}. ${subject.brief}`
      : `${subject.kind} "${subject.name}". ${subject.brief}`;
  const prompt = [
    'book illustration',
    `genre: ${genre}`,
    subjectLine,
    style ? `tone: ${style}` : '',
    'cinematic digital painting, natural light, restrained palette, one clear focal point',
    'vertical 2:3 composition, room for a caption, no text, no lettering, no watermark',
    'high detail, believable materials, human-scale proportions',
  ]
    .filter(Boolean)
    .join(', ');
  return {
    prompt,
    negativePrompt:
      'text, lettering, watermark, logo, collage, cluttered composition, distorted anatomy, extra limbs, extra fingers, low detail, blurry, plastic skin',
  };
}

export interface GeneratedImage {
  data: string;
  mime: string;
  width: number;
  height: number;
  sizeBytes: number;
}

function resolveImageEndpoint(baseUrl?: string): { url: string; apiKey: string } {
  const local = useSettingsStore.getState().settings.local;
  const base = (baseUrl || local.baseUrl || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  const url = /\/v1$/i.test(base) ? `${base}/images/generations` : `${base}/v1/images/generations`;
  return { url, apiKey: local.apiKey || '' };
}

async function measureDataUri(dataUri: string): Promise<{ width: number; height: number }> {
  if (typeof Image === 'undefined') return { width: 1024, height: 1024 };
  return new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth || 1024, height: image.naturalHeight || 1024 });
    image.onerror = () => resolve({ width: 1024, height: 1024 });
    image.src = dataUri;
  });
}

function sizeOfBase64(base64: string): number {
  const cleanBase64 = base64.replace(/\s+/g, '');
  return Math.floor((cleanBase64.length * 3) / 4);
}

function mimeFromBase64(base64: string): string {
  if (base64.startsWith('/9j/')) return 'image/jpeg';
  if (base64.startsWith('UklGR')) return 'image/webp';
  return 'image/png';
}

/**
 * Сгенерировать изображение на локальном сервере.
 *
 * Модель по умолчанию — `qwen-image`: сервер, запущенный с `--images qwen-image`,
 * отвечает в формате OpenAI Images. Если в ответе URL, он скачивается в base64,
 * чтобы картинка жила во вложениях книги, а не по чужой ссылке.
 */
export async function generateIllustration(
  prompt: string,
  options: { baseUrl?: string; model?: string; size?: string; signal?: AbortSignal } = {}
): Promise<GeneratedImage> {
  const { url, apiKey } = resolveImageEndpoint(options.baseUrl);
  if (!apiKey.trim()) {
    throw new Error(
      'Не задан ключ локального провайдера. Укажите его в «Настройки → API» — тот же, с которым запущен локальный сервер.'
    );
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: options.model || 'qwen-image',
      prompt,
      n: 1,
      size: options.size || '1024x1024',
      response_format: 'b64_json',
    }),
    signal: options.signal,
  });
  const raw = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('Генератор изображений вернул не JSON.');
  }
  if (!response.ok) {
    const record = data as { error?: { message?: string } };
    throw new Error(
      record.error?.message ||
        (response.status === 404
          ? 'Локальный сервер не умеет генерировать изображения. Запустите его с --images qwen-image.'
          : `Генератор изображений ответил HTTP ${response.status}.`)
    );
  }
  const first = (data as { data?: Array<{ b64_json?: string; url?: string }> }).data?.[0];
  if (!first) throw new Error('Генератор изображений вернул пустой ответ.');
  let base64 = first.b64_json?.trim() || '';
  if (!base64 && first.url) {
    const imageResponse = await fetch(first.url, { signal: options.signal });
    if (!imageResponse.ok) throw new Error('Не удалось скачать сгенерированное изображение.');
    const bytes = new Uint8Array(await imageResponse.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    base64 = btoa(binary);
  }
  if (!base64) throw new Error('В ответе генератора нет изображения.');
  const mime = mimeFromBase64(base64);
  const dataUri = `data:${mime};base64,${base64}`;
  const { width, height } = await measureDataUri(dataUri);
  return { data: base64, mime, width, height, sizeBytes: sizeOfBase64(base64) };
}
