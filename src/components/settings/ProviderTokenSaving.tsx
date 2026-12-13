import type { LLMProvider } from '../../types/api';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { resolveTokenSaving, type TokenSaving } from '../../utils/tokenSaving';
import { Checkbox } from '../ui/checkbox';
import { SEGMENT_ACTIVE_CLASS } from '../ui/selection';
import { cn } from '@/lib/utils';

/**
 * Экономия токенов **у конкретного провайдера**.
 *
 * Почему переехало в карточку провайдера: у локального сервера чаще всего
 * выключают кэш префикса и параллельность, у облачного — наоборот, включают.
 * Глобальные тумблеры заставляли выбирать один компромисс на всех.
 *
 * Два состояния — «как по умолчанию» и «свои значения». Значение живёт либо в
 * карте провайдера, либо в дефолтах ниже, но не в двух местах одновременно:
 * поэтому «как по умолчанию» удаляет ключ карты, а не копирует дефолты.
 */
export function ProviderTokenSaving({ provider }: { provider: LLMProvider }) {
  const own = useSettingsStore(state => state.tokenSavingByProvider[provider]);
  const setProviderTokenSaving = useSettingsStore(state => state.setProviderTokenSaving);
  const defaults = resolveTokenSaving(provider);
  const values: TokenSaving = own ?? defaults;

  const setFlag = (flag: keyof TokenSaving, value: boolean) => {
    setProviderTokenSaving(provider, { ...values, [flag]: value });
  };

  return (
    <div
      className="rounded-2xl border border-primary/25 bg-primary/5 p-3 dark:border-primary/30 dark:bg-primary/10"
      data-testid="provider-token-saving"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="block text-xs font-bold text-zinc-800 dark:text-zinc-200">
            Экономия токенов
          </span>
          <span className="block text-2xs text-muted-foreground">
            {own ? 'Свои значения для этого провайдера' : 'Как значения по умолчанию'}
          </span>
        </div>
        <div
          className="flex shrink-0 rounded-xl border border-zinc-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900"
          role="group"
          aria-label="Экономия токенов у провайдера"
        >
          <button
            type="button"
            aria-pressed={!own}
            data-testid="provider-token-saving-default"
            onClick={() => setProviderTokenSaving(provider, null)}
            className={cn(
              'rounded-lg px-2.5 py-1 text-2xs font-semibold transition-colors',
              own ? 'text-muted-foreground hover:text-foreground' : SEGMENT_ACTIVE_CLASS
            )}
          >
            Как по умолчанию
          </button>
          <button
            type="button"
            aria-pressed={!!own}
            data-testid="provider-token-saving-own"
            onClick={() => setProviderTokenSaving(provider, { ...values })}
            className={cn(
              'rounded-lg px-2.5 py-1 text-2xs font-semibold transition-colors',
              own ? SEGMENT_ACTIVE_CLASS : 'text-muted-foreground hover:text-foreground'
            )}
          >
            Свои значения
          </button>
        </div>
      </div>

      {own ? (
        <div className="mt-3 space-y-2">
          <FlagRow
            checked={values.contextReuse}
            onChange={value => setFlag('contextReuse', value)}
            title="Переиспользовать контекст между вызовами"
            hint="Прошлые обмены этого же агента подаются как история диалога."
            testId={`provider-token-${provider}-context-reuse`}
          />
          <FlagRow
            checked={values.promptCaching}
            onChange={value => setFlag('promptCaching', value)}
            title="Кэш префикса промпта"
            hint="Стабильный блок помечается кэшируемым. У локального сервера чаще всего бесполезен."
            testId={`provider-token-${provider}-prompt-caching`}
          />
          <FlagRow
            checked={values.qualityGate}
            onChange={value => setFlag('qualityGate', value)}
            title="Проверка качества ревизии"
            hint="Сравнение оценок критика «до/после» стоит 1–2 вызова на главу."
            testId={`provider-token-${provider}-quality-gate`}
          />
          <FlagRow
            checked={values.parallelAnalysis}
            onChange={value => setFlag('parallelAnalysis', value)}
            title="Параллельный анализ замечаний"
            hint="Три аналитических этапа разом. У локального сервера часто ломает стрим."
            testId={`provider-token-${provider}-parallel-analysis`}
          />
        </div>
      ) : (
        <p className="mt-2 text-2xs leading-snug text-muted-foreground">
          {[
            values.contextReuse ? 'история' : null,
            values.promptCaching ? 'кэш префикса' : null,
            values.qualityGate ? 'оценка ревизии' : null,
            values.parallelAnalysis ? 'параллельный анализ' : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'Все экономные режимы выключены'}
        </p>
      )}
    </div>
  );
}

function FlagRow({
  checked,
  onChange,
  title,
  hint,
  testId,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  hint: string;
  testId: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-900">
      <Checkbox
        checked={checked}
        onCheckedChange={value => onChange(value === true)}
        data-testid={testId}
        className="mt-0.5"
      />
      <span className="text-xs text-zinc-700 dark:text-zinc-300">
        {title}
        <span className="block text-2xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}
