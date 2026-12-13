// icon-allow-file: SUCCESS и RETRY повторяются в статусах и кнопках панели — один смысл в разных состояниях
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DIAGNOSE,
  ERROR,
  EXTERNAL,
  MINUS,
  RETRY,
  SERVER,
  SUCCESS,
  WARNING,
} from '../icons/semantics';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { fetchProviderModels, type FetchedModel } from '../../utils/modelFetcher';
import {
  diagnoseLocalEndpoint,
  type LocalDiagnosisReport,
  type LocalDiagnosticStatus,
} from '../../utils/localDiagnostics';
import type { LocalDiagnosticFixId } from '../../utils/localDiagnosticFixes';
import { LOCAL_DIAGNOSTIC_FIXES } from '../../utils/localDiagnosticFixes';
import { LOCAL_LLM_SUGGESTED_BASES, mixedContentWarning } from '../../utils/localLlm';
import { emitAppCommand } from '../../utils/commandBus';
import { reportError } from '../../utils/errorReporter';
import { getErrorMessage } from '../../utils/errors';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { selectableChipClass } from '../ui/selection';
import { LocalChatPlayground } from './LocalChatPlayground';
import { LocalLatencySection } from './LocalLatencySection';

/**
 * Нативная панель «Локальные модели».
 *
 * Раньше локальный сервер настраивался только внутри диалога ключей API, а
 * «тест-чат» требовал ухода в рабочую зону. Здесь всё собрано в одном месте и,
 * главное, без iframe/WebContentsView: адрес, список моделей, диагностика и
 * стриминговый чат — обычные React-компоненты с семантическими токенами, поэтому
 * панель одинаково читается в классической теме и в «Глубине».
 *
 * Все сетевые вызовы идут напрямую в `baseUrl` (см. `utils/localLlm.ts`): для
 * localhost серверный прокси `/api/*` неприменим и не используется.
 */

const STATUS_ICONS: Record<LocalDiagnosticStatus, React.ComponentType<{ className?: string }>> = {
  ok: SUCCESS,
  warn: WARNING,
  error: ERROR,
  skip: MINUS,
};

const STATUS_TEXT: Record<LocalDiagnosticStatus, string> = {
  ok: 'text-success',
  warn: 'text-warning',
  error: 'text-danger',
  skip: 'text-muted-foreground',
};

/** Первая неисправность, у которой есть готовая подсказка. */
function firstFix(report: LocalDiagnosisReport | null): { id: LocalDiagnosticFixId; summary: string } | null {
  const step = report?.steps.find(item => item.status !== 'ok' && item.fixId);
  if (!step?.fixId) return null;
  return { id: step.fixId, summary: LOCAL_DIAGNOSTIC_FIXES[step.fixId].summary };
}

