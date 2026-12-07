import React from 'react';
import type { GenerationChannel } from '../../types/book';
import { SegmentedControl } from '../ui/segmented-control';

/**
 * Переключатель канала ручного запуска: `Пайплайн | API | Чат`.
 *
 * ```
 * [Пайплайн] [API] [Чат]
 *   ↑ канал из настроенного пайплайна книги (per-stage режим, `auto` по ключу)
 *        ↑ все этапы через провайдера
 *             ↑ все этапы вручную через внешний чат
 * ```
 *
 * Это **не настройка книги**: значение одно на всю сессию рабочей зоны
 * (`stores/useManualChannelStore`) и действует на любой ручной запуск — главную
 * кнопку, `Cmd/Ctrl+Enter`, пункты меню и своих агентов. В книгу канал не
 * пишется — иначе `generationConfig.channel` молча перекрыл бы режимы этапов
 * (ARCHITECTURE §6).
 *
 * Раньше сегментов было два и значение было поэтапным: выбранный «Чат» слетал
 * при переходе на другой чипс, а этап, уже настроенный на внешний чат, уходил в
 * память выбора писателя и мог молча запустить API. Теперь «Пайплайн» — это
 * ровно провенанс книги, а «API»/«Чат» явно сильнее и провенанса, и памяти.
 *
 * Без ключа API сегмент «API» гаснет: провайдер ответит ошибкой.
 *
 * Рисуется каноническим `SegmentedControl` (size `xxs` — 28px в сборе): ручная
 * полоса из `<button>` — ошибка унификации. Высота равна чипсу пайплайна и
 * главной кнопке, поэтому строка действий читается одной линией. Подсказка
 * живёт в `title` сегмента, `aria-pressed` и `data-testid` остаются прежними —
 * e2e-локаторы не ломаются.
 */
export const StageChannelSwitch: React.FC<{
  value: GenerationChannel;
  onChange: (channel: GenerationChannel) => void;
  /** Ключ активного провайдера не настроен — API недоступен. */
  apiDisabled?: boolean;
  /** Идёт запрос или прогон — переключать нечего. */
  disabled?: boolean;
}> = ({ value, onChange, apiDisabled = false, disabled = false }) => {
  const apiBlocked = apiDisabled || disabled;

  return (
    <SegmentedControl
      value={value}
      onChange={onChange}
      ariaLabel="Канал запуска этапа"
      testId="stage-channel-switch"
      size="xxs"
      className="shrink-0"
      options={[
        {
          id: 'pipeline',
          label: 'Пайплайн',
          testId: 'stage-channel-pipeline',
          disabled,
          title:
            'Пайплайн — как настроено у книги: у каждого этапа свой канал (API или внешний чат)',
        },
        {
          id: 'api',
          label: 'API',
          testId: 'stage-channel-api',
          disabled: apiBlocked,
          title: apiDisabled
            ? 'Нужен ключ API — этап можно выполнить во внешнем чате'
            : 'API — все запуски через провайдера: и ручные, и прогон, и служебные агенты',
        },
        {
          id: 'external',
          label: 'Чат',
          testId: 'stage-channel-external',
          disabled,
          title:
            'Чат — все запуски вручную: промпт копируется в выбранный внешний чат, ответ вставляется вручную, API не тратится',
        },
      ]}
    />
  );
};
