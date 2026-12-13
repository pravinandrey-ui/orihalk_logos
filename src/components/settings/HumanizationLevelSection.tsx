import { useSettingsStore } from '../../stores/useSettingsStore';
import { SegmentedControl } from '../ui/segmented-control';
import { CollapsibleSection } from '../ui/collapsible-section';
import { PROOFREAD } from '../icons/semantics';
import {
  HUMANIZATION_LEVELS,
  HUMANIZATION_LEVEL_HINTS,
  HUMANIZATION_LEVEL_LABELS,
  type HumanizationLevel,
} from '../../utils/humanizationLevel';

/**
 * Интенсивность гуманизации — глобальный дефолт.
 *
 * Здесь только значение по умолчанию: книга может переопределить его в
 * «Стиле» и в мастере, и тогда решает книга. Подписи и пояснения живут рядом с
 * типом (`utils/humanizationLevel.ts`), чтобы UI и логика не расходились.
 */
export function HumanizationLevelSection() {
  const level = useSettingsStore(state => state.humanizationLevel);
  const setLevel = useSettingsStore(state => state.setHumanizationLevel);

  return (
    <div className="mt-4" data-testid="api-settings-humanization">
      <CollapsibleSection
        defaultOpen={false}
        header={
          <span className="flex min-w-0 items-center gap-2">
            <span className="rounded-xl bg-primary/10 p-1.5 text-primary dark:bg-primary/15 dark:text-primary">
              <PROOFREAD className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-bold text-zinc-800 dark:text-zinc-200">
                Гуманизация текста
              </span>
              <span className="block truncate text-2xs text-muted-foreground">
                {HUMANIZATION_LEVEL_LABELS[level]} · {HUMANIZATION_LEVEL_HINTS[level]}
              </span>
            </span>
          </span>
        }
        collapsedPreview={
          <p className="px-1 text-2xs text-muted-foreground">
            {HUMANIZATION_LEVEL_LABELS[level]}
          </p>
        }
      >
        <div className="space-y-3 rounded-2xl border border-primary/25 bg-primary/5 p-3 dark:border-primary/30 dark:bg-primary/10">
          <p className="text-2xs leading-snug text-muted-foreground">
            Правила против машинных штампов: подписанная мораль в финале, портретная
            анкета, ровный ритм, растолкованный символ. Тире, списки и авторская
            грамотность не запрещаются — это не признаки «нейросети».
          </p>
          <SegmentedControl<HumanizationLevel>
            value={level}
            onChange={setLevel}
            ariaLabel="Интенсивность гуманизации"
            options={HUMANIZATION_LEVELS.map(id => ({
              id,
              label: HUMANIZATION_LEVEL_LABELS[id],
            }))}
            size="sm"
            fill
          />
          <p className="text-2xs leading-snug text-muted-foreground">
            {HUMANIZATION_LEVEL_HINTS[level]}
          </p>
          <p className="text-2xs leading-snug text-muted-foreground">
            Книга может переопределить режим: «Стиль» в книге и шаг мастера настроек.
          </p>
        </div>
      </CollapsibleSection>
    </div>
  );
}
