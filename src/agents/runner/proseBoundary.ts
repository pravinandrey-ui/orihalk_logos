/**
 * Граница ответа прозы.
 *
 * Модель (особенно локальная) любит оборвать главу посреди слова или реплики.
 * Раньше такой хвост попадал в книгу молча: редактор видел «Или я активи…» и
 * считал это авторским приёмом. Здесь — одна проверка и одна склейка, чтобы
 * дозапрос продолжал именно с места обрыва, а не начинал главу заново.
 *
 * Функции чистые: их проверяют без сети и без книги.
 */

/** Знаки, которыми может закончиться законченная фраза. */
const TERMINAL = /[.!?…»”"’)]$/u;

/** Хвост для промпта продолжения: последние абзацы, а не вся глава. */
const TAIL_MAX_CHARS = 2_600;

/** Минимальное совпадение для склейки: короче — это случайные слова. */
const OVERLAP_MIN_CHARS = 24;

/** Последний значимый символ текста или пустая строка. */
function lastChar(text: string): string {
  const trimmed = (text || '').trimEnd();
  return trimmed ? trimmed[trimmed.length - 1] : '';
}

/**
 * Текст закончился на границе предложения.
 *
 * `…` считаем границей: модель часто обрывает сцену многоточием осознанно.
 * Тире и запятая — не граница: это оборванная реплика или перечисление.
 */
export function endsAtSentenceBoundary(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return false;
  return TERMINAL.test(lastChar(trimmed));
}

/** Хвост главы для дозапроса: последние абзацы, обрезанные по границе слова. */
export function continuationTail(text: string, maxChars = TAIL_MAX_CHARS): string {
  const trimmed = (text || '').trim();
  if (trimmed.length <= maxChars) return trimmed;
  const slice = trimmed.slice(-maxChars);
  const cut = slice.indexOf(' ');
  return (cut >= 0 ? slice.slice(cut + 1) : slice).trim();
}

/** Нормализация для поиска перекрытия: пробелы и регистр не важны. */
function normalizeForOverlap(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Склейка продолжения с уже написанным.
 *
 * Модель иногда повторяет последнюю фразу, прежде чем продолжить. Ищем самое
 * длинное перекрытие «конец base — начало continuation» на границе слова и
 * убираем его. Если перекрытия нет — просто добавляем абзац.
 */
export function mergeContinuation(base: string, continuation: string): string {
  const left = (base || '').trimEnd();
  const right = (continuation || '').trim();
  if (!left) return right;
  if (!right) return left;

  const leftNorm = normalizeForOverlap(left);
  const rightNorm = normalizeForOverlap(right);
  const max = Math.min(leftNorm.length, rightNorm.length, 600);

  for (let size = max; size >= OVERLAP_MIN_CHARS; size -= 1) {
    const suffix = leftNorm.slice(-size);
    if (!rightNorm.startsWith(suffix)) continue;
    // Перекрытие должно начинаться на границе слова в оригинале, иначе
    // разрежем слово посередине.
    const originalStart = left.length - size;
    if (originalStart > 0 && !/\s/.test(left[originalStart - 1])) continue;
    return `${left}\n\n${right.slice(size).trimStart()}`;
  }
  return `${left}\n\n${right}`;
}

/**
 * Причина, по которой текст нельзя считать законченным.
 *
 * `null` — всё в порядке. Строка — человекочитаемая причина для статуса/ошибки.
 */
export function proseBoundaryProblem(text: string): string | null {
  const trimmed = (text || '').trim();
  if (!trimmed) return 'модель вернула пустой текст';
  if (endsAtSentenceBoundary(trimmed)) return null;
  const tail = trimmed.slice(-80);
  return `ответ оборван: «…${tail}»`;
}
