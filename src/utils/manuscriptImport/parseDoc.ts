/**
 * Старый бинарный Word (.doc, Word 97–2003) → текст.
 *
 * Файл — OLE2/CFB-контейнер: в потоках `WordDocument` и `0Table`/`1Table`
 * лежит текст и таблица фрагментов (piece table). Здесь читаем только текст,
 * без вёрстки, как и в DOCX/ODT: стили и картинки не переносятся, структуру
 * глав автор поправит в предпросмотре. Внешние конвертеры и сеть не нужны.
 */
import { BookImportError } from '../bookImport/limits';
import type { ParsedManuscript, ParseWarning } from './types';
import { warning } from './types';
import { splitChapters } from './splitChapters';
import { stripExtension } from './parsePlain';

interface DocParseOptions {
  fileName: string;
  bytes: number;
}

interface CfbStream {
  name: string;
  size: number;
  startSector: number;
}

const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN = 0xfffffffe;
const FREE_SECTOR = 0xffffffff;

function u16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}
function u32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

/** Читает OLE2/CFB-контейнер и возвращает его потоки. */
function readCfbStreams(buffer: ArrayBuffer): Map<string, Uint8Array> {
  const view = new DataView(buffer);
  if (buffer.byteLength < 512) throw new BookImportError('doc-broken');
  for (let index = 0; index < CFB_SIGNATURE.length; index += 1) {
    if (view.getUint8(index) !== CFB_SIGNATURE[index]) throw new BookImportError('doc-broken');
  }
  const sectorShift = u16(view, 0x1e);
  const miniShift = u16(view, 0x20);
  if (sectorShift < 7 || sectorShift > 16 || miniShift > sectorShift) {
    throw new BookImportError('doc-broken');
  }
  const sectorSize = 1 << sectorShift;
  const miniSectorSize = 1 << miniShift;
  const firstDirSector = u32(view, 0x30);
  const miniCutoff = u32(view, 0x38);
  const firstMiniFatSector = u32(view, 0x3c);
  const numMiniFatSectors = u32(view, 0x40);
  const firstDifatSector = u32(view, 0x44);
  const numDifatSectors = u32(view, 0x48);

  const sector = (id: number): Uint8Array => {
    const start = (id + 1) * sectorSize;
    const end = start + sectorSize;
    if (id < 0 || start < 0 || end > buffer.byteLength) {
      throw new BookImportError('doc-broken');
    }
    return new Uint8Array(buffer, start, sectorSize);
  };

  const fatSectorIds: number[] = [];
  for (let index = 0; index < 109; index += 1) {
    const id = u32(view, 0x4c + index * 4);
    if (id !== FREE_SECTOR) fatSectorIds.push(id);
  }
  let difatSector = firstDifatSector;
  for (let step = 0; step < numDifatSectors && difatSector !== END_OF_CHAIN && difatSector !== FREE_SECTOR; step += 1) {
    const data = sector(difatSector);
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let index = 0; index < sectorSize / 4 - 1; index += 1) {
      const id = dv.getUint32(index * 4, true);
      if (id !== FREE_SECTOR) fatSectorIds.push(id);
    }
    difatSector = dv.getUint32(sectorSize - 4, true);
  }

  const fat: number[] = [];
  for (const id of fatSectorIds) {
    const data = sector(id);
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let index = 0; index < sectorSize / 4; index += 1) {
      fat.push(dv.getUint32(index * 4, true));
    }
  }

  const readFatChain = (start: number, size?: number): Uint8Array => {
    const parts: Uint8Array[] = [];
    let current = start;
    let total = 0;
    const seen = new Set<number>();
    while (current !== END_OF_CHAIN && current !== FREE_SECTOR && total < (size ?? Infinity)) {
      if (current < 0 || current >= fat.length || seen.has(current)) {
        throw new BookImportError('doc-broken');
      }
      seen.add(current);
      const data = sector(current);
      parts.push(data);
      total += data.byteLength;
      current = fat[current];
    }
    const result = new Uint8Array(size !== undefined ? Math.min(size, total) : total);
    let offset = 0;
    for (const part of parts) {
      const take = Math.min(part.byteLength, result.length - offset);
      if (take <= 0) break;
      result.set(part.subarray(0, take), offset);
      offset += take;
    }
    return result;
  };

  const dirData = readFatChain(firstDirSector);
  const entries: CfbStream[] = [];
  let root: CfbStream | null = null;
  for (let offset = 0; offset + 128 <= dirData.length; offset += 128) {
    const dv = new DataView(dirData.buffer, dirData.byteOffset + offset, 128);
    const type = dv.getUint8(0x42);
    if (type !== 2 && type !== 5) continue;
    const nameLength = dv.getUint16(0x40, true);
    let name = '';
    for (let index = 0; index < Math.min(64, Math.max(0, nameLength - 2)); index += 2) {
      const code = dv.getUint16(index, true);
      if (code === 0) break;
      name += String.fromCharCode(code);
    }
    const low = dv.getUint32(0x78, true);
    const high = dv.getUint32(0x7c, true);
    const size = high > 0 ? Number.MAX_SAFE_INTEGER : low;
    const entry = { name, size, startSector: dv.getUint32(0x74, true) };
    entries.push(entry);
    if (type === 5) root = entry;
  }

  const miniFats: number[] = [];
  if (numMiniFatSectors > 0 && firstMiniFatSector !== END_OF_CHAIN) {
    const miniFatData = readFatChain(firstMiniFatSector);
    const dv = new DataView(miniFatData.buffer, miniFatData.byteOffset, miniFatData.byteLength);
    for (let index = 0; index + 4 <= miniFatData.length; index += 4) {
      miniFats.push(dv.getUint32(index, true));
    }
  }
  const miniStream = root && root.size > 0 ? readFatChain(root.startSector, root.size) : new Uint8Array();

  const readMiniChain = (start: number, size: number): Uint8Array => {
    const result = new Uint8Array(size);
    let current = start;
    let offset = 0;
    const seen = new Set<number>();
    while (current !== END_OF_CHAIN && current !== FREE_SECTOR && offset < size) {
      if (current < 0 || seen.has(current)) throw new BookImportError('doc-broken');
      seen.add(current);
      const miniStart = current * miniSectorSize;
      const miniEnd = miniStart + miniSectorSize;
      if (miniEnd > miniStream.length) throw new BookImportError('doc-broken');
      const take = Math.min(miniSectorSize, size - offset);
      result.set(miniStream.subarray(miniStart, miniStart + take), offset);
      offset += take;
      current = miniFats[current] ?? END_OF_CHAIN;
    }
    return result;
  };

  const streams = new Map<string, Uint8Array>();
  for (const entry of entries) {
    if (entry.name === 'Root Entry') continue;
    const data =
      entry.size < miniCutoff
        ? readMiniChain(entry.startSector, entry.size)
        : readFatChain(entry.startSector, entry.size);
    streams.set(entry.name, data);
  }
  return streams;
}

