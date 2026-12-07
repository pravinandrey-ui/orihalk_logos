import { describe, it, expect } from 'vitest';
import type { Book } from '../../types/book';
import { auditPrompts, detectPromptBlocks } from '../promptAudit';

const bookWith = (min: number, max: number) =>
  ({ generationConfig: { chapterWordRange: { min, max } } }) as unknown as Book;

describe('auditPrompts', () => {
  it('чистый промпт не даёт замечаний', () => {
    const issues = auditPrompts({
      system: '[РОЛЬ]\nТы — редактор.\n\n[ОБЪЁМ]\nЦелевой объём: 500–1499 слов.',
      user: '[ИНСТРУКЦИЯ]\nНапиши главу.',
      book: bookWith(500, 1499),
    });

    expect(issues).toEqual([]);
  });

  it('находит расхождение объёма с настройками книги', () => {
    const issues = auditPrompts({
      system: '[ОБЪЁМ]\nОбъём: 2500–5000 слов.',
      user: '',
      book: bookWith(500, 1499),
    });

    const mismatch = issues.find(issue => issue.code === 'word-range-mismatch');
    expect(mismatch).toBeDefined();
    expect(mismatch?.section).toBe('system');
    expect(mismatch?.message).toContain('2500–5000');
    expect(mismatch?.message).toContain('500–1499');
  });

  it('не считает расхождением объёмы уровня агента', () => {
    const issues = auditPrompts({
      system: 'Объём плана: 250–450 слов. Каждый пункт отзыва — 40–80 слов.',
      user: '',
      book: bookWith(800, 1600),
    });

    expect(issues.filter(issue => issue.code === 'word-range-mismatch')).toEqual([]);
  });

  it('предупреждает о вставке фрагмента интерфейса', () => {
    const issues = auditPrompts({
      system: 'Нажми «Написать текст», затем «Непрерывная генерация».',
      user: 'Это внешний чат.',
      book: bookWith(800, 1600),
    });

    const noise = issues.filter(issue => issue.code === 'ui-noise');
    expect(noise).toHaveLength(2);
    expect(noise[0].message).toContain('Написать текст');
    expect(noise[0].message).toContain('Непрерывная генерация');
  });

  it('находит дублирование служебного блока', () => {
    const issues = auditPrompts({
      system: '[ОБЪЁМ]\nПервое правило.\n\n[ОБЪЁМ]\nВторое правило.',
      user: '',
      book: bookWith(800, 1600),
    });

    const duplicate = issues.find(issue => issue.code === 'duplicate-block');
    expect(duplicate).toBeDefined();
    expect(duplicate?.fragment).toBe('[ОБЪЁМ]');
  });

  it('эхо заголовка внутри прозы — не дубль', () => {
    // Реальный случай: Хранитель мира цитирует заголовок в тексте, и собранный
    // промпт получал ложное «[ОБЪЁМ] встречается 2 раза».
    const issues = auditPrompts({
      system: '[ОБЪЁМ]\nНапиши главу.\n\nМодель ответила: «вот [ОБЪЁМ] моей главы — 900 слов».',
      user: '',
      book: bookWith(800, 1600),
    });

    expect(issues.filter(issue => issue.code === 'duplicate-block')).toEqual([]);
  });

  it('не считает дублем одинаковый блок в инструкции и задании', () => {
    const issues = auditPrompts({
      system: '[ИНСТРУКЦИЯ]\nСистемная часть.',
      user: '[ИНСТРУКЦИЯ]\nЧасть задания.',
      book: bookWith(800, 1600),
    });

    expect(issues.filter(issue => issue.code === 'duplicate-block')).toEqual([]);
  });
});

describe('detectPromptBlocks', () => {
  it('перечисляет служебные блоки задания в порядке появления', () => {
    const blocks = detectPromptBlocks(
      '[КОНЦЕПЦИЯ КНИГИ]\n...\n\n[ПЛАН ГЛАВЫ 3: «Имя»]\n...\n\n[ИНСТРУКЦИЯ]\n...'
    );

    expect(blocks).toEqual(['КОНЦЕПЦИЯ КНИГИ', 'ИНСТРУКЦИЯ']);
  });

  it('возвращает пустой массив для текста без блоков', () => {
    expect(detectPromptBlocks('Просто текст без служебных заголовков.')).toEqual([]);
  });

  it('заголовок внутри строки блоком не считается', () => {
    expect(detectPromptBlocks('Цитата: «вот [ОБЪЁМ] моей главы» — эхо модели.')).toEqual([]);
  });
});
