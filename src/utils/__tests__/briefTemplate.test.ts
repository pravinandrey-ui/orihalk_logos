import { describe, expect, it } from 'vitest';
import { buildBriefFillTemplate } from '../briefTemplate';
import { BRIEF_SECTIONS, countRecognizedComponents, parseCreativeBrief } from '../../types/creativeBrief';

/**
 * Шаблон замысла **под книгу**: роль и требования, шапка с контекстом, подсказка
 * по каждому блоку и те же семь меток, что ждёт разборщик. Тела разделов пустые —
 * это скелет для заполнения, а не бриф.
 */
describe('buildBriefFillTemplate', () => {
  it('несёт шапку с названием и жанром книги', () => {
    const template = buildBriefFillTemplate({ title: 'Тишина над маяком', genre: 'Мистика' });

    expect(template).toContain('Книга: «Тишина над маяком»');
    expect(template).toContain('жанр: Мистика');
  });

  it('содержит все семь меток и подсказки разделов', () => {
    const template = buildBriefFillTemplate({ title: 'Книга' });

    for (const section of BRIEF_SECTIONS) {
      expect(template, `нет метки ${section.marker}`).toContain(section.marker);
      const hint = section.hint.charAt(0).toLowerCase() + section.hint.slice(1);
      expect(template, `нет подсказки блока ${section.marker}`).toContain(hint);
    }
  });

  it('просит роль, формат и запрет на противоречия', () => {
    const template = buildBriefFillTemplate({ title: 'Книга' });

    expect(template).toContain('литературный редактор и соавтор');
    expect(template).toContain('Ответь строго семью блоками');
    expect(template).toContain('Не придумывай факты, противоречащие жанру и тону книги.');
    expect(template).toContain('Формат ответа:');
  });

  it('разбирается в «ноль распознанных» — это скелет, а не бриф', () => {
    const template = buildBriefFillTemplate({
      title: 'Тишина над маяком',
      genre: 'Мистика',
      tone: 'сухо, короткими фразами',
    });
    const parsed = parseCreativeBrief(template);

    expect(countRecognizedComponents(parsed)).toBe(0);
  });

  it('без контекста остаётся нейтральным шаблоном', () => {
    const template = buildBriefFillTemplate();

    expect(template).not.toContain('Книга:');
    expect(template.startsWith('Ты — литературный редактор')).toBe(true);
    // Скелет ответа — всегда в конце: метки идут в порядке реестра.
    const firstMarker = template.indexOf(BRIEF_SECTIONS[0].marker);
    expect(firstMarker).toBeGreaterThan(template.indexOf('Формат ответа:'));
  });
});