/** CLX из потока таблицы: CP-массив и PCD-записи с ссылками на текст. */
interface Piece {
  cpStart: number;
  cpEnd: number;
  fc: number;
  compressed: boolean;
}

function readPieces(table: Uint8Array, fcClx: number, lcbClx: number): Piece[] {
  if (fcClx < 0 || lcbClx <= 0 || fcClx + lcbClx > table.length) {
    throw new BookImportError('doc-broken');
  }
  const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const end = fcClx + lcbClx;
  let pos = fcClx;
  let pcdtStart = -1;
  let pcdtLength = 0;
  while (pos < end) {
    const kind = table[pos];
    if (kind === 1) {
      if (pos + 3 > end) break;
      const cb = view.getUint16(pos + 1, true);
      pos += 3 + cb;
    } else if (kind === 2) {
      if (pos + 5 > end) break;
      pcdtStart = pos + 5;
      pcdtLength = view.getUint32(pos + 1, true);
      break;
    } else {
      break;
    }
  }
  if (pcdtStart < 0 || pcdtLength < 4 || pcdtStart + pcdtLength > table.length) {
    throw new BookImportError('doc-broken');
  }
  const count = Math.floor((pcdtLength - 4) / 12);
  if (count <= 0) return [];
  const cpsStart = pcdtStart;
  const pcdStart = cpsStart + (count + 1) * 4;
  const pieces: Piece[] = [];
  for (let index = 0; index < count; index += 1) {
    const cpStart = view.getUint32(cpsStart + index * 4, true);
    const cpEnd = view.getUint32(cpsStart + (index + 1) * 4, true);
    const rawFc = view.getUint32(pcdStart + index * 8 + 2, true);
    const compressed = (rawFc & 0x40000000) !== 0;
    const fc = (rawFc & 0x3fffffff) >>> 0;
    pieces.push({
      cpStart,
      cpEnd,
      fc: compressed ? Math.floor(fc / 2) : fc,
      compressed,
    });
  }
  return pieces;
}

