import { useSettingsStore } from '../../stores/useSettingsStore';
import { Checkbox } from '../ui/checkbox';
import { Slider } from '../ui/slider';
import { CollapsibleSection } from '../ui/collapsible-section';
import { AI_GENERATE } from '../icons/semantics';

/**
 * Блок «Значения по умолчанию» настроек API — экономия токенов у провайдеров,
 * у которых нет своей карты настроек.
 *
 * Читает стор сам, как `BibleContinuitySection` и `ProviderTokenSaving`: пять
 * ключей и пять сеттеров принадлежат одной секции, и модалу незачем держать их
 * у себя (файл уже стоит на бюджете размера). Разметка, `data-testid` и
 * свёрнутое превью перенесены дословно — видимого изменения нет.
 */
export function TokenSavingDefaultsSection() {
  const contextReuse = useSettingsStore(state => state.contextReuse);
  const setContextReuse = useSettingsStore(state => state.setContextReuse);
  const promptCaching = useSettingsStore(state => state.promptCaching);
  const setPromptCaching = useSettingsStore(state => state.setPromptCaching);
  const qualityGate = useSettingsStore(state => state.qualityGate);
  const setQualityGate = useSettingsStore(state => state.setQualityGate);
  const parallelAnalysis = useSettingsStore(state => state.parallelAnalysis);
  const setParallelAnalysis = useSettingsStore(state => state.setParallelAnalysis);
  const contextDepth = useSettingsStore(state => state.contextDepth);
  const setContextDepth = useSettingsStore(state => state.setContextDepth);

  return (
    <div className="mt-6" data-testid="api-settings-token-saving">
      <CollapsibleSection
        defaultOpen={false}
        header={
          <span className="flex min-w-0 items-center gap-2">
            <span className="rounded-xl bg-primary/10 p-1.5 text-primary dark:bg-primary/15 dark:text-primary">
              <AI_GENERATE className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-bold text-zinc-800 dark:text-zinc-200">
                Значения по умолчанию
              </span>
              <span className="block truncate text-2xs text-muted-foreground">
                Действуют для провайдеров без своих настроек
              </span>
            </span>
          </span>
        }
        collapsedPreview={
          <p className="px-1 text-2xs text-muted-foreground">
            История, кэш префикса, гейт качества · глубина контекста {contextDepth}
          </p>
        }
      >
        <div className="space-y-3 rounded-2xl border border-primary/25 bg-primary/5 p-3 dark:border-primary/30 dark:bg-primary/10">
          <p className="text-2xs leading-snug text-muted-foreground">
            Провайдер со своими значениями их не читает — его карта в карточке
            провайдера заменяет эти флаги целиком.
          </p>
          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 cursor-pointer">
            <Checkbox
              checked={contextReuse}
              onCheckedChange={v => setContextReuse(v === true)}
              className="mt-0.5"
            />
            <span className="text-xs text-zinc-700 dark:text-zinc-300">
              Переиспользовать контекст между вызовами
              <span className="block text-2xs text-muted-foreground">
                Прошлые обмены этого же агента подаются как история диалога — агент не пересказывает
                уже известное. Сбрасывается при смене книги/главы или ручном запуске.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 cursor-pointer">
            <Checkbox
              checked={promptCaching}
              onCheckedChange={v => setPromptCaching(v === true)}
              className="mt-0.5"
            />
            <span className="text-xs text-zinc-700 dark:text-zinc-300">
              Кэш префикса
              <span className="block text-2xs text-muted-foreground">
                Стабильный блок (Библия + синопсис) отправляется как фиксированный префикс. Anthropic
                кэширует его явно (cache_control), OpenAI-совместимые провайдеры — автоматически.
                Выключено по умолчанию.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 cursor-pointer">
            <Checkbox
              checked={qualityGate}
              onCheckedChange={v => setQualityGate(v === true)}
              className="mt-0.5"
            />
            <span className="text-xs text-zinc-700 dark:text-zinc-300">
              Проверка качества ревизии
              <span className="block text-2xs text-muted-foreground">
                Сравнивать оценки критика до/после правки; отключение экономит 1–2 вызова критика на
                главу. Включено по умолчанию.
              </span>
            </span>
          </label>

          {/* Fork-Join аналитики: «Непрерывность», «Бета-отзыв» и «Критика»
              читают один текст и друг от друга не зависят. Включение — выбор
              автора: живой стрим в этом режиме не показывается. */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 cursor-pointer">
            <Checkbox
              checked={parallelAnalysis}
              onCheckedChange={v => setParallelAnalysis(v === true)}
              data-testid="api-settings-parallel-analysis"
              className="mt-0.5"
            />
            <span className="text-xs text-zinc-700 dark:text-zinc-300">
              Параллельный анализ замечаний
              <span className="block text-2xs text-muted-foreground">
                «Непрерывность», «Бета-отзыв» и «Критика» выполняются одновременно, а сводный
                бриф замечаний собирается после всех трёх. Живого стрима в этом режиме нет:
                результаты приходят разом. Выключено по умолчанию.
              </span>
            </span>
          </label>

          {/* Глубина контекста: сколько предыдущих глав уходит агентам (входящие токены) */}
          <div className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-700 dark:text-zinc-300">
              <span>Глубина контекста: предыдущих глав</span>
              <span className="font-mono font-bold text-primary dark:text-primary">
                {contextDepth}
              </span>
            </div>
            <Slider
              className="mt-2.5"
              min={0}
              max={10}
              step={1}
              value={[contextDepth]}
              onValueChange={vals => setContextDepth(vals[0])}
            />
            <p className="mt-2 text-2xs leading-snug text-muted-foreground">
              Сколько предыдущих глав включать в контекст агентов. 0 — только концепция книги и
              Библия мира (короче вход). Больше глав — качественнее стыковка, но растёт расход
              входящих токенов и риск упереться в окно контекста на дешёвых моделях.
            </p>
          </div>

          <p className="text-2xs leading-snug text-muted-foreground">
            Экономия отражается в журнале API в токенах: кэшированный префикс и этапы, ушедшие во
            внешние чаты.
          </p>
        </div>
      </CollapsibleSection>
    </div>
  );
}
