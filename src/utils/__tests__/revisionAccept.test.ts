import { describe, it, expect } from 'vitest';
import { acceptRevision, REVISION_SHRINK_LIMIT } from '../revisionAccept';
import type { RevisionIntegrityReport } from '../revisionIntegrity';

/**
 * Правило «писать ли ответ ревизии в главу».
 *
 * Тест держит три обещания пакета E: промах якорей ничего не пишет, сырой ответ
 * и сильное ужатие становятся предложением, а обычная правка проходит молча.
 */

const ORIGINAL =
  'Тьма сгущалась над лесом, и фонарь погас. Виктор шагнул в темноту и услышал вой.';

describe('acceptRevision', () => {
  it('применяет правки, которые сошлись и не ужали главу', () => {
    const verdict = acceptRevision({
      original: ORIGINAL,
      revised: ORIGINAL.replace('фонарь погас', 'фонарь захлебнулся и умер'),
      aborted: false,
      parsedAsPatches: true,
    });

    expect(verdict.decision).toBe('apply');
    expect(verdict.message).toBe('');
  });

  it('отказывает, когда якоря не сошлись, и называет причину', () => {
    const verdict = acceptRevision({
      original: ORIGINAL,
      revised: ORIGINAL,
      aborted: true,
      parsedAsPatches: true,
      failed: [{ find: 'Такой фразы нет совсем', reason: 'цитата не найдена в тексте' }],
    });

    expect(verdict.decision).toBe('reject');
    expect(verdict.message).toContain('Правки не применились');
    expect(verdict.message).toContain('цитата не найдена в тексте');
    expect(verdict.reasons).toHaveLength(1);
  });

  it('отказывает на пустом ответе', () => {
    const verdict = acceptRevision({
      original: ORIGINAL,
      revised: '   ',
      aborted: false,
      parsedAsPatches: true,
    });

    expect(verdict.decision).toBe('reject');
    expect(verdict.message).toContain('пустой ответ');
  });

  it('предлагает сырой ответ модели, а не пишет его в главу', () => {
    const verdict = acceptRevision({
      original: ORIGINAL,
      revised: 'Вот исправленная глава целиком…',
      aborted: false,
      parsedAsPatches: false,
    });

    expect(verdict.decision).toBe('propose');
    expect(verdict.message).toContain('не патчи');
  });

  it('предлагает правку, которая ужала главу ниже порога', () => {
    const verdict = acceptRevision({
      original: ORIGINAL,
      revised: 'Тьма сгущалась.',
      aborted: false,
      parsedAsPatches: true,
    });

    expect(verdict.decision).toBe('propose');
    expect(verdict.reasons[0]).toContain(`${Math.round(REVISION_SHRINK_LIMIT * 100)}%`);
  });

  it('ужатие ровно до порога — ещё не повод предлагать', () => {
    // Длина «по буквам»: пробелы и переносы не считаются, иначе форматирование
    // выглядело бы ужатием.
    const original = 'а'.repeat(100);
    const revised = 'а'.repeat(Math.ceil(100 * REVISION_SHRINK_LIMIT));

    const verdict = acceptRevision({
      original,
      revised,
      aborted: false,
      parsedAsPatches: true,
    });

    expect(verdict.decision).toBe('apply');
  });

  it('отказывает на оборванном/повреждённом JSON-ответе патчей', () => {
    const verdict = acceptRevision({
      original: ORIGINAL,
      revised: '{"replacements":[{"find":"Тьма сгущалась",',
      aborted: false,
      parsedAsPatches: true,
      malformed: true,
    });

    expect(verdict.decision).toBe('reject');
    expect(verdict.message).toContain('повреждён');
  });

  it('отказывает, когда транспорт сообщил об обрыве ответа', () => {
    const verdict = acceptRevision({
      original: ORIGINAL,
      revised: ORIGINAL.replace('фонарь погас', 'фонарь умер'),
      aborted: false,
      parsedAsPatches: true,
      truncatedResponse: true,
    });

    expect(verdict.decision).toBe('reject');
    expect(verdict.message).toContain('оборван');
  });

  it('не применяет правку, оборванную посреди фразы, даже если объём достаточный', () => {
    const original =
      'Тьма сгущалась над лесом, и фонарь погас. Виктор шагнул в темноту и услышал вой. Он остановился у старой сосны и прислушался.';
    const truncated =
      'Тьма сгущалась над лесом, и фонарь погас. Виктор шагнул в темноту и услышал вой. Он остановился у старой сосны и прислушался к';
    const verdict = acceptRevision({
      original,
      revised: truncated,
      aborted: false,
      parsedAsPatches: true,
    });

    expect(verdict.decision).toBe('reject');
    expect(verdict.message).toContain('оборвала');
    expect(verdict.reasons[0]).toContain('обрыв');
  });

  it('отказывает, когда ревизия ломает целостность и требует полной переработки', () => {
    const integrity: RevisionIntegrityReport = {
      ok: false,
      requiresWholePass: true,
      issues: [
        {
          kind: 'dependent-fact',
          severity: 'P0',
          message: 'Факт «вторая страница» изменён без зависимого абзаца',
        },
      ],
    };
    const verdict = acceptRevision({
      original: ORIGINAL,
      revised: ORIGINAL,
      aborted: false,
      parsedAsPatches: true,
      integrity,
    });

    expect(verdict.decision).toBe('reject');
    expect(verdict.message).toContain('целостность');
    expect(verdict.reasons[0]).toContain('вторая страница');
    // Ручной диалог может показать текст и спросить подтверждение; headless-прогон
    // этот флаг не читает и по-прежнему ничего не пишет.
    expect(verdict.integrityBlocked).toBe(true);
  });
});
