/**
 * Минимальный читатель ZIP — только для EPUB и без новых зависимостей.
 *
 * Пара к `utils/zip.ts` (тот ZIP пишет): здесь разбирается центральный каталог,
 * читаются записи `STORED` и `DEFLATE` (`DecompressionStream('deflate-raw')`).
 *
 * Архив — недоверенный ввод, поэтому защита встроена в чтение:
 *  - лимиты на число записей и распакованный объём (ZIP-бомба);
 *  - имена с `..`, ведущим `/` или `\` отбрасываются (path traversal);
 *  - читаем только заявленные размеры: если распаковалось больше — ошибка.
 */

const ZIP_LIMITS = {
  maxEntries: 2_000,
  maxTotalBytes: 40 * 1024 * 1024,
  maxEntryBytes: 12 * 1024 * 1024,
} as const;

const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;

/** Ошибка чтения архива: текст готов к показу (EPUB не поддержан/битый). */
export class ZipReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipReadError';
  }
}

interface EntryRecord {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

export interface ZipArchive {
  /** Имена записей в порядке каталога (отфильтрованные и безопасные). */
  names: string[];
  has(name: string): boolean;
  readBytes(name: string): Promise<Uint8Array>;
  readText(name: string, encoding?: string): Promise<string>;
  /** Записи с заданным суффиксом (например, `.opf`). */
  namesBySuffix(suffix: string): string[];
}

/** Имя записи не должен выводить за пределы архива. */
function isSafeName(name: string): boolean {
  if (!name) return false;
  if (name.startsWith('/') || name.includes('\\')) return false;
  return !name.split('/').some(part => part === '..');
}

/** Находит End Of Central Directory, читая хвост архива. */
function findEocd(view: DataView): number {
  const minEocd = 22;
  const maxComment = 0xffff;
  const start = Math.max(0, view.byteLength - minEocd - maxComment);
  for (let offset = view.byteLength - minEocd; offset >= start; offset -= 1) {
    if (view.getUint32(offset, true) === SIG_EOCD) return offset;
  }
  return -1;
}

function parseCentralDirectory(view: DataView): EntryRecord[] {
  const eocd = findEocd(view);
  if (eocd < 0) throw new ZipReadError('Архив не похож на ZIP: нет оглавления.');

  const total = view.getUint16(eocd + 10, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (total > ZIP_LIMITS.maxEntries) {
    throw new ZipReadError('В архиве слишком много файлов — импорт остановлен.');
  }

  const decoder = new TextDecoder('utf-8');
  const entries: EntryRecord[] = [];
  let cursor = centralOffset;

  for (let i = 0; i < total; i += 1) {
    if (cursor + 46 > view.byteLength) break;
    if (view.getUint32(cursor, true) !== SIG_CENTRAL) break;

    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const nameStart = cursor + 46;
    const name = decoder.decode(
      new Uint8Array(view.buffer, view.byteOffset + nameStart, nameLength)
    );

    if (isSafeName(name)) {
      entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    }

    cursor = nameStart + nameLength + extraLength + commentLength;
  }

  return entries;
}

/**
 * Распаковка `deflate-raw`; отсутствие API — честное «не поддержано».
 *
 * Выход читается порциями и обрывается на `maxBytes`. `arrayBuffer()` целиком
 * нельзя: заголовок архива может заявить маленький размер, а поток раздуться до
 * гигабайт — проверка после чтения уже не спасёт память.
 */
async function inflateRaw(bytes: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  const Stream = (globalThis as { DecompressionStream?: typeof DecompressionStream })
    .DecompressionStream;
  if (typeof Stream !== 'function') {
    throw new ZipReadError(
      'Этот браузер не умеет распаковывать архивы книг. Сохраните книгу в FB2 или TXT.'
    );
  }
  // `slice()` даёт `Uint8Array<ArrayBuffer>` — требование `BlobPart`.
  const source = new Blob([bytes.slice()]).stream().pipeThrough(new Stream('deflate-raw'));
  const reader = source.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        throw new ZipReadError('Архив слишком велик после распаковки — импорт остановлен.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

/** Суммарный заявленный объём — проверка на ZIP-бомбу до распаковки. */
function assertArchiveBudget(entries: EntryRecord[]): void {
  let total = 0;
  for (const entry of entries) {
    if (entry.uncompressedSize > ZIP_LIMITS.maxEntryBytes) {
      throw new ZipReadError('Файл внутри архива слишком велик — импорт остановлен.');
    }
    total += entry.uncompressedSize;
  }
  if (total > ZIP_LIMITS.maxTotalBytes) {
    throw new ZipReadError('Архив слишком велик после распаковки — импорт остановлен.');
  }
}

/**
 * Читает ZIP-архив. Бросает `ZipReadError` с русским текстом: вызывающий код
 * показывает его инлайном и не разбирает сообщение.
 */
export async function readZip(buffer: ArrayBuffer): Promise<ZipArchive> {
  const view = new DataView(buffer);
  const entries = parseCentralDirectory(view);
  assertArchiveBudget(entries);

  const byName = new Map(entries.map(entry => [entry.name, entry]));
  const decoder = new TextDecoder('utf-8');

  const readBytes = async (name: string): Promise<Uint8Array> => {
    const entry = byName.get(name);
    if (!entry) throw new ZipReadError(`В архиве нет файла ${name}.`);
    const header = entry.localOffset;
    if (header + 30 > view.byteLength) throw new ZipReadError('Архив повреждён.');

    const nameLength = view.getUint16(header + 26, true);
    const extraLength = view.getUint16(header + 28, true);
    const dataStart = header + 30 + nameLength + extraLength;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > view.byteLength) throw new ZipReadError('Архив повреждён.');

    const raw = new Uint8Array(view.buffer, view.byteOffset + dataStart, entry.compressedSize);
    let output: Uint8Array;
    if (entry.method === METHOD_STORED) output = raw;
    else if (entry.method === METHOD_DEFLATE) {
      // Заявленный размер — жёсткий потолок потока; нулевой у непустой записи
      // считаем подозрительным и ограничиваем общим лимитом записи.
      const limit =
        entry.uncompressedSize > 0
          ? Math.min(entry.uncompressedSize, ZIP_LIMITS.maxEntryBytes)
          : ZIP_LIMITS.maxEntryBytes;
      output = await inflateRaw(raw, limit);
    } else throw new ZipReadError('Архив сжат методом, который не поддержан.');

    // Распаковалось больше заявленного — это бомба, а не книга.
    if (output.length > entry.uncompressedSize && entry.method !== METHOD_STORED) {
      throw new ZipReadError('Архив слишком велик после распаковки — импорт остановлен.');
    }
    if (output.length > ZIP_LIMITS.maxEntryBytes) {
      throw new ZipReadError('Файл внутри архива слишком велик — импорт остановлен.');
    }
    return output;
  };

  return {
    names: entries.map(entry => entry.name),
    has: name => byName.has(name),
    readBytes,
    readText: async (name, encoding = 'utf-8') => {
      const bytes = await readBytes(name);
      try {
        return new TextDecoder(encoding).decode(bytes);
      } catch {
        return decoder.decode(bytes);
      }
    },
    namesBySuffix: suffix => entries.filter(entry => entry.name.endsWith(suffix)).map(e => e.name),
  };
}
