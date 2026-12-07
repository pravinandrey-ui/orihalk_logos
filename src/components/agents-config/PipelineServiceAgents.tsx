import React from 'react';
import { SERVICE_AGENT } from '../icons/semantics';
import { emitAppCommand } from '../../utils/commandBus';
import { ServiceAgentList } from './ServiceAgentList';
import { CollapsibleSection } from '../ui/collapsible-section';
import { useSectionCollapse } from '../../hooks/useSectionCollapse';
import type { Book } from '../../types/book';

/** Подсказка в свёрнутом виде — одна строка, без перечисления id. */
const SERVICE_HINT = 'Архитектор книги, паспорт главы, компактор — канал и состав';

/**
 * Блок «Служебные агенты» под списком этапов в «Пайплайнах».
 *
 * Зачем видно: автор выбирает три этапа, а в книге работают ещё архитектор,
 * паспорт главы, компактор и финализатор. Здесь они названы и сгруппированы по
 * моменту запуска, а канал показан **только для чтения**: он резолвится
 * `resolveMetaChannel` (канал прогона → настройка агента) и правится в
 * «Деталях → Агенты», иначе появился бы второй путь настройки одного факта.
 *
 * Свёрнут по умолчанию, как «Служебные» во вкладке «Агенты»: блок отвечает на
 * справочный вопрос и не должен отодвигать «Канал по умолчанию». Раскрытие
 * помнится на устройстве (`useSectionCollapse`).
 */
export const PipelineServiceAgents: React.FC<{ book: Book | null }> = ({ book }) => {
  const { open, onOpenChange } = useSectionCollapse('pipelines-service', false);

  return (
    <CollapsibleSection
      open={open}
      onOpenChange={onOpenChange}
      appearance="block"
      header={
        <div className="flex min-w-0 items-center gap-1.5">
          <SERVICE_AGENT className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
            Служебные агенты
          </span>
        </div>
      }
      actions={
        <button
          type="button"
          onClick={() => emitAppCommand({ type: 'open-agent-tab', tab: 'agents' })}
          data-testid="pipeline-service-agents-open"
          className="text-2xs font-semibold text-primary transition-colors hover:underline"
        >
          Открыть в «Агентах»
        </button>
      }
      collapsedPreview={
        <p className="text-2xs leading-snug text-muted-foreground">{SERVICE_HINT}</p>
      }
    >
      <div className="space-y-2.5" data-testid="pipeline-service-agents">
        <ServiceAgentList book={book} showChannel />
        <p className="text-2xs leading-snug text-muted-foreground">
          Канал служебного агента = канал прогона, иначе — канал по умолчанию выше, иначе —
          настройка агента.
        </p>
      </div>
    </CollapsibleSection>
  );
};
