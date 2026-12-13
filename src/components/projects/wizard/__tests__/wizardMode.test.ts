import { describe, expect, it } from 'vitest';
import { COLLECTION_FULL_STEPS, modeToSteps, stepsForKind } from '../wizardMode';

/**
 * Стартовый состав этапов. Для сборника в «ИИ пишет» он обязан совпадать с
 * профилем `collection-full` (план → текст → критика → ревизия → мир), иначе
 * рекомендованный набор из `workTypes` не применяется.
 */
describe('stepsForKind', () => {
  it('сборник в «ИИ пишет» получает полный профиль рассказа', () => {
    expect(stepsForKind('collection', 'ai')).toEqual(COLLECTION_FULL_STEPS);
  });

  it('книга и рассказ остаются на коротком контуре режима', () => {
    expect(stepsForKind('book', 'ai')).toEqual(modeToSteps('ai'));
    expect(stepsForKind('story', 'ai')).toEqual(modeToSteps('ai'));
  });

  it('помощники и «я пишу сам» не получают прозу сборника', () => {
    expect(stepsForKind('collection', 'assist')).toEqual(modeToSteps('assist'));
    expect(stepsForKind('collection', 'self')).toEqual(modeToSteps('self'));
  });
});
