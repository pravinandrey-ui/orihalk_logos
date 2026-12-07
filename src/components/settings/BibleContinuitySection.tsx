import { useSettingsStore } from '../../stores/useSettingsStore';
import { Checkbox } from '../ui/checkbox';
import { Slider } from '../ui/slider';
import { CollapsibleSection } from '../ui/collapsible-section';
import { ShieldCheck } from 'lucide-react';

/**
 * Блок «5. Библия и непрерывность» настроек API.
 *
 * Читает стор сам — как `ProviderTokenSaving`: настройка принадлежит одной
 * секции, поэтому модалу незачем держать пять её ключей и пять сеттеров.
 * Свёрнут по умолчанию: это редкие тумблеры, а не путь настройки провайдера.
 */
export function BibleContinuitySection() {
  const continuityStructural = useSettingsStore(state => state.continuityStructural);
  const setContinuityStructural = useSettingsStore(state => state.setContinuityStructural);
  const continuityLlm = useSettingsStore(state => state.continuityLlm);
  const setContinuityLlm = useSettingsStore(state => state.setContinuityLlm);
  const summaryLlm = useSettingsStore(state => state.summaryLlm);
  const setSummaryLlm = useSettingsStore(state => state.setSummaryLlm);
  const bibleAutoCompaction = useSettingsStore(state => state.bibleAutoCompaction);
  const setBibleAutoCompaction = useSettingsStore(state => state.setBibleAutoCompaction);
  const bibleCompactionInterval = useSettingsStore(state => state.bibleCompactionInterval);
  const setBibleCompactionInterval = useSettingsStore(state => state.setBibleCompactionInterval);

  return (
    <div className="mt-4" data-testid="api-settings-bible">
      <CollapsibleSection
        defaultOpen={false}
        header={
          <span className="flex min-w-0 items-center gap-2">
            <span className="rounded-xl bg-success/10 p-1.5 text-success dark:bg-success/15 dark:text-success">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-bold text-zinc-800 dark:text-zinc-200">
                Библия и непрерывность
              </span>
              <span className="block truncate text-2xs text-muted-foreground">
                Проверки целостности мира и сжатие описаний
              </span>
            </span>
          </span>
        }
        collapsedPreview={
          <p className="px-1 text-2xs text-muted-foreground">
            {[
              continuityStructural ? 'локальная проверка' : null,
              continuityLlm ? 'ИИ-проверка' : null,
            ]
              .filter(Boolean)
              .join(' + ') || 'Проверки выключены'}
            {' · '}авто-сжатие:{bibleCompactionInterval}
          </p>
        }
      >
        <div className="space-y-3 rounded-2xl border border-success/25 bg-success/5 p-3 dark:border-success/30 dark:bg-success/10">
          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 cursor-pointer">
            <Checkbox
              checked={continuityStructural}
              onCheckedChange={v => setContinuityStructural(v === true)}
              className="mt-0.5"
            />
            <span className="text-xs text-zinc-700 dark:text-zinc-300">
              Локальная проверка непрерывности
              <span className="block text-2xs text-muted-foreground">
                Детерминированные проверки инвариантов Библии и упоминаний в тексте. Не обращается к
                ИИ и не тратит токены. Включено по умолчанию.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 cursor-pointer">
            <Checkbox
              checked={continuityLlm}
              onCheckedChange={v => setContinuityLlm(v === true)}
              className="mt-0.5"
            />
            <span className="text-xs text-zinc-700 dark:text-zinc-300">
              ИИ-проверка непрерывности
              <span className="block text-2xs text-muted-foreground">
                Смысловые замечания от модели. Выключение экономит 1 вызов на главу — остаётся только
                локальная проверка. Включено по умолчанию.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 cursor-pointer">
            <Checkbox
              checked={summaryLlm}
              onCheckedChange={v => setSummaryLlm(v === true)}
              className="mt-0.5"
            />
            <span className="text-xs text-zinc-700 dark:text-zinc-300">
              ИИ-полировка саммари произведения
              <span className="block text-2xs text-muted-foreground">
                Кнопка «Улучшить ИИ» в диалоге «Саммари произведения»: сжимает сводку арок в связный
                пересказ и добавляет заметки о стилистике. Сборка саммари работает и без ИИ. Включено
                по умолчанию.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 cursor-pointer">
            <Checkbox
              checked={bibleAutoCompaction}
              onCheckedChange={v => setBibleAutoCompaction(v === true)}
              className="mt-0.5"
            />
            <span className="text-xs text-zinc-700 dark:text-zinc-300">
              Авто-сжатие Библии после N глав
              <span className="block text-2xs text-muted-foreground">
                Периодически сворачивать разросшийся лор в короткую сводку и инварианты (1 вызов ИИ на
                сущность). Выключено по умолчанию.
              </span>
            </span>
          </label>

          <div className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-700 dark:text-zinc-300">
              <span>Сжимать после глав</span>
              <span className="font-mono font-bold text-success dark:text-success">
                {bibleCompactionInterval}
              </span>
            </div>
            <Slider
              className="mt-2.5"
              min={0}
              max={10}
              step={1}
              value={[bibleCompactionInterval]}
              disabled={!bibleAutoCompaction}
              onValueChange={vals => setBibleCompactionInterval(vals[0])}
            />
            <p className="mt-2 text-2xs leading-snug text-muted-foreground">
              0 — только вручную (кнопкой «Сжать описания (ИИ)» в Библии мира).
            </p>
          </div>

          <p className="text-2xs leading-snug text-muted-foreground">
            Локальная проверка работает без ИИ, поэтому замечания появятся, даже если ИИ-проверка
            выключена. Сжимается только проза: инварианты и структура не переписываются.
          </p>
        </div>
      </CollapsibleSection>
    </div>
  );
}
