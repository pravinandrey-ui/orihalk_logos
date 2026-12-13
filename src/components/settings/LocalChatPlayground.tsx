import React, { useEffect, useRef, useState } from 'react';
import { SEND, STOP } from '../icons/semantics';
import type { ChatMessage, ProviderConfig } from '../../types/api';
import { estimateTokens, executeProviderCall } from '../../utils/llmClient';
import {
  clampTimeoutMs,
  minutesToTimeoutMs,
  resolveProviderTimeoutMs,
  timeoutMsToMinutes,
} from '../../utils/modelTimeout';
import { getErrorMessage } from '../../utils/errors';
import { reportError } from '../../utils/errorReporter';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import {
  useLocalPlaygroundStore,
  type LocalPlaygroundTurn,
} from '../../stores/useLocalPlaygroundStore';

/**
 * Тест-чат локальной модели: тот же вызов, что делает рабочий этап
 * (`executeProviderCall('local', …)`), но с видимой историей и метриками.
 *
 * История живёт в состоянии компонента — только в рамках сессии: она не пишется
 * в хранилище и не переживает перезагрузку. Панель остаётся смонтированной при
 * закрытии модала, поэтому диалог не обрывается на полуслове.
 */

type Turn = LocalPlaygroundTurn;

interface ChatMetrics {
  firstTokenMs: number | null;
  totalMs: number;
  tokensPerSec: number;
}

export interface LocalChatPlaygroundProps {
  config: ProviderConfig;
  /** Таймаут — общий с настройками провайдера (и блоком замера скорости). */
  onConfigChange: (patch: Partial<ProviderConfig>) => void;
}

function formatSeconds(ms: number): string {
  return `${(Math.round(ms / 100) / 10).toString().replace('.', ',')} с`;
}

function formatRate(value: number): string {
  return (Math.round(value * 10) / 10).toString().replace('.', ',');
}