function decodeCompressed(bytes: Uint8Array): string {
  try {
    return new TextDecoder('windows-1251').decode(bytes);
  } catch {
    return Array.from(bytes, code => String.fromCharCode(code)).join('');
  }
}

function decodeUtf16(bytes: Uint8Array): string {
  let result = '';
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    result += String.fromCharCode(bytes[index] | (bytes[index + 1] << 8));
  }
  return result;
}

/** Убирает управляющие поля Word и превращает маркеры абзацев в переносы. */
function cleanWordText(raw: string): string {
  let result = '';
  let fieldDepth = 0;
  for (const char of raw) {
    if (char === '\u0013') {
      fieldDepth += 1;
      continue;
    }
    if (char === '\u0014') {
      if (fieldDepth > 0) fieldDepth -= 1;
      continue;
    }
    if (char === '\u0015') continue;
    if (fieldDepth > 0) {
      // Код поля (гиперссылка, оглавление) — не текст книги; результат поля
      // после \u0014 читаем как обычный текст.
      if (char === '\u0014') fieldDepth = 0;
      continue;
    }
    if (char === '\r') result += '\n\n';
    else if (char === '\u000b' || char === '\u000c') result += '\n';
    else if (char === '\u0007') result += '\n';
    else if (char === '\u0000' || char === '\u0002') continue;
    else result += char;
  }
  return result
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function unsupportedWarnings(text: string): ParseWarning[] {
  const warnings: ParseWarning[] = [];
  let hasObject = false;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 1 || code === 8) {
      hasObject = true;
      break;
    }
  }
  if (hasObject) {
    warnings.push(
      warning(
        'unsupported-content',
        'Рисунки и объекты из DOC не импортируются: в книгу едет только текст.'
      )
    );
  }
  return warnings;
}

export async function parseDoc(
  buffer: ArrayBuffer,
  options: DocParseOptions
): Promise<ParsedManuscript> {
  const streams = readCfbStreams(buffer);
  const word = streams.get('WordDocument');
  if (!word || word.length < 0x01aa) throw new BookImportError('doc-broken');
  const wordView = new DataView(word.buffer, word.byteOffset, word.byteLength);
  if (u16(wordView, 0) !== 0xa5ec) throw new BookImportError('doc-broken');
  const flags = u16(wordView, 0x0a);
  const tableName = flags & 0x0200 ? '1Table' : '0Table';
  const table = streams.get(tableName) ?? streams.get('0Table') ?? streams.get('1Table');
  if (!table) throw new BookImportError('doc-broken');
  const fcClx = u32(wordView, 0x01a2);
  const lcbClx = u32(wordView, 0x01a6);
  const pieces = readPieces(table, fcClx, lcbClx);
  let raw = '';
  for (const piece of pieces) {
    const length = Math.max(0, piece.cpEnd - piece.cpStart);
    if (piece.compressed) {
      const bytes = word.subarray(piece.fc, piece.fc + length);
      raw += decodeCompressed(bytes);
    } else {
      const bytes = word.subarray(piece.fc, piece.fc + length * 2);
      raw += decodeUtf16(bytes);
    }
  }
  const text = cleanWordText(raw);
  const warnings = unsupportedWarnings(raw);
  const { chapters, warnings: parsedWarnings, markup } = splitChapters(text, {
    format: 'doc',
    fallbackFirstTitle: stripExtension(options.fileName),
  });
  warnings.push(...parsedWarnings);
  if (chapters.length === 0) {
    warnings.push(warning('empty-document', 'В DOC не нашлось текста книги.'));
  }
  return {
    format: 'doc',
    fileName: options.fileName,
    suggestedTitle: stripExtension(options.fileName),
    chapters,
    markup,
    warnings,
    bytes: options.bytes,
    chars: chapters.reduce((sum, chapter) => sum + chapter.text.length, 0),
  };
}
