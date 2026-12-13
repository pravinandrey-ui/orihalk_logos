import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AI_GENERATE } from '../../icons/semantics';
import { ZenRunHud } from '../ZenRunHud';
import type { ContinuousProgress } from '../../../stores/useRunStore';

/**
 * Капсула прогона в режиме фокусировки.
 *
 * На телефоне подпись действия паузы скрыта (`hidden sm:inline`), поэтому
 * доступное имя обязано приходить из `aria-label`, а не из невидимого текста.
 */
const PROGRESS: ContinuousProgress = {
  chapterNumber: 2,
  chapterIndex: 2,
  step: 'revision',
  stepLabel: 'Ревизия',
  stepIndex: 2,
  stepTotal: 4,
  completedChapters: 1,
  totalChapters: 5,
  channel: 'pipeline',
  timeline: [],
  startedAt: Date.now() - 60_000,
};

describe('ZenRunHud', () => {
  it('подписывает иконочное действие паузы независимо от скрытого текста', () => {
    const markup = renderToStaticMarkup(
      <ZenRunHud
        progress={PROGRESS}
        isRunning
        pauseLabel="Глава 2 готова"
        pauseAction={{ label: 'Дальше', icon: <AI_GENERATE />, onClick: () => undefined }}
        onStop={() => undefined}
        onExpand={() => undefined}
        onClose={() => undefined}
      />
    );

    const pauseButton =
      markup.match(/<button[^>]*data-testid="zen-run-hud-pause-action"[^>]*>/)?.[0] ?? '';
    expect(pauseButton).toContain('aria-label="Дальше"');
    // Текст остаётся скрытым на телефоне: источником имени служит aria-label.
    expect(markup).toContain('hidden sm:inline');
  });
});
