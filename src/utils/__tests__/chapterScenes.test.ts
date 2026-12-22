import { describe, it, expect } from 'vitest';
import {
  contentRevision,
  findSelectionRange,
  insertSceneBreakBeforeSelection,
  joinSceneTexts,
  mergeSceneWithNext,
  sceneCount,
  scenePreview,
  sceneTexts,
  splitChapterAtSelection,
  splitSceneSegments,
} from '../chapterScenes';

describe('chapterScenes', () => {
  it('одна пустая или обычная глава — одна сцена', () => {
    expect(sceneCount('')).toBe(1);
    expect(sceneCount('Текст без разрывов')).toBe(1);
  });

  it('разбивает главу по строкам-разрывам, не теряя текст', () => {
    const content = 'Первая сцена.\n\n* * *\n\nВторая сцена.';
    const segments = splitSceneSegments(content);

    expect(segments).toHaveLength(2);
    expect(segments[0].text.trim()).toBe('Первая сцена.');
    expect(segments[1].text.trim()).toBe('Вторая сцена.');
    expect(sceneCount(content)).toBe(2);
  });

  it('подпись сцены берёт первую непустую строку и убирает разметку', () => {
    const [first] = splitSceneSegments('**Тихий маяк** светит.\nЕщё строка.');
    expect(scenePreview(first)).toBe('Тихий маяк светит.');
  });

  it('вставляет разрыв перед выделенным текстом', () => {
    const content = 'Начало. Середина. Конец.';
    const result = insertSceneBreakBeforeSelection(content, 'Середина.');
    expect(result).not.toBeNull();
    expect(sceneCount(result!.value)).toBe(2);
    expect(result!.value.replace(/\s+/g, ' ').trim()).toContain('Начало.');
    expect(result!.value).toContain('* * *');
  });

  it('не ставит разрыв, если выделение не найдено', () => {
    expect(insertSceneBreakBeforeSelection('Текст', 'нет такого')).toBeNull();
    expect(findSelectionRange('Текст', '   ')).toBeNull();
  });

  it('объединяет сцену со следующей, сохраняя оба текста', () => {
    const content = 'Первая.\n\n* * *\n\nВторая.';
    const merged = mergeSceneWithNext(content, 0);
    expect(merged).not.toBeNull();
    expect(sceneCount(merged!)).toBe(1);
    expect(merged).toContain('Первая.');
    expect(merged).toContain('Вторая.');
  });

  it('последнюю сцену не с чем объединять', () => {
    expect(mergeSceneWithNext('Первая.\n* * *\nВторая.', 1)).toBeNull();
  });

  it('делит главу на две части без потери символов', () => {
    const content = 'Первый абзац.\n\nВторой абзац.';
    const split = splitChapterAtSelection(content, 'Второй абзац.');
    expect(split).not.toBeNull();
    expect(split!.first + split!.second).toBe(content);
    expect(split!.first).not.toContain('Второй абзац.');
    expect(split!.second).toContain('Второй абзац.');
  });

  it('отклоняет неоднозначное выделение без диапазона', () => {
    const content = 'Утро. Да. Вечер. Да.';
    expect(findSelectionRange(content, 'Да.')).toBeNull();
    expect(splitChapterAtSelection(content, 'Да.')).toBeNull();
    expect(insertSceneBreakBeforeSelection(content, 'Да.')).toBeNull();
  });

  it('режет по точному диапазону второго вхождения', () => {
    const content = 'Утро. Да. Вечер. Да.';
    const at = content.lastIndexOf('Да.');
    const split = splitChapterAtSelection(content, { text: 'Да.', start: at, end: at + 3 });
    expect(split).not.toBeNull();
    expect(split!.first).toBe(content.slice(0, at));
    expect(split!.second).toBe('Да.');
    expect(split!.at).toBe(at);
  });

  it('режет по вхождению WYSIWYG, сохраняя разметку жирного', () => {
    const content = 'Утро. **Да.** Вечер. **Да.**';
    const at = content.lastIndexOf('**Да.**');
    const split = splitChapterAtSelection(content, { text: 'Да.', occurrence: 1 });
    expect(split).not.toBeNull();
    expect(split!.first).toBe(content.slice(0, at));
    expect(split!.second).toBe('**Да.**');

    const scene = insertSceneBreakBeforeSelection(content, { text: 'Да.', occurrence: 1 });
    expect(scene).not.toBeNull();
    expect(scene!.value.indexOf('* * *')).toBeGreaterThan(content.indexOf('Вечер.'));
  });

  it('отклоняет устаревший диапазон и отпечаток версии', () => {
    const content = 'Утро. Да.';
    expect(splitChapterAtSelection(content, { text: 'Да.', start: 0, end: 3 })).toBeNull();
    expect(
      splitChapterAtSelection(content, {
        text: 'Да.',
        start: 6,
        end: 9,
        revision: contentRevision(content) + 1,
      })
    ).toBeNull();
    expect(
      splitChapterAtSelection(content, {
        text: 'Да.',
        start: 6,
        end: 9,
        revision: contentRevision(content),
      })
    ).not.toBeNull();
  });

  it('sceneTexts не теряет текст сцен и отбрасывает пустые хвосты', () => {
    expect(sceneTexts('Первая.\n\n* * *\n\nВторая.\n\n* * *\n\n')).toEqual([
      'Первая.',
      'Вторая.',
    ]);
    expect(sceneTexts('')).toEqual([]);
  });

  it('joinSceneTexts собирает сцены через канонический разрыв', () => {
    const content = joinSceneTexts(['Первая.', 'Вторая.', 'Третья.']);
    expect(content).toBe('Первая.\n\n* * *\n\nВторая.\n\n* * *\n\nТретья.');
    expect(sceneTexts(content)).toEqual(['Первая.', 'Вторая.', 'Третья.']);
  });
});
