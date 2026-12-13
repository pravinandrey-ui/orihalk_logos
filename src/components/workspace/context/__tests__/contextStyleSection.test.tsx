import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { makeBook, makeChapter } from '../../../../test/factories';
import type { ChapterStyleFeedback } from '../../../../types/styleFeedback';
import { ContextStyleSection } from '../ContextStyleSection';

/**
 * Счётчики секции считают то, что реально уходит в промпт.
 *
 * Markup-тест без jsdom (docs/TESTING.md §2): `renderToStaticMarkup` отдаёт
 * разметку, а инварианты здесь текстовые — подпись кнопки и её доступность.
 */

function render(feedback: ChapterStyleFeedback): string {
  const chapter = makeChapter({ styleFeedback: feedback });
  const book = makeBook({ chapters: [chapter] });
  return renderToStaticMarkup(<ContextStyleSection book={book} chapter={chapter} />);
}

/** Открывающий тег кнопки, в подписи которой есть `label`. */
function buttonTag(markup: string, label: string): string {
  const textIndex = markup.indexOf(label);
  expect(textIndex, label).toBeGreaterThanOrEqual(0);
  const from = markup.lastIndexOf('<button', textIndex);
  const to = markup.indexOf('>', textIndex);
  return markup.slice(from, to + 1);
}

/** Атрибут `disabled`, а не одноимённый класс `disabled:opacity-50`. */
function isDisabled(tag: string): boolean {
  return /\sdisabled(?:=""|\s|>)/.test(tag);
}

describe('ContextStyleSection', () => {
  it('не считает перенесённые в стиль книги заметки в кнопке ревизии', () => {
    const markup = render({
      marks: [
        {
          id: 'mark-actual',
          verdict: 'bad',
          quote: 'Тьма сгущалась над лесом',
          note: 'Штамп финала',
          createdAt: 1,
        },
      ],
      notes: [
        {
          id: 'note-promoted',
          text: 'Больше действия в диалогах',
          createdAt: 2,
          promotedAt: 3,
        },
      ],
    });

    // В промпт уходит только плохая метка: заметка уже стала правилом книги.
    expect(buttonTag(markup, 'Переписать по замечаниям')).toContain(
      'Переписать по замечаниям (1)'
    );
    expect(markup).not.toContain('Переписать по замечаниям (2)');
    // Перенесённые пункты видны отдельной подписью, а не молча исчезают.
    expect(markup).toContain('data-testid="context-style-promoted-hint"');
    expect(markup).toContain('В стиле книги: 1');
  });

  it('собирает правила только при актуальных замечаниях, а не по применённым', () => {
    const stale = render({
      marks: [
        {
          id: 'mark-applied',
          verdict: 'bad',
          quote: 'Фонарь погас',
          note: 'Штамп в финале абзаца',
          createdAt: 1,
          appliedAt: 2,
        },
      ],
      notes: [{ id: 'note-orphaned', text: 'Больше действия', createdAt: 3, orphanedAt: 4 }],
    });
    const actual = render({
      marks: [],
      notes: [{ id: 'note-actual', text: 'Больше действия в диалогах', createdAt: 5 }],
    });

    expect(isDisabled(buttonTag(stale, 'Собрать правила стиля'))).toBe(true);
    expect(isDisabled(buttonTag(actual, 'Собрать правила стиля'))).toBe(false);
  });
});
