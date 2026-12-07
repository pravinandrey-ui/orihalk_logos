/**
 * Заголовок вкладки как индикатор прогона.
 *
 * Самый дешёвый канал «вкладка свёрнута»: `document.title` видно в списке
 * вкладок и в доке браузера, и он не требует разрешений. Правила приоритета:
 *
 *  - покой: обычное имя приложения;
 *  - идёт прогон: `5/12 · Текст · Орихалк Логос`;
 *  - пауза важнее прогресса: `Ожидает решения · глава 5`;
 *  - финал: `Прогон остановлен · 3 главы`.
 *
 * Функция чистая (без DOM), поэтому форматирование проверяется юнит-тестами, а
 * подписка на стор живёт отдельно — в `hooks/useRunTitleBadge.ts`.
 */
import { BRAND } from './brand';
import { countLabel } from './pluralize';

export interface RunTitleInput {
  /** Идёт ли прогон сейчас. */
  running: boolean;
  /** 1-based номер главы внутри прогона. */
  chapterIndex?: number | null;
  totalChapters?: number | null;
  /** Подпись активного этапа («Текст», «Ревизия»…). */
  stepLabel?: string | null;
  /** Текст паузы: она важнее прогресса. */
  pauseLabel?: string | null;
  /** Сколько глав обработано — для строки «прогон остановлен». */
  stoppedChapters?: number;
  /** Имя приложения: берётся из `BRAND`, параметр — только для тестов. */
  brandName?: string;
}

type RunTitleState = 'idle' | 'running' | 'pause' | 'stopped';

/** Какое из четырёх состояний описывает вход. Пауза сильнее прогресса. */
export function resolveTitleState(input: RunTitleInput): RunTitleState {
  if (input.pauseLabel) return 'pause';
  if (input.running) return 'running';
  if (input.stoppedChapters !== undefined && input.stoppedChapters > 0) return 'stopped';
  return 'idle';
}

/**
 * Строка заголовка. `null` — заголовок восстанавливается (покой или уход со
 * страницы книги): подписывать вкладку «ничего не идёт» незачем.
 */
export function formatRunTitle(input: RunTitleInput): string | null {
  const brand = input.brandName ?? BRAND.name;
  const state = resolveTitleState(input);

  if (state === 'pause') {
    const chapter = input.chapterIndex ?? null;
    return chapter ? `Ожидает решения · глава ${chapter}` : 'Ожидает решения';
  }

  if (state === 'running') {
    const parts: string[] = [];
    if (input.chapterIndex && input.totalChapters) {
      parts.push(`${input.chapterIndex}/${input.totalChapters}`);
    }
    if (input.stepLabel) parts.push(input.stepLabel);
    parts.push(brand);
    return parts.join(' · ');
  }

  if (state === 'stopped') {
    const chapters = countLabel(input.stoppedChapters ?? 0, ['глава', 'главы', 'глав']);
    return `Прогон остановлен · ${chapters}`;
  }

  return null;
}

/**
 * Какая пауза ждёт автора. Один резолвер вместо цепочки `!pendingX &&` в каждой
 * поверхности: карточка паузы, действие в доке и HUD zen-режима не могут
 * разойтись в том, «что сейчас главное».
 */
type RunPauseKind =
  | 'critique'
  | 'qualityGate'
  | 'chapterMeta'
  | 'ideas'
  | 'plan'
  | 'continue'
  | 'finale'
  | 'external';

/**
 * Подпись паузы — одна на все поверхности (док, заголовок, браузерное
 * уведомление). Раньше её собирал `RunDock`, и любая другая поверхность
 * повторяла ту же цепочку условий.
 */
interface RunPauseLike {
  pendingCritique?: { chapterNumber: number } | null;
  pendingQualityGate?: { chapterNumber: number } | null;
  /** Прогон ждёт паспорт главы: название, итог и идеи следующей главе. */
  pendingChapterMeta?: { chapterNumber: number } | null;
  pendingIdeas?: { targetChapterNumber: number } | null;
  /** Прогон ждёт проверки плана главы перед прозой. */
  pendingPlan?: { chapterNumber: number } | null;
  awaitingContinue?: boolean;
  pendingFinale?: { chapterNumber: number } | null;
  pendingExternalStage?: { stageLabel: string } | null;
  /** Номер текущей главы прогона — для «Глава N готова». */
  chapterNumber?: number | null;
}

/**
 * Приоритет пауз: замечания → оценка ревизии → паспорт → идеи → план →
 * подтверждение главы → финал → внешний чат. Замечания первыми, потому что это
 * единственная пауза, где автор решает содержание правок; внешний чат —
 * последним: он не требует выбора, только действия.
 */
export function resolveRunPauseKind(pauses: RunPauseLike): RunPauseKind | null {
  if (pauses.pendingCritique) return 'critique';
  if (pauses.pendingQualityGate) return 'qualityGate';
  if (pauses.pendingChapterMeta) return 'chapterMeta';
  if (pauses.pendingIdeas) return 'ideas';
  if (pauses.pendingPlan) return 'plan';
  if (pauses.awaitingContinue) return 'continue';
  if (pauses.pendingFinale) return 'finale';
  if (pauses.pendingExternalStage) return 'external';
  return null;
}

export function describeRunPause(pauses: RunPauseLike): string | null {
  switch (resolveRunPauseKind(pauses)) {
    case 'critique':
      return `Замечания → ревизия · глава ${pauses.pendingCritique!.chapterNumber}`;
    case 'qualityGate':
      return `Оценка ревизии · глава ${pauses.pendingQualityGate!.chapterNumber}`;
    case 'chapterMeta':
      return `Паспорт главы · глава ${pauses.pendingChapterMeta!.chapterNumber}`;
    case 'ideas':
      return `Идеи → глава ${pauses.pendingIdeas!.targetChapterNumber}`;
    case 'plan':
      return `План главы ${pauses.pendingPlan!.chapterNumber} готов`;
    case 'continue':
      return pauses.chapterNumber ? `Глава ${pauses.chapterNumber} готова` : 'Глава готова';
    case 'finale':
      return 'Нужен план финала';
    case 'external':
      return `Ожидает внешний чат: ${pauses.pendingExternalStage!.stageLabel}`;
    default:
      return null;
  }
}

/**
 * Число для Badge API установленной PWA: сколько глав ещё в очереди.
 * Пауза отмечается «1», потому что бейдж умеет только числа, а не «!».
 * `null` — бейдж надо снять.
 */
export function runBadgeCount(input: RunTitleInput): number | null {
  const state = resolveTitleState(input);
  if (state === 'idle') return null;
  if (state === 'pause') return 1;
  if (state === 'stopped') return null;
  const total = input.totalChapters ?? 0;
  const done = input.chapterIndex ? input.chapterIndex - 1 : 0;
  return Math.max(1, total - done);
}
