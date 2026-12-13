import { describe, expect, it } from 'vitest';
import {
  applyBriefDoctorAnswers,
  buildBriefDoctor,
  checkBriefAnswer,
  upsertBriefSection,
} from '../briefDoctor';
import { parseCreativeBrief } from '../../types/creativeBrief';

describe('buildBriefDoctor', () => {
  it('возвращает вопросы по красной зоне и финалу', () => {
    const report = buildBriefDoctor(
      parseCreativeBrief('## КОНФЛИКТ\nМесть за отца.\n## ФИНАЛ\nГерой побеждает.')
    );
    expect(report.ok).toBe(false);
    expect(report.gaps.map(gap => gap.key)).toEqual([
      'mechanism',
      'rules',
      'cost',
      'game',
      'finale-price',
    ]);
    expect(report.questions).toHaveLength(5);
    expect(report.questions.join(' ')).toContain('Что в мире работает не так');
  });

  it('не задаёт вопросов, когда красная зона и цена финала на месте', () => {
    const report = buildBriefDoctor(
      parseCreativeBrief(
        [
          '## МЕХАНИЗМ',
          'Город платит временем за память.',
          '## ПРАВИЛА',
          'Нельзя вернуть чужое.',
          '## ЦЕНА',
          'Каждый платит часами жизни.',
          '## ИГРА',
          'Торг за воспоминания.',
          '## ФИНАЛ',
          'Герой выбирает забыть брата и теряет его имя.',
        ].join('\n')
      )
    );
    expect(report.ok).toBe(true);
    expect(report.questions).toEqual([]);
  });

  it('для пустого брифа не выдумывает вопросы без полей', () => {
    expect(buildBriefDoctor(null)).toEqual({ ok: false, gaps: [], questions: [] });
  });

  it('цена финала распознаётся по «жертвует» и «лишается»', () => {
    for (const finale of [
      'Герой жертвует собой, чтобы город жил.',
      'Он лишается трона и уходит.',
    ]) {
      const report = buildBriefDoctor(
        parseCreativeBrief(
          [
            '## МЕХАНИЗМ',
            'Город платит временем.',
            '## ПРАВИЛА',
            'Нельзя вернуть чужое.',
            '## ЦЕНА',
            'Платит часами.',
            '## ИГРА',
            'Торг за память.',
            '## ФИНАЛ',
            finale,
          ].join('\n')
        )
      );
      expect(report.ok, finale).toBe(true);
    }
  });
});

describe('ответы доктора в бриф', () => {
  it('добавляет новый раздел и заменяет существующий', () => {
    const raw = '## КОНФЛИКТ\nМесть.\n\n## ФИНАЛ\nПобеда.';
    const withMechanism = upsertBriefSection(raw, 'mechanism', 'Город платит временем.');
    expect(withMechanism).toContain('## МЕХАНИЗМ\nГород платит временем.');
    expect(withMechanism).toContain('## КОНФЛИКТ\nМесть.');

    const withFinale = upsertBriefSection(withMechanism, 'finale', 'Герой теряет имя брата.');
    expect(withFinale).toContain('## ФИНАЛ\nГерой теряет имя брата.');
    expect(withFinale).not.toContain('Победа.');
  });

  it('применяет ответы по ключам: finale-price дописывается, а не стирает финал', () => {
    const raw = '## КОНФЛИКТ\nМесть.\n## ФИНАЛ\nПобеда.';
    const next = applyBriefDoctorAnswers(raw, {
      mechanism: 'Город платит временем.',
      'finale-price': 'Герой теряет имя брата.',
    });
    expect(next).toContain('## МЕХАНИЗМ');
    expect(next).toContain('## ФИНАЛ\nПобеда.');
    expect(next).toContain('Герой теряет имя брата.');
  });

  it('заменяет раздел по синониму, не съедая соседний', () => {
    const raw = '## МЕХАНИЗМ\n\nПРАВИЛА: Нельзя возвращать чужое.\n\n## ФИНАЛ\nПобеда.';
    const next = upsertBriefSection(raw, 'mechanism', 'Город платит временем.');
    expect(next).toContain('## МЕХАНИЗМ\nГород платит временем.');
    expect(next).toContain('ПРАВИЛА: Нельзя возвращать чужое.');
    expect(next).toContain('## ФИНАЛ\nПобеда.');
  });

  it('ответ с меткой внутри не создаёт новый раздел и не съедает соседний', () => {
    const raw = '## КОНФЛИКТ\nМесть.\n## МЕХАНИЗМ\n\n## ЦЕНА\nПлатит часами.';
    const next = applyBriefDoctorAnswers(raw, {
      mechanism: 'Город платит временем.\nЦена: каждое заклинание стирает память.',
      cost: 'Платит годами жизни.',
    });
    expect(next).toContain('Город платит временем.');
    expect(next).toContain('каждое заклинание стирает память');
    expect(next).toContain('## ЦЕНА\nПлатит годами жизни.');
  });

  it('критерий ответа: короткий или без цены не принят, конкретный принят', () => {
    expect(checkBriefAnswer('cost', 'Он платит.').accepted).toBe(false);
    expect(checkBriefAnswer('cost', 'Сомов теряет право вернуться в архив.').accepted).toBe(true);
    expect(checkBriefAnswer('mechanism', 'Магия есть.').accepted).toBe(false);
    expect(
      checkBriefAnswer('mechanism', 'Магия работает только за память; нельзя колдовать дважды.')
        .accepted
    ).toBe(true);
    expect(checkBriefAnswer('finale-price', 'Он побеждает.').accepted).toBe(false);
    expect(checkBriefAnswer('finale-price', 'Он отдаёт копию и теряет право вернуться.').accepted).toBe(
      true
    );
  });

  it('неизвестному ключу критерий не мешает', () => {
    expect(checkBriefAnswer('characters', 'Сомов, Дорн, Ирис.').accepted).toBe(true);
  });
});
