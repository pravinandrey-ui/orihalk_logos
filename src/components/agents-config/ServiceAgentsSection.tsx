import React, { useEffect } from 'react';
import { CollapsibleSection } from '../ui/collapsible-section';
import { useSectionCollapse } from '../../hooks/useSectionCollapse';

/**
 * Подсказка в свёрнутом виде. Перечислять id не нужно: «что внутри» видно после
 * раскрытия, а свёрнутая строка должна занимать одну строку целиком.
 */
const SERVICE_HINT = 'Внутренние агенты: архитектор, адаптер, компактор…';

export interface ServiceAgentsSectionProps {
  /** id служебных агентов (`meta: true`) в порядке стора. */
  ids: string[];
  /** Выбранный агент: deep-link на служебного обязан раскрыть секцию. */
  selectedAgentId: string;
  /** Сетка плиток — тот же вид, что у «Команды» (свои отступы и колонки). */
  renderTiles: () => React.ReactNode;
}

/**
 * Секция «Служебные» в списке агентов.
 *
 * Свёрнута по умолчанию: внутренние тех-агенты (архитектор, адаптер, компактор)
 * не участвуют в пайплайне напрямую, и держать их развёрнутыми — значит отодвигать
 * «Команду» вниз. Раскрытие помнится на устройстве (`useSectionCollapse`, как у
 * секций правой панели). Если служебный агент выбран извне (deep-link из
 * «Промпт-мастерской» или «Показать у агента»), секция раскрывается сама — иначе
 * выбор был бы невидим.
 */
export const ServiceAgentsSection: React.FC<ServiceAgentsSectionProps> = ({
  ids,
  selectedAgentId,
  renderTiles,
}) => {
  const { open, onOpenChange } = useSectionCollapse('agents-service', false);

  useEffect(() => {
    if (!open && ids.includes(selectedAgentId)) onOpenChange(true);
  }, [ids, open, selectedAgentId, onOpenChange]);

  if (ids.length === 0) return null;

  return (
    <CollapsibleSection
      open={open}
      onOpenChange={onOpenChange}
      header={
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-2xs font-semibold uppercase tracking-wider text-info">
            Служебные
          </span>
          <span className="font-mono text-2xs text-muted-foreground">{ids.length}</span>
        </div>
      }
      collapsedPreview={
        <p className="px-2 text-2xs leading-snug text-muted-foreground">{SERVICE_HINT}</p>
      }
    >
      {renderTiles()}
    </CollapsibleSection>
  );
};