export const LocalChatPlayground: React.FC<LocalChatPlaygroundProps> = ({ config, onConfigChange }) => {
  const [systemPrompt, setSystemPrompt] = useState(
    'Ты помощник автора. Отвечай по-русски, кратко и по существу.'
  );
  const turns = useLocalPlaygroundStore(state => state.turns);
  const setTurns = useLocalPlaygroundStore(state => state.setTurns);
  const [draft, setDraft] = useState('');
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokensDraft, setMaxTokensDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [aborted, setAborted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<ChatMetrics | null>(null);

  const timeoutMs = resolveProviderTimeoutMs('local', config);
  const [timeoutDraft, setTimeoutDraft] = useState(() => String(timeoutMsToMinutes(timeoutMs)));
  useEffect(() => {
    setTimeoutDraft(String(timeoutMsToMinutes(timeoutMs)));
  }, [timeoutMs]);

  const abortRef = useRef<AbortController | null>(null);
  // Закрытие панели не должно оставлять запрос в фоне: обрываем его при unmount,
  // а история (стор) сохраняет уже полученный частичный ответ.
  useEffect(() => () => abortRef.current?.abort(), []);
  const historyRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = historyRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [turns]);

  const commitTimeout = () => {
    const parsed = Number(timeoutDraft.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setTimeoutDraft(String(timeoutMsToMinutes(timeoutMs)));
      return;
    }
    const next = clampTimeoutMs(minutesToTimeoutMs(parsed));
    onConfigChange({ timeoutMs: next });
    setTimeoutDraft(String(timeoutMsToMinutes(next)));
  };

  const noModel = !config.model.trim();

  const send = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    if (noModel) {
      setError('Сначала выберите модель на сервере — без неё локальный вызов недоступен.');
      return;
    }
    const parsedMaxTokens = maxTokensDraft.trim() ? Number(maxTokensDraft.replace(',', '.')) : undefined;
    if (parsedMaxTokens !== undefined && (!Number.isFinite(parsedMaxTokens) || parsedMaxTokens <= 0)) {
      setError('«Максимум токенов» должно быть положительным числом.');
      return;
    }

    const userTurn: Turn = { role: 'user', content: text };
    const nextTurns: Turn[] = [...turns, userTurn];
    const messages: ChatMessage[] = [
      ...(systemPrompt.trim() ? [{ role: 'system' as const, content: systemPrompt.trim() }] : []),
      ...nextTurns.map(turn => ({ role: turn.role, content: turn.content })),
    ];

    setTurns([...nextTurns, { role: 'assistant', content: '' }]);
    setDraft('');
    setError(null);
    setAborted(false);
    setMetrics(null);
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const started = performance.now();
    let firstTokenMs: number | null = null;
    let accumulated = '';

    try {
      const answer = await executeProviderCall(
        'local',
        config,
        {
          systemPrompt,
          userPrompt: text,
          messages,
          temperature,
          maxTokens: parsedMaxTokens,
        },
        {
          signal: controller.signal,
          stream: true,
          onToken: chunk => {
            if (firstTokenMs === null) firstTokenMs = performance.now() - started;
            accumulated += chunk;
            const value = accumulated;
            setTurns(prev => {
              const copy = [...prev];
              if (copy.length > 0 && copy[copy.length - 1].role === 'assistant') {
                copy[copy.length - 1] = { role: 'assistant', content: value };
              }
              return copy;
            });
          },
        }
      );
      // При запросе потока сервер может ответить целиком — ответ всё равно должен
      // появиться в истории, даже если `onToken` ни разу не сработал.
      if (!accumulated && answer) {
        const value = answer;
        setTurns(prev => {
          const copy = [...prev];
          if (copy.length > 0 && copy[copy.length - 1].role === 'assistant') {
            copy[copy.length - 1] = { role: 'assistant', content: value };
          }
          return copy;
        });
        accumulated = answer;
      }
      const totalMs = Math.max(performance.now() - started, 1);
      const generationMs = Math.max(totalMs - (firstTokenMs ?? totalMs / 2), 1);
      const tokens = estimateTokens(accumulated);
      setMetrics({
        firstTokenMs,
        totalMs,
        tokensPerSec: tokens / (generationMs / 1000),
      });
    } catch (cause: unknown) {
      reportError(cause, 'settings.local-chat', { silent: true });
      if (controller.signal.aborted) {
        setAborted(true);
        setError('Генерация прервана. Частичный ответ остался в истории.');
      } else {
        setError(getErrorMessage(cause, 'Локальная модель не ответила.'));
      }
      // ПустойAssistant-болванки в истории не оставляем.
      setTurns(prev =>
        prev.length > 0 && prev[prev.length - 1].role === 'assistant' && !prev[prev.length - 1].content
          ? prev.slice(0, -1)
          : prev
      );
      if (firstTokenMs !== null) {
        const totalMs = Math.max(performance.now() - started, 1);
        const generationMs = Math.max(totalMs - firstTokenMs, 1);
        setMetrics({
          firstTokenMs,
          totalMs,
          tokensPerSec: estimateTokens(accumulated) / (generationMs / 1000),
        });
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  return (
    <section
      data-testid="local-chat-playground"
      className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm"
    >
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-bold text-foreground">Тест-чат</h3>
        <p className="text-2xs leading-snug text-muted-foreground">
          Тот же вызов, что у рабочих этапов: поток, история и метрики. История живёт только в этой
          сессии и не сохраняется на диск.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="local-chat-system" className="text-2xs font-medium text-muted-foreground">
          Системный промпт
        </Label>
        <Textarea
          id="local-chat-system"
          data-testid="local-chat-system"
          value={systemPrompt}
          onChange={event => setSystemPrompt(event.target.value)}
          rows={2}
          disabled={busy}
          className="min-h-[3.5rem] resize-y rounded-xl text-xs"
        />
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="local-chat-temp" className="text-2xs font-medium text-muted-foreground">
            Температура
          </Label>
          <Input
            id="local-chat-temp"
            data-testid="local-chat-temperature"
            type="number"
            inputMode="decimal"
            min={0}
            max={2}
            step={0.1}
            value={temperature}
            onChange={event => setTemperature(Number(event.target.value))}
            disabled={busy}
            className="h-8 w-20 rounded-xl text-xs tabular-nums"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="local-chat-max" className="text-2xs font-medium text-muted-foreground">
            Максимум токенов
          </Label>
          <Input
            id="local-chat-max"
            data-testid="local-chat-max-tokens"
            type="number"
            inputMode="numeric"
            min={1}
            value={maxTokensDraft}
            onChange={event => setMaxTokensDraft(event.target.value)}
            placeholder="без лимита"
            disabled={busy}
            className="h-8 w-28 rounded-xl text-xs tabular-nums"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="local-chat-timeout" className="text-2xs font-medium text-muted-foreground">
            Таймаут, мин
          </Label>
          <Input
            id="local-chat-timeout"
            data-testid="local-chat-timeout"
            type="number"
            inputMode="numeric"
            min={1}
            value={timeoutDraft}
            onChange={event => setTimeoutDraft(event.target.value)}
            onBlur={commitTimeout}
            onKeyDown={event => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              commitTimeout();
            }}
            disabled={busy}
            className="h-8 w-20 rounded-xl text-xs tabular-nums"
          />
        </div>
      </div>

      {noModel && (
        <p
          data-testid="local-chat-no-model"
          className="rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-snug text-warning"
        >
          Модель не выбрана. Выберите её в списке выше — тест-чат станет доступен.
        </p>
      )}

      <div
        ref={historyRef}
        data-testid="local-chat-history"
        className="max-h-64 min-h-24 space-y-2 overflow-y-auto scrollbar-soft rounded-xl border border-border bg-muted/20 p-3"
      >
        {turns.length === 0 ? (
          <p className="text-2xs leading-snug text-muted-foreground">
            Напишите сообщение — здесь появится диалог с локальной моделью.
          </p>
        ) : (
          turns.map((turn, index) => (
            <div
              key={index}
              data-testid={`local-chat-message-${index}`}
              data-role={turn.role}
              className="text-2xs leading-relaxed"
            >
              <span className="font-bold text-foreground">
                {turn.role === 'user' ? 'Вы' : config.model || 'Модель'}:{' '}
              </span>
              <span className="whitespace-pre-wrap break-words text-muted-foreground">
                {turn.content || (busy && turn.role === 'assistant' ? '…' : '')}
              </span>
            </div>
          ))
        )}
      </div>

      {busy && (
        <p data-testid="local-chat-streaming" className="text-2xs text-primary">
          Генерация… первый токен ещё не пришёл — локальная модель может думать минутами.
        </p>
      )}
      {aborted && !busy && (
        <p data-testid="local-chat-aborted" className="text-2xs text-warning">
          Запрос прерван.
        </p>
      )}
      {error && (
        <p
          data-testid="local-chat-error"
          className="rounded-xl border border-danger/25 bg-danger/10 p-2.5 text-2xs leading-snug text-danger"
        >
          {error}
        </p>
      )}
      {metrics && (
        <div
          data-testid="local-chat-metrics"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-primary/25 bg-primary/5 p-2 text-2xs text-foreground"
        >
          <span>первый токен {metrics.firstTokenMs !== null ? formatSeconds(metrics.firstTokenMs) : '—'}</span>
          <span className="text-muted-foreground">·</span>
          <span>всего {formatSeconds(metrics.totalMs)}</span>
          <span className="text-muted-foreground">·</span>
          <span>~{formatRate(metrics.tokensPerSec)} т/с</span>
        </div>
      )}

      <div className="flex items-end gap-2">
        <Textarea
          data-testid="local-chat-input"
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            event.preventDefault();
            void send();
          }}
          rows={2}
          disabled={noModel || busy}
          placeholder={noModel ? 'Сначала выберите модель' : 'Сообщение локальной модели…'}
          className="min-h-[3rem] flex-1 resize-y rounded-xl text-xs"
        />
        <div className="flex shrink-0 flex-col gap-1.5">
          <Button
            variant="default"
            size="sm"
            data-testid="local-chat-send"
            onClick={() => void send()}
            disabled={!draft.trim() || noModel || busy}
            className="h-8 gap-1.5 rounded-xl text-xs"
          >
            <SEND className="h-3.5 w-3.5" />
            Отправить
          </Button>
          <Button
            variant="outline"
            size="sm"
            data-testid="local-chat-abort"
            onClick={() => abortRef.current?.abort()}
            disabled={!busy}
            className="h-8 gap-1.5 rounded-xl text-xs"
          >
            <STOP className="h-3.5 w-3.5" />
            Прервать
          </Button>
        </div>
      </div>
    </section>
  );
};
