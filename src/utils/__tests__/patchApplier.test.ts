import { describe, it, expect } from 'vitest';
import {
  MIN_PATCH_ANCHOR,
  applyRevisionPatches,
  parseRevisionPatches,
  type RevisionPatch,
} from '../patchApplier';

const SOURCE =
  'Она вошла в комнату и замерла. На столе лежал конверт.\n\n«Кто его принёс?» — спросила она.';

const patch = (find: string, replace: string): RevisionPatch => ({ find, replace });

describe('applyRevisionPatches', () => {
  it('применяет точное совпадение и меняет только цитату', () => {
    const result = applyRevisionPatches(SOURCE, [
      patch('На столе лежал конверт.', 'На столе лежал запечатанный конверт.'),
    ]);

    expect(result.aborted).toBe(false);
    expect(result.applied).toHaveLength(1);
    expect(result.text).toContain('На столе лежал запечатанный конверт.');
    // Соседние предложения не тронуты.
    expect(result.text).toContain('Она вошла в комнату и замерла.');
    expect(result.text).toContain('«Кто его принёс?» — спросила она.');
  });

  it('находит цитату с «плывущими» кавычками, тире и пробелами', () => {
    const result = applyRevisionPatches(SOURCE, [
      patch('"Кто его принёс?" - спросила она.', '"Кто это принёс?" — спросила она.'),
    ]);

    expect(result.aborted).toBe(false);
    // Заменяется весь найденный фрагмент — включая кавычки исходника.
    expect(result.text).toContain('"Кто это принёс?" — спросила она.');
    expect(result.text).toContain('Она вошла в комнату и замерла.');
  });

  it('отказывает, если замена подозрительно длинная', () => {
    const result = applyRevisionPatches(SOURCE, [
      patch('На столе лежал конверт.', 'x'.repeat(8001)),
    ]);
    expect(result.aborted).toBe(true);
    expect(result.text).toBe(SOURCE);
    expect(result.failed[0].reason).toContain('замена длиннее');
  });

  it('отказывает целиком, если якорь встречается дважды', () => {
    const doubled = 'Он молчал. Он молчал. И тогда она заговорила.';
    const result = applyRevisionPatches(doubled, [patch('Он молчал.', 'Он не отвечал.')]);

    expect(result.aborted).toBe(true);
    expect(result.applied).toHaveLength(0);
    expect(result.failed[0].reason).toContain('несколько раз');
    // Текст не изменился ни на символ.
    expect(result.text).toBe(doubled);
  });

  it('не применяет ничего, если один из якорей не найден', () => {
    const result = applyRevisionPatches(SOURCE, [
      patch('На столе лежал конверт.', 'На столе лежал запечатанный конверт.'),
      patch('Такой фразы в тексте нет вообще.', 'Что-то другое.'),
    ]);

    expect(result.aborted).toBe(true);
    expect(result.text).toBe(SOURCE);
    expect(result.failed).toHaveLength(1);
  });

  it('отклоняет пересекающиеся правки', () => {
    const result = applyRevisionPatches(SOURCE, [
      patch('Она вошла в комнату и замерла.', 'Она вбежала в комнату и замерла.'),
      patch('в комнату и замерла. На столе', 'в комнату. На столе'),
    ]);

    expect(result.aborted).toBe(true);
    expect(result.failed[0].reason).toContain('пересекается');
  });

  it('отклоняет слишком короткий якорь', () => {
    const result = applyRevisionPatches(SOURCE, [patch('Она', 'Героиня')]);

    expect(result.aborted).toBe(true);
    expect(result.failed[0].reason).toContain(String(MIN_PATCH_ANCHOR));
  });

  it('пустой список замен — не ошибка: текст остаётся как есть', () => {
    const result = applyRevisionPatches(SOURCE, []);

    expect(result).toEqual({ text: SOURCE, applied: [], failed: [], aborted: false });
  });

  it('применяет несколько правок, не сдвигая индексы', () => {
    const result = applyRevisionPatches(SOURCE, [
      patch('Она вошла в комнату и замерла.', 'Она вбежала в комнату и замерла.'),
      patch('«Кто его принёс?» — спросила она.', '«Кто его принёс?» — прошептала она.'),
    ]);

    expect(result.aborted).toBe(false);
    expect(result.applied).toHaveLength(2);
    expect(result.text).toContain('Она вбежала в комнату и замерла.');
    expect(result.text).toContain('— прошептала она.');
  });
});

describe('parseRevisionPatches', () => {
  it('разбирает контракт замен и снимает markdown-обёртку', () => {
    const raw = [
      '```json',
      '{"replacements":[{"find":"Она вошла в комнату","replace":"Она вбежала в комнату","reason":"темп"}]}',
      '```',
    ].join('\n');

    expect(parseRevisionPatches(raw)).toEqual({
      patches: [{ find: 'Она вошла в комнату', replace: 'Она вбежала в комнату', reason: 'темп' }],
      truncated: false,
    });
  });

  it('пустой список замен остаётся валидным ответом', () => {
    expect(parseRevisionPatches('{"replacements":[]}')).toEqual({ patches: [], truncated: false });
  });

  it('правки сверх лимита помечаются усечёнными, а не теряются молча', () => {
    const replacements = Array.from({ length: 45 }, (_, i) => ({
      find: `цитата номер ${i}`,
      replace: `правка номер ${i}`,
    }));

    const parsed = parseRevisionPatches(JSON.stringify({ replacements }));

    expect(parsed?.truncated).toBe(true);
    expect(parsed?.patches).toHaveLength(40);
  });

  it('не-JSON ответ возвращает null — вызывающий код считает его полным текстом', () => {
    expect(parseRevisionPatches('Она вошла в комнату и замерла.')).toBeNull();
  });

  it('JSON без ключа replacements — тоже не контракт патчей', () => {
    expect(parseRevisionPatches('{"title":"Глава","summary":"Итог"}')).toBeNull();
  });

  it('запись без строкового find — не контракт патчей: ответ уходит в полный текст', () => {
    const raw = '{"replacements":[{"find":42,"replace":"x"},{"find":"Она вошла","replace":"Она вбежала"}]}';

    // Схема описывает форму целиком: половина патчей — это не «почти контракт»,
    // а другой ответ. Он уходит автору предложением текста (`revisionAccept`),
    // а не теряется молча.
    expect(parseRevisionPatches(raw)).toBeNull();
  });

  it('причина необязательна', () => {
    const raw = '{"replacements":[{"find":"Она вошла в комнату","replace":"Она вбежала в комнату"}]}';

    expect(parseRevisionPatches(raw)).toEqual({
      patches: [{ find: 'Она вошла в комнату', replace: 'Она вбежала в комнату' }],
      truncated: false,
    });
  });

  it('лишние ключи не мешают: схема берёт только контракт', () => {
    const raw =
      '{"replacements":[{"find":"Она вошла в комнату","replace":"Она вбежала","note":"лишнее"}],"meta":"x"}';

    expect(parseRevisionPatches(raw)).toEqual({
      patches: [{ find: 'Она вошла в комнату', replace: 'Она вбежала' }],
      truncated: false,
    });
  });

  it('не-массив replacements — не контракт патчей', () => {
    expect(parseRevisionPatches('{"replacements":{"find":"a","replace":"b"}}')).toBeNull();
  });
});
