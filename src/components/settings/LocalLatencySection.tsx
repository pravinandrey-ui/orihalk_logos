import React, { useEffect, useState } from 'react';
import { Gauge, Loader2, Timer } from 'lucide-react';
import type { ProviderConfig } from '../../types/api';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { probeLocalModel, type LocalLatencyProbeResult } from '../../utils/modelLatencyProbe';
import {
  LOCAL_DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  minutesToTimeoutMs,
  resolveProviderTimeoutMs,
  suggestTimeoutMs,
  timeoutMsToMinutes,
} from '../../utils/modelTimeout';
import { reportError } from '../../utils/errorReporter';
import { getErrorMessage } from '../../utils/errors';

/** Секунды с одним знаком после запятой, по-русски: `3,4 с`. */
function formatSeconds(ms: number): string {
  return `${(Math.round(ms / 100) / 10).toString().replace('.', ',')} с`;
}

/**
 * Блок «Таймаут локальной модели»: замер скорости и ручная правка лимита.
 *
 * Замер — сетевой вызов, поэтому он не блокирует настройки (свой лимит 120 с,
 * кнопка в состоянии «Замерить…»), а рекомендация никогда не применяется
 * молча: сначала результат, потом «Применить».
 */
export const LocalLatencySection: React.FC<{
  config: ProviderConfig;
  /** Соединение уже проверено в этой сессии — предложение замера уместно. */
  verified: boolean;
  onChange: (patch: Partial<ProviderConfig>) => void;
}> = ({ config, verified, onChange }) => {
  const timeoutMs = resolveProviderTimeoutMs('local', config);
  const [draft, setDraft] = useState(() => String(timeoutMsToMinutes(timeoutMs)));
  const [measuring, setMeasuring] = useState(false);
  const [measurement, setMeasurement] = useState<LocalLatencyProbeResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Конфиг изменился извне (применили рекомендацию, сбросили) — поле идёт за ним.
  useEffect(() => {
    setDraft(String(timeoutMsToMinutes(timeoutMs)));
  }, [timeoutMs]);

  const commitDraft = () => {
    const parsed = Number(draft.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraft(String(timeoutMsToMinutes(timeoutMs)));
      return;
    }
    onChange({ timeoutMs: minutesToTimeoutMs(parsed) });
  };

  const handleMeasure = async () => {
    setMeasuring(true);
    setError(null);
    try {
      const result = await probeLocalModel({ baseUrl: config.baseUrl, model: config.model });
      setMeasurement(result);
    } catch (e) {
      setMeasurement(null);
      reportError(e, 'settings.local-latency', { silent: true });
      setError(getErrorMessage(e, 'Не удалось замерить скорость локальной модели'));
    } finally {
      setMeasuring(false);
    }
  };

  const recommended = measurement ? suggestTimeoutMs(measurement) : null;

  return (
    <div
      data-testid="provider-local-latency"
      className="space-y-2.5 rounded-2xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <span className="flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200">
            <Gauge className="h-4 w-4 text-primary" /> Скорость и таймаут запроса
          </span>
          <p className="mt-0.5 text-2xs leading-snug text-muted-foreground">
            {verified && !measurement
              ? 'Локальная модель отвечает. Замерить скорость, чтобы подобрать таймаут?'
              : 'Локальные модели медленнее облачных — замер подскажет честный лимит ожидания.'}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void handleMeasure()}
          disabled={measuring || !config.model.trim()}
          className="h-8 shrink-0 gap-1.5 rounded-xl border-zinc-200 bg-white text-xs dark:border-zinc-700 dark:bg-zinc-800"
        >
          {measuring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Timer className="h-3.5 w-3.5" />}
          {measuring ? 'Замерить…' : 'Замерить скорость'}
        </Button>
      </div>

      {error && (
        <p className="rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-snug text-warning dark:border-warning/30 dark:bg-warning/15">
          {error} Таймаут остался прежним — замер не обязателен.
        </p>
      )}

      {measurement && (
        <div className="space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-2.5 text-2xs text-zinc-700 dark:border-primary/30 dark:bg-primary/10 dark:text-zinc-200">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>первый ответ {formatSeconds(measurement.firstTokenMs ?? measurement.totalMs)}</span>
            <span className="text-muted-foreground">·</span>
            <span>полный ответ {formatSeconds(measurement.totalMs)}</span>
            {measurement.approxTokensPerSec ? (
              <>
                <span className="text-muted-foreground">·</span>
                <span>
                  ~{(Math.round(measurement.approxTokensPerSec * 10) / 10)
                    .toString()
                    .replace('.', ',')}{' '}
                  т/с
                </span>
              </>
            ) : null}
          </div>
          {recommended && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-primary dark:text-primary">
                Рекомендуемый таймаут: {timeoutMsToMinutes(recommended)} мин
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onChange({ timeoutMs: recommended })}
                data-testid="provider-local-latency-apply"
                className="h-7 rounded-lg text-2xs"
              >
                Применить
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label className="text-2xs font-medium text-zinc-600 dark:text-zinc-300">
            Таймаут запроса, мин
          </Label>
          <Input
            type="number"
            inputMode="numeric"
            data-testid="provider-local-timeout"
            value={draft}
            min={timeoutMsToMinutes(MIN_TIMEOUT_MS)}
            max={timeoutMsToMinutes(MAX_TIMEOUT_MS)}
            onChange={e => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={e => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              commitDraft();
            }}
            className="h-8 w-24 rounded-xl text-xs"
          />
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            onChange({ timeoutMs: recommended ?? LOCAL_DEFAULT_TIMEOUT_MS })
          }
          data-testid="provider-local-timeout-reset"
          className="h-8 rounded-xl text-2xs text-muted-foreground"
        >
          Сбросить к рекомендованному
        </Button>
      </div>

      <p className="text-2xs leading-snug text-muted-foreground">
        Допустимо от {timeoutMsToMinutes(MIN_TIMEOUT_MS)} до {timeoutMsToMinutes(MAX_TIMEOUT_MS)} минут.
        Без выбранного значения локальный провайдер ждёт {timeoutMsToMinutes(LOCAL_DEFAULT_TIMEOUT_MS)} минут,
        облачный — 5. Локальный запрос ограничен только этим таймаутом: тишина потока его не рвёт;
        прервать можно кнопкой в плашке.
      </p>
    </div>
  );
};