export interface LocalModelsWebUiProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const LocalModelsWebUi: React.FC<LocalModelsWebUiProps> = ({ open, onOpenChange }) => {
  const config = useSettingsStore(state => state.settings.local);
  const updateProviderConfig = useSettingsStore(state => state.updateProviderConfig);

  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [report, setReport] = useState<LocalDiagnosisReport | null>(null);
  const [models, setModels] = useState<FetchedModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);

  // Адрес берём из настроек, но проверки запускаем по свежему значению: реф не
  // заставляет переподписываться колбэки на каждый символ ввода.
  const baseUrlRef = useRef(config.baseUrl ?? '');
  baseUrlRef.current = config.baseUrl ?? '';

  const refreshModels = useCallback(async () => {
    const baseUrl = baseUrlRef.current;
    if (!baseUrl.trim()) {
      setModels([]);
      setModelsError('Укажите адрес локального сервера — без него список моделей не запросить.');
      return;
    }
    setModelsLoading(true);
    setModelsError(null);
    try {
      // `fetchProviderModels('local', …)` сам пробует `/v1/models`, а затем
      // `/api/tags` (Ollama). Ни один из этих запросов не идёт в наш `/api/*`.
      const list = await fetchProviderModels('local', '', undefined, baseUrl);
      setModels(list);
    } catch (error: unknown) {
      setModels([]);
      reportError(error, 'settings.local-models', { silent: true });
      // Ошибка `fetchProviderModels` общая для облачных провайдеров и
      // подсказывает OpenRouter. Для локального сервера это ложный совет:
      // чаще всего Ollama/LM Studio не запущен или не отдаёт CORS.
      setModelsError(
        'Не удалось подключиться к локальному серверу. Проверьте, что Ollama/LM Studio запущен, адрес верный, а CORS разрешает этот origin.'
      );
    } finally {
      setModelsLoading(false);
    }
  }, []);

  // Первое открытие панели загружает список: ключ локальному провайдеру не нужен.
  useEffect(() => {
    if (open) void refreshModels();
  }, [open, refreshModels]);

  const changeBaseUrl = (value: string) => {
    updateProviderConfig('local', { baseUrl: value });
    // Адрес изменился — старый отчёт и список больше ничего не подтверждают.
    setReport(null);
    setCheckError(null);
    setModels([]);
    setModelsError(null);
  };

  const runCheck = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      const next = await diagnoseLocalEndpoint({ baseUrl: baseUrlRef.current, model: config.model });
      setReport(next);
    } catch (error: unknown) {
      reportError(error, 'settings.local-models.check', { silent: true });
      setCheckError(getErrorMessage(error, 'Не удалось проверить локальный сервер'));
      setReport(null);
    } finally {
      setChecking(false);
    }
  };

  const selectModel = (id: string) => {
    updateProviderConfig('local', { model: id });
  };

  const openApiSettings = () => {
    // Один диалог на приложение: закрываем панель, затем уходим в ключи API.
    onOpenChange(false);
    emitAppCommand({ type: 'open-api-settings' });
  };

  const warning = mixedContentWarning(config.baseUrl ?? '');
  const fix = firstFix(report);
  const selected = (config.model ?? '').trim();

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      title="Локальные модели"
      description="Свой сервер на устройстве: адрес, список моделей и тест-чат."
      icon={<SERVER className="h-5 w-5" />}
      size="3xl"
      testId="local-models-dialog"
      bodyClassName="space-y-5 p-4 sm:p-6"
    >
      {/* 1. Статус подключения */}
      <section
        data-testid="local-models-status"
        className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-foreground">Адрес сервера</h3>
            <p className="mt-0.5 text-2xs leading-snug text-muted-foreground">
              OpenAI-совместимый сервер (Ollama, LM Studio, llama.cpp, vLLM). Проверка проходит
              пять шагов и называет причину, если что-то не сошлось.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            data-testid="local-models-check"
            onClick={() => void runCheck()}
            disabled={checking}
            className="h-8 shrink-0 gap-1.5 rounded-xl text-xs"
          >
            {checking ? <RETRY className="h-3.5 w-3.5 animate-spin" /> : <DIAGNOSE className="h-3.5 w-3.5" />}
            {checking ? 'Проверяем…' : report ? 'Проверить снова' : 'Проверить'}
          </Button>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="local-models-base" className="text-2xs font-medium text-muted-foreground">
            Адрес локального сервера
          </Label>
          <Input
            id="local-models-base"
            data-testid="local-models-base-url"
            list="local-models-suggested-bases"
            value={config.baseUrl ?? ''}
            onChange={event => changeBaseUrl(event.target.value)}
            placeholder="http://localhost:11434"
            autoComplete="off"
            spellCheck={false}
            className="h-9 rounded-xl font-mono text-xs"
          />
          <datalist id="local-models-suggested-bases">
            {LOCAL_LLM_SUGGESTED_BASES.map(base => (
              <option key={base} value={base} />
            ))}
          </datalist>
        </div>

        {warning && (
          <p
            data-testid="local-models-mixed-warning"
            className="rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-snug text-warning"
          >
            {warning}
          </p>
        )}
        {checkError && (
          <p
            data-testid="local-models-check-error"
            className="rounded-xl border border-danger/25 bg-danger/10 p-2.5 text-2xs leading-snug text-danger"
          >
            {checkError}
          </p>
        )}

        {report && (
          <>
            <ol data-testid="local-models-diagnostics" className="space-y-1.5">
              {report.steps.map(step => {
                const Icon = STATUS_ICONS[step.status];
                return (
                  <li
                    key={step.id}
                    data-testid={`local-models-step-${step.id}`}
                    data-status={step.status}
                    className="flex items-start gap-2 text-2xs leading-snug"
                  >
                    <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${STATUS_TEXT[step.status]}`} />
                    <span className="min-w-0">
                      <span className="font-semibold text-foreground">{step.title}.</span>{' '}
                      <span className="text-muted-foreground">{step.detail}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
            {fix && (
              <p
                data-testid="local-models-fix"
                className="rounded-xl border border-border bg-muted/40 p-2.5 text-2xs leading-snug text-foreground"
              >
                {fix.summary}
              </p>
            )}
          </>
        )}
      </section>

      {/* 2. Список моделей */}
      <section
        data-testid="local-models-section"
        className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-foreground">Модели на сервере</h3>
            <p className="mt-0.5 text-2xs leading-snug text-muted-foreground">
              Выбранная модель используется рабочими этапами и тест-чатом ниже.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            data-testid="local-models-refresh"
            onClick={() => void refreshModels()}
            disabled={modelsLoading || !baseUrlRef.current.trim()}
            className="h-8 shrink-0 gap-1.5 rounded-xl text-xs"
          >
            <RETRY className={`h-3.5 w-3.5 ${modelsLoading ? 'animate-spin' : ''}`} />
            {modelsLoading ? 'Загружаем…' : 'Обновить'}
          </Button>
        </div>

        {modelsLoading && (
          <p data-testid="local-models-loading" className="text-2xs text-muted-foreground">
            Загружаем список моделей…
          </p>
        )}
        {!modelsLoading && modelsError && (
          <div
            data-testid="local-models-error"
            className="space-y-2 rounded-xl border border-warning/25 bg-warning/10 p-3 text-2xs leading-snug text-warning"
          >
            <p>{modelsError}</p>
            <Button
              variant="outline"
              size="xs"
              data-testid="local-models-retry"
              onClick={() => void refreshModels()}
            >
              Повторить
            </Button>
          </div>
        )}
        {!modelsLoading && !modelsError && models.length === 0 && (
          <p
            data-testid="local-models-empty"
            className="rounded-xl border border-border bg-muted/40 p-3 text-2xs leading-snug text-muted-foreground"
          >
            Сервер вернул пустой список. Загрузите модель в Ollama/LM Studio и нажмите «Обновить».
          </p>
        )}
        {models.length > 0 && (
          <ul data-testid="local-models-list" className="space-y-1.5">
            {models.map(model => {
              const isSelected = model.id === selected;
              return (
                <li key={model.id}>
                  <button
                    type="button"
                    data-testid={`local-model-option-${model.id}`}
                    data-selected={isSelected ? 'true' : 'false'}
                    aria-pressed={isSelected}
                    onClick={() => selectModel(model.id)}
                    className={selectableChipClass(isSelected) + ' flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs'}
                  >
                    <span className="min-w-0 break-all font-medium">{model.name}</span>
                    {isSelected && <SUCCESS className="h-3.5 w-3.5 shrink-0 text-primary" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 3. Тест-чат: история живёт только в этой сессии */}
      <LocalChatPlayground
        config={config}
        onConfigChange={patch => updateProviderConfig('local', patch)}
      />

      {/* 4. Ссылки и замер скорости */}
      <section className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <h3 className="text-sm font-bold text-foreground">Связанные настройки</h3>
        <Button
          variant="outline"
          size="sm"
          data-testid="local-models-open-api-settings"
          onClick={openApiSettings}
          className="h-8 justify-start gap-1.5 rounded-xl text-xs"
        >
          <EXTERNAL className="h-3.5 w-3.5 text-primary" />
          Ключи и модели API…
        </Button>
      </section>

      {/* «Замерить скорость» — тот же блок, что и в диалоге ключей: рекомендация
          таймаута остаётся предложением, а не применяется молча. */}
      <LocalLatencySection
        config={config}
        verified={report?.status === 'ok' || models.length > 0}
        onChange={patch => updateProviderConfig('local', patch)}
      />
    </ModalShell>
  );
};
