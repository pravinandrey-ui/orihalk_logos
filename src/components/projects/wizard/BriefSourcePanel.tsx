import type { FC, ReactNode } from 'react';
import { AlertCircle, Loader2, Sparkles, Wand2 } from 'lucide-react';
import { Button } from '../../ui/button';
import { SegmentedControl } from '../../ui/segmented-control';

/** Откуда берётся замысел: модель через API или внешний чат (и свои руки). */
export type BriefSource = 'api' | 'external';

interface BriefSourcePanelProps {
  source: BriefSource;
  onSourceChange: (source: BriefSource) => void;
  /** У основного провайдера есть ключ — режим API доступен. */
  apiAvailable: boolean;
  /** Модель продумывает замысел прямо сейчас. */
  loading: boolean;
  /** Ошибка запроса — показывается инлайном, дублировать тостом нельзя. */
  error: string | null;
  /** Запустить проработку замысла через API. */
  onDevelop: () => void;
  /** Поле ответа и «Структура из замысла» — общие для обоих режимов. */
  children: ReactNode;
}

/**
 * Блок «Проработка замысла» на шаге «Запуск».
 *
 * Переключатель источника: **API** (модель сама продумывает замысел по
 * настройкам; результат подставляется в поле ответа и сразу разбирается) и
 * **Внешний чат** (готовый промпт, копирование, перечень чатов и поле ответа).
 * Поле ответа остаётся редактируемым в обоих режимах: замысел можно просто
 * набрать руками — разбор пойдёт сам.
 */
export const BriefSourcePanel: FC<BriefSourcePanelProps> = ({
  source,
  onSourceChange,
  apiAvailable,
  loading,
  error,
  onDevelop,
  children,
}) => (
  <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
        <Sparkles className="h-4 w-4 text-primary" />
        Проработка замысла
      </span>

      <SegmentedControl
        value={source}
        onChange={onSourceChange}
        ariaLabel="Источник проработки замысла"
        size="sm"
        options={[
          { id: 'api', label: 'API', testId: 'brief-source-api' },
          { id: 'external', label: 'Внешний чат', testId: 'brief-source-external' },
        ]}
      />
    </div>

    <p className="text-2xs leading-relaxed text-muted-foreground dark:text-muted-foreground">
      Вместо внешнего чата можно написать замысел самому: вставьте или наберите текст по меткам из
      блока «Как оформить ответ» — приложение разберёт его на конфликт, арку, финал, повороты,
      крючки, персонажей и локации.
    </p>

    {source === 'api' && (
      <div
        data-testid="brief-source-api-panel"
        className="space-y-2 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
      >
        <Button
          onClick={onDevelop}
          disabled={loading || !apiAvailable}
          className="h-8 w-full gap-1.5 rounded-xl text-xs sm:w-auto"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Wand2 className="h-3.5 w-3.5" />
          )}
          {loading ? 'Модель продумывает замысел…' : 'Проработать через API'}
        </Button>

        {!apiAvailable && (
          <p className="text-2xs leading-snug text-warning dark:text-warning">
            Нет ключа провайдера — переключитесь на внешний чат.
          </p>
        )}

        {error && (
          <p
            data-testid="brief-source-error"
            className="flex items-start gap-1.5 rounded-xl border border-danger/25 bg-danger/10 p-2.5 text-2xs leading-snug text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        )}

        {!error && !loading && (
          <p className="text-2xs leading-snug text-muted-foreground">
            Запрос идёт по текущим настройкам провайдера — пресеты и режимы этапов не меняются.
            Результат появится в поле ответа и разберётся автоматически.
          </p>
        )}
      </div>
    )}

    {children}
  </div>
);
