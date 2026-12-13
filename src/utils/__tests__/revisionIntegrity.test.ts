import { describe, expect, it } from 'vitest';
import { applyRevisionPatches, parseRevisionPatches } from '../patchApplier';
import { checkRevisionIntegrity } from '../revisionIntegrity';
import { NOVEL_CH1_EXCERPT } from './fixtures/novelCh1';

/**
 * Q1: целостность ревизии.
 *
 * Главный кейс — глава 1 «Повтора»: патч меняет описание второй страницы
 * согласия, а следующий абзац продолжает говорить о ней же. Точечная правка
 * здесь врёт, нужна полная переработка или список зависимых патчей.
 */
describe('checkRevisionIntegrity', () => {
  it('видит противоречие «вторая страница» внутри текста', () => {
    const report = checkRevisionIntegrity({
      original: NOVEL_CH1_EXCERPT,
      revised: NOVEL_CH1_EXCERPT,
      patches: [],
    });
    const issue = report.issues.find(item => item.kind === 'contradictory-subject');

    expect(issue).toBeDefined();
    expect(issue?.quote).toContain('Вторая страница');
    expect(report.requiresWholePass).toBe(false);
  });

  it('блокирует патч, который меняет документ, не обновив зависимый абзац', () => {
    const patch = {
      find: 'На втором — что получит взамен: курс для Славы, продление на неопределённый срок, приоритет в очереди, если очередь ещё будет.',
      replace: 'На втором — что останется: адрес перестанет быть адресом, поле будет исчерпано.',
    };
    const applied = applyRevisionPatches(NOVEL_CH1_EXCERPT, [patch]);
    const report = checkRevisionIntegrity({
      original: NOVEL_CH1_EXCERPT,
      revised: applied.text,
      patches: [patch],
    });
    const issue = report.issues.find(item => item.kind === 'dependent-fact');

    expect(issue).toBeDefined();
    expect(issue?.message).toContain('вторая страница');
    expect(report.requiresWholePass).toBe(true);
  });

  it('блокирует смену даты, если та же дата осталась в другом месте', () => {
    const original =
      'Курс Славы подтверждён до 07.11. До закрытия оставалось меньше месяца. В журнале та же дата — 07.11.';
    const patch = {
      find: 'Курс Славы подтверждён до 07.11.',
      replace: 'Курс Славы подтверждён до 08.11.',
    };
    const applied = applyRevisionPatches(original, [patch]);
    const report = checkRevisionIntegrity({
      original,
      revised: applied.text,
      patches: [patch],
    });

    expect(report.issues.some(item => item.kind === 'dependent-fact')).toBe(true);
    expect(report.requiresWholePass).toBe(true);
  });

  it('не трогает чистую точечную правку без зависимостей', () => {
    const original = 'Вера вошла в комнату. Она села у окна.';
    const patch = { find: 'Она села у окна.', replace: 'Она стояла у окна.' };
    const applied = applyRevisionPatches(original, [patch]);
    const report = checkRevisionIntegrity({
      original,
      revised: applied.text,
      patches: [patch],
    });

    expect(report.ok).toBe(true);
    expect(report.requiresWholePass).toBe(false);
  });
});

describe('parseRevisionPatches: расширенный контракт', () => {
  it('сохраняет preserve, dependsOn и scope', () => {
    const raw = JSON.stringify({
      replacements: [
        {
          find: 'На втором — что получит взамен',
          replace: 'На втором — что останется',
          reason: 'вторая страница противоречит следующему абзацу',
          preserve: ['курс для Славы', '07.11'],
          dependsOn: ['Вторая страница была хуже'],
          scope: 'paragraph',
        },
      ],
    });
    const parsed = parseRevisionPatches(raw);

    expect(parsed?.patches[0]).toMatchObject({
      preserve: ['курс для Славы', '07.11'],
      dependsOn: ['Вторая страница была хуже'],
      scope: 'paragraph',
    });
  });
});
