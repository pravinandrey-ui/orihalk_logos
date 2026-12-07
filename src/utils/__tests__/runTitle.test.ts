import { describe, it, expect } from 'vitest';
import {
  describeRunPause,
  formatRunTitle,
  resolveRunPauseKind,
  resolveTitleState,
  runBadgeCount,
} from '../runTitle';

const BRAND = 'Орихалк Логос';

describe('runTitle', () => {
  it('покой не подписывает вкладку', () => {
    expect(formatRunTitle({ running: false, brandName: BRAND })).toBeNull();
    expect(resolveTitleState({ running: false })).toBe('idle');
  });

  it('идёт прогон: глава, этап и имя приложения', () => {
    expect(
      formatRunTitle({
        running: true,
        chapterIndex: 5,
        totalChapters: 12,
        stepLabel: 'Текст',
        brandName: BRAND,
      })
    ).toBe('5/12 · Текст · Орихалк Логос');
  });

  it('пауза важнее прогресса', () => {
    expect(
      formatRunTitle({
        running: true,
        chapterIndex: 5,
        totalChapters: 12,
        stepLabel: 'Текст',
        pauseLabel: 'Замечания → ревизия · глава 5',
        brandName: BRAND,
      })
    ).toBe('Ожидает решения · глава 5');
    expect(resolveTitleState({ running: true, pauseLabel: 'Идеи' })).toBe('pause');
  });

  it('финал называет число глав по правилам русского счёта', () => {
    expect(formatRunTitle({ running: false, stoppedChapters: 3, brandName: BRAND })).toBe(
      'Прогон остановлен · 3 главы'
    );
    expect(formatRunTitle({ running: false, stoppedChapters: 5, brandName: BRAND })).toBe(
      'Прогон остановлен · 5 глав'
    );
  });

  it('бейдж считает главы в очереди, а паузу отмечает единицей', () => {
    expect(runBadgeCount({ running: false })).toBeNull();
    expect(runBadgeCount({ running: true, chapterIndex: 5, totalChapters: 12 })).toBe(8);
    expect(runBadgeCount({ running: true, pauseLabel: 'Идеи', chapterIndex: 5 })).toBe(1);
    expect(runBadgeCount({ running: false, stoppedChapters: 3 })).toBeNull();
  });

  it('подпись паузы — одна на все поверхности', () => {
    expect(describeRunPause({ pendingCritique: { chapterNumber: 5 } })).toBe(
      'Замечания → ревизия · глава 5'
    );
    expect(describeRunPause({ pendingIdeas: { targetChapterNumber: 7 } })).toBe(
      'Идеи → глава 7'
    );
    expect(describeRunPause({ awaitingContinue: true, chapterNumber: 4 })).toBe('Глава 4 готова');
    expect(
      describeRunPause({ pendingExternalStage: { stageLabel: 'Ревизия' } })
    ).toBe('Ожидает внешний чат: Ревизия');
    expect(describeRunPause({})).toBeNull();
  });
});

describe('resolveRunPauseKind', () => {
  it('покой — это отсутствие паузы', () => {
    expect(resolveRunPauseKind({})).toBeNull();
  });

  it('замечания сильнее всех: там автор выбирает содержание правок', () => {
    // Все паузы сразу — побеждают замечания, а не первая по порядку в объекте.
    expect(
      resolveRunPauseKind({
        pendingFinale: { chapterNumber: 9 },
        awaitingContinue: true,
        pendingPlan: { chapterNumber: 3 },
        pendingIdeas: { targetChapterNumber: 4 },
        pendingChapterMeta: { chapterNumber: 2 },
        pendingQualityGate: { chapterNumber: 2 },
        pendingCritique: { chapterNumber: 5 },
      })
    ).toBe('critique');
  });

  it('оценка ревизии идёт раньше паспорта, паспорт — раньше идей', () => {
    expect(
      resolveRunPauseKind({
        pendingIdeas: { targetChapterNumber: 4 },
        pendingChapterMeta: { chapterNumber: 2 },
        pendingQualityGate: { chapterNumber: 2 },
      })
    ).toBe('qualityGate');
    expect(
      resolveRunPauseKind({
        pendingIdeas: { targetChapterNumber: 4 },
        pendingChapterMeta: { chapterNumber: 2 },
      })
    ).toBe('chapterMeta');
  });

  it('план главы важнее подтверждения следующей главы', () => {
    expect(
      resolveRunPauseKind({ awaitingContinue: true, pendingPlan: { chapterNumber: 3 } })
    ).toBe('plan');
  });

  it('внешний чат — последняя пауза: он не требует выбора', () => {
    expect(
      resolveRunPauseKind({
        pendingExternalStage: { stageLabel: 'Ревизия' },
        pendingFinale: { chapterNumber: 9 },
      })
    ).toBe('finale');
    expect(resolveRunPauseKind({ pendingExternalStage: { stageLabel: 'Ревизия' } })).toBe(
      'external'
    );
  });

  it('пауза плана подписывается номером главы', () => {
    expect(describeRunPause({ pendingPlan: { chapterNumber: 3 } })).toBe(
      'План главы 3 готов'
    );
    expect(describeRunPause({ pendingChapterMeta: { chapterNumber: 2 } })).toBe(
      'Паспорт главы · глава 2'
    );
  });
});
