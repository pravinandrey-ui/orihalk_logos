import React, { useMemo, useState } from 'react';
import { AlertCircle, Check, Cpu, Loader2, Lock, RefreshCw, Search } from 'lucide-react';
import type { LLMProvider, ProviderConfig } from '../../types/api';
import type { FetchedModel } from '../../utils/modelFetcher';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { selectableRowClass } from '../ui/selection';
import { canSelectModel } from '../../data/providers';
import { executeProviderCall } from '../../utils/llmClient';
import { useApiStatsStore } from '../../stores/useApiStatsStore';

/** Публичный каталог Go не подтверждает доступ к выбранной модели. */
function GoModelProbe({ config }: { config: ProviderConfig }) {
  const [status, setStatus] = useState<'idle' | 'pending' | 'success' | 'error'>('idle');
  const busy = useApiStatsStore(state => !!state.activeRequest);
  const current = React.useRef<AbortController | null>(null);
  React.useEffect(() => {
    setStatus('idle');
    return () => current.current?.abort();
  }, [config.apiKey, config.model, config.customEndpoint]);

  const probe = async () => {
    const stats = useApiStatsStore.getState();
    if (stats.activeRequest) return;
    const { controller, id } = stats.startRequest('Проверка модели', 'opencodeGo', config.model);
    current.current = controller;
    setStatus('pending');
    try {
      const reply = await executeProviderCall('opencodeGo', config, {
        systemPrompt: 'Отвечай кратко.',
        userPrompt: 'Ответь одним словом: готов.',
        maxTokens: 256,
      }, { signal: controller.signal, requestId: id });
      if (!controller.signal.aborted) setStatus(reply.trim() ? 'success' : 'error');
    } catch {
      if (!controller.signal.aborted) setStatus('error');
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" role="status">
      <Button variant="outline" size="sm" data-testid="go-model-probe" onClick={probe}
        disabled={busy || status === 'pending' || !config.apiKey.trim() || !config.model.trim()}>
        {status === 'pending' ? 'Ждём ответ…' : 'Проверить генерацию'}
      </Button>
      {status === 'success' ? `Модель ${config.model} ответила.`
        : status === 'error' ? 'Нет ответа. Проверьте ключ и доступ к модели.'
        : 'Короткий запрос без текста книги. Расходует лимит Go.'}
    </div>
  );
}

interface ProviderModelsSectionProps {
  provider: LLMProvider;
  config: ProviderConfig;
  /** Модели источника (или курируемый каталог, если источник не ответил). */
  models: FetchedModel[];
  /** Источник ответил в этой сессии — выбор модели открыт. */
  verified: boolean;
  loading: boolean;
  /** Текст ошибки запроса моделей (или null). */
  error: string | null;
  /** Показан курируемый каталог вместо ответа источника. */
  curated: boolean;
  /** Ошибка запроса — предложить проверенный список по умолчанию. */
  onShowCurated: () => void;
  /** Главное действие блока: проверить ключ/адрес и получить модели. */
  onVerify: () => void;
  /**
   * Раскрыть диагностику окружения. Есть только у локальной модели: у остальных
   * сбой объясняет код ответа, а у локального браузер прячет причину.
   */
  onDiagnose?: () => void;
  onSelectModel: (modelId: string) => void;
}

/**
 * Блок «Доступные модели» в настройках API.
 *
 * Три состояния — и только они:
 *  1. **закрыт** — ключ (или адрес локального сервера) не подтверждён: списка
 *     нет, вместо него плашка с замком и одной кнопкой «Проверить и получить
 *     модели»;
 *  2. **проверяется** — кнопка в загрузке, плашка «Запрашиваем модели у
 *     источника…»;
 *  3. **открыт** — активная модель, поиск и список моделей источника.
 *
 * Если источник не ответил, остаётся возможность выбрать модель из курируемого
 * каталога — иначе пользователь остался бы без выбора вовсе.
 */
export const ProviderModelsSection: React.FC<ProviderModelsSectionProps> = ({
  provider,
  config,
  models,
  verified,
  loading,
  error,
  curated,
  onShowCurated,
  onVerify,
  onDiagnose,
  onSelectModel,
}) => {
  const [search, setSearch] = useState('');
  const isLocal = provider === 'local';
  const unlocked = canSelectModel({
    provider,
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
    verified: verified || curated,
  });
  const hasModels = unlocked && models.length > 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      m =>
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.description ? m.description.toLowerCase().includes(q) : false)
    );
  }, [models, search]);

  const verifyLabel = isLocal ? 'Проверить соединение' : provider === 'opencodeGo'
    ? 'Получить каталог' : 'Проверить и получить модели';

  return (
    <div
      data-testid="provider-models-section"
      className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-primary" />
          <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
            Доступные модели{hasModels ? ` (${models.length})` : ''}
          </span>
        </div>

        <Button
          variant="outline"
          size="sm"
          data-testid="provider-models-verify"
          onClick={onVerify}
          disabled={loading}
          className="h-8 w-full gap-1.5 rounded-xl border-zinc-200 bg-white text-xs text-primary hover:bg-primary hover:text-primary-foreground dark:border-zinc-700 dark:bg-zinc-800 dark:text-primary dark:hover:text-primary-foreground sm:w-auto"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          {loading ? 'Запрашиваем…' : verifyLabel}
        </Button>
      </div>

      {/* Действующая модель видна всегда: закрытый гейт закрывает выбор из
          источника, но не работу с уже настроенным профилем. */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 dark:bg-zinc-800">
        <div className="min-w-0">
          <span className="text-2xs font-medium text-muted-foreground">
            Текущая активная модель:
          </span>
          <div
            data-testid="provider-current-model"
            className="truncate font-mono text-xs font-bold text-primary dark:text-primary"
          >
            {config.model || 'не выбрана'}
          </div>
        </div>
        <Badge variant="outline" className="shrink-0 rounded-lg font-mono text-2xs">
          {unlocked ? 'Выбрано' : 'Будет использована'}
        </Badge>
      </div>

      {provider === 'opencodeGo' && <GoModelProbe config={config} />}

      {/* Ошибка запроса: сообщение и выход — проверенный список по умолчанию.
          Показывается и при закрытом гейте, иначе пользователь остался бы без выбора. */}
      {!loading && error && (
        <div
          data-testid="provider-models-error"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{error}</span>
          {onDiagnose && (
            <button
              type="button"
              data-testid="provider-models-diagnose"
              onClick={onDiagnose}
              className="shrink-0 font-medium underline underline-offset-2 hover:no-underline"
            >
              Диагностика
            </button>
          )}
          <button
            type="button"
            onClick={onShowCurated}
            className="shrink-0 font-medium underline underline-offset-2 hover:no-underline"
          >
            Показать проверенный список по умолчанию
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 p-3 text-2xs text-primary dark:border-primary/30 dark:bg-primary/10">
          <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
          <span>Запрашиваем модели у источника…</span>
        </div>
      ) : !unlocked ? (
        <div
          data-testid="provider-models-locked"
          className="flex items-start gap-2 rounded-xl bg-zinc-50 p-3 text-2xs leading-snug text-muted-foreground dark:bg-zinc-800/40 dark:text-muted-foreground"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {isLocal
              ? 'Укажите адрес сервера и нажмите «Проверить соединение».'
              : 'Чтобы выбрать модель, введите ключ и запросите каталог источника.'}
          </span>
        </div>
      ) : (
        <>
          {curated && !error && (
            <p className="text-2xs leading-snug text-muted-foreground">
              Показан проверенный список по умолчанию — источник не ответил.
            </p>
          )}

          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Поиск по моделям…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="h-8 rounded-xl border-zinc-200 bg-white pl-9 text-xs dark:border-zinc-700 dark:bg-zinc-800"
            />
          </div>

          <div
            data-testid="provider-models-list"
            className="max-h-56 space-y-1.5 overflow-y-auto pr-1"
          >
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                {models.length === 0
                  ? 'Источник не прислал ни одной модели — проверьте ключ и повторите запрос.'
                  : `Модели по запросу «${search}» не найдены`}
              </div>
            ) : (
              filtered.map(m => {
                const isSelected = config.model === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectModel(m.id)}
                    className={`flex w-full items-start justify-between gap-2 rounded-xl border p-2.5 text-left transition-colors ${selectableRowClass(isSelected)}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="mb-0.5 flex flex-wrap items-center gap-2">
                        <span className="truncate text-xs font-bold leading-snug">{m.name}</span>
                        {m.tag && (
                          <span
                            className={`rounded px-1.5 text-2xs font-bold ${
                              isSelected
                                ? 'bg-primary/15 text-primary'
                                : 'bg-primary/10 text-primary dark:bg-primary/15'
                            }`}
                          >
                            {m.tag}
                          </span>
                        )}
                      </div>

                      {m.description && (
                        <p
                          className={`line-clamp-2 text-2xs leading-relaxed ${
                            isSelected ? 'text-primary' : 'text-muted-foreground dark:text-muted-foreground'
                          }`}
                        >
                          {m.description}
                        </p>
                      )}

                      <div
                        className={`mt-0.5 break-all font-mono text-2xs ${
                          isSelected ? 'text-primary' : 'text-muted-foreground'
                        }`}
                      >
                        id: {m.id}
                      </div>
                    </div>

                    {isSelected && <Check className="mt-0.5 h-4 w-4 shrink-0 text-white" />}
                  </button>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
};
