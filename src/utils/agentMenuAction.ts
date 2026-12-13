/**
 * Решение пункта меню «Проверки и правка»: этап книги или агент вне прогона.
 *
 * Меню «…» было единственным местом, где пункт гас без объяснения: агента, которого
 * нет в этапах книги, нельзя было запустить из меню вовсе. Теперь у пункта два
 * честных вида, и решение принимает этот чистый резолвер — компонент только
 * рендерит его:
 *
 *  - `stage` — агент входит в этапы книги: пункт делает этап **текущим**, запуск
 *    остаётся у главного чипса (`action-bar-primary`);
 *  - `adhoc` — агента в этапах нет: пункт запускает его сразу, а метка «вне
 *    прогона» говорит об этом до клика.
 *
 * Запуск `adhoc` идёт **тем же** диспетчером, что палитра команд
 * (`emitAppCommand({ type: 'run-agent' })` → `runAgentFromPalette`): иначе
 * встроенный агент поехал бы generic-путём без паспорта правок, маркеров и
 * JSON-контракта.
 *
 * Отказы одинаковы для обоих видов: занятость (`isBusy`) и отсутствие текста
 * главы там, где он нужен агентам проверки.
 */

/** Метка пункта-навигации: этап есть в книге. */
export const STAGE_MENU_BADGE = 'этап';

/** Метка пункта-запуска: агента в этапах книги нет. */
export const ADHOC_MENU_BADGE = 'вне прогона';

/** Приписка ко второй строке: что случится по клику. */
export const ADHOC_MENU_SUFFIX = ' · запустится сразу, без этапа';

/**
 * Куда уйдёт запрос конкретного агента — до клика.
 *
 * «Сейчас: внешний чат» и «API, но ключа нет» — не украшение: это тот же выбор,
 * который иначе обнаруживался бы только после нажатия.
 */
export function channelHint(
  channel: 'api' | 'external' | undefined,
  hasKey?: boolean
): string {
  if (!channel) return '';
  const label =
    channel === 'external' ? 'внешний чат' : hasKey === false ? 'API, но ключа нет' : 'API';
  return ` · сейчас: ${label}`;
}

interface AgentMenuInput {
  /** Этап книги, который выполняет этот агент (`null` — агента в этапах нет). */
  stage: { id: string } | null;
  agentId: string;
  /** Прежнее описание агента — вторая строка пункта. */
  description: string;
  isBusy?: boolean;
  /** Агенту нужен текст главы (редактура, проверки, критика). */
  requiresContent?: boolean;
  hasContent?: boolean;
  /** Итоговый канал запуска: сессия → провенанс → настройка. */
  channel?: 'api' | 'external';
  /** Настроен ли ключ: без него «API» надо назвать честно. */
  hasKey?: boolean;
}

interface AgentMenuDecision {
  kind: 'stage' | 'adhoc';
  /** Этап для навигации (`kind: 'stage'`). */
  stageId: string | null;
  agentId: string;
  badge: string;
  /** `true` — пункт запускает агента сам, а не открывает «Детали». */
  runNow: boolean;
  disabled: boolean;
  /** Вторая строка пункта: описание плюс приписка про мгновенный запуск. */
  description: string;
}

/** Решение пункта меню по составу этапов, занятости и тексту главы. */
export function resolveAgentMenuAction(input: AgentMenuInput): AgentMenuDecision {
  const disabled = !!input.isBusy || (!!input.requiresContent && !input.hasContent);

  if (input.stage) {
    return {
      kind: 'stage',
      stageId: input.stage.id,
      agentId: input.agentId,
      badge: STAGE_MENU_BADGE,
      runNow: false,
      disabled,
      description: input.description,
    };
  }

  return {
    kind: 'adhoc',
    stageId: null,
    agentId: input.agentId,
    badge: ADHOC_MENU_BADGE,
    runNow: true,
    disabled,
    description: `${input.description}${ADHOC_MENU_SUFFIX}${channelHint(input.channel, input.hasKey)}`,
  };
}
