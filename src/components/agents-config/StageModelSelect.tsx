import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Cpu, Info, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { SegmentedControl } from '../ui/segmented-control';
import { selectableChipClass, selectableRowClass } from '../ui/selection';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { LLMProvider } from '../../types/api';
import type { StageModelRoute } from '../../types/pipeline';
import { DEFAULT_CURATED_MODELS, PROVIDER_METADATA } from '../settings/apiProviderCatalog';
import { FetchedModel, fetchProviderModels } from '../../utils/modelFetcher';
import { ROUTE_PROVIDER_LABELS, hasRouteCredentials } from '../../utils/stageModelRouting';
import { PROVIDER_ORDER } from '../../data/providers';
import { getModelCapabilities } from '../../data/modelCapabilities';
import {
  MODEL_PRICING_DISCLAIMER,
  formatModelPrice,
  getModelPricing,
} from '../../data/modelPricing';
import { formatTokens } from '../../utils/tokenFormat';

/** Какую часть маршрута редактируем: основную модель этапа или его резерв. */
type Segment = 'primary' | 'fallback';

export interface StageModelSelectProps {
  /** Основная модель этапа (`undefined` — как в настройках API). */
  model?: StageModelRoute;
  /** Резерв этапа (раньше глобального резерва). */
  fallbackModel?: StageModelRoute;
  /** Изменения применяются сразу — кнопка «Готово» только закрывает модалку. */
  onChange: (next: { model?: StageModelRoute; fallbackModel?: StageModelRoute }) => void;
  /** Подпись в шапке модалки. */
  title?: string;
  /** Модель не нужна внешнему чату — ячейка приглушается. */
  disabled?: boolean;
}

/**
 * Пикер модели этапа: триггер в виде селекта и модалка с сегментом
 * «Основная / Резерв», чипами провайдеров, списком моделей и полем своей модели.
 *
 * Повторяет логику `ExternalChatSelect` (одно место выбора на всё приложение) и
 * правилу «сводка обновляется сразу»: применяем выбор в момент клика, поэтому
 * карточка этапа перерисовывается без отдельного «Сохранить».
 */
export const StageModelSelect: React.FC<StageModelSelectProps> = ({
  model,
  fallbackModel,
  onChange,
  title = 'Модель этапа',
  disabled = false,
}) => {
  const settings = useSettingsStore(state => state.settings);
  const [open, setOpen] = useState(false);
  const [segment, setSegment] = useState<Segment>('primary');
  const [provider, setProvider] = useState<LLMProvider>(settings.defaultProvider);
  const [query, setQuery] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [fetched, setFetched] = useState<FetchedModel[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  /**
   * Модель в панели описания: наведение или Tab по строке.
   *
   * Начальное значение — уже выбранная модель этапа, и оно ставится **один раз**
   * (инициализатор состояния), а не эффектом открытия: эффект перезаписывал
   * фокус после наведения, если срабатывал на кадр позже, и панель показывала
   * чужую модель.
   */
  const [focusedModelId, setFocusedModelId] = useState<string | null>(model?.model ?? null);

  const activeRoute = segment === 'primary' ? model : fallbackModel;

  // Триггер: «Как в настройках · deepseek-chat» либо «Локальная · qwen2.5:7b».
  const triggerLabel = activePrimaryLabel(model, settings);

  // Открытие модалки и смена чипа начинают с уже выбранного провайдера.
  // Зависимости — примитивы (`model?.provider`, `settings.defaultProvider`),
  // поэтому повторный запуск ограничен сменой провайдера, а не каждой
  // перерисовкой: цикл «эффект → setProvider → эффект» здесь невозможен.
  useEffect(() => {
    if (!open) return;
    setSegment('primary');
    setQuery('');
    setCustomModel('');
    setProvider(model?.provider ?? settings.defaultProvider);
  }, [open, model?.provider, settings.defaultProvider]);

  // Список моделей: курируемый каталог + живой запрос к провайдеру.
  useEffect(() => {
    if (!open) return;
    if (!hasRouteCredentials({ provider })) {
      setFetched([]);
      setFetchError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setFetchError(null);
    const config = settings[provider];
    fetchProviderModels(provider, config.apiKey, config.customEndpoint, config.baseUrl)
      .then(models => {
        if (!cancelled) setFetched(models);
      })
      .catch(error => {
        if (!cancelled) {
          setFetched([]);
          setFetchError(error instanceof Error ? error.message : 'Не удалось получить список моделей');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, provider, settings]);

  const models = useMemo(() => {
    const merged = new Map<string, FetchedModel>();
    for (const item of [...DEFAULT_CURATED_MODELS[provider], ...fetched]) {
      if (!merged.has(item.id)) merged.set(item.id, item);
    }
    const list = Array.from(merged.values());
    const needle = query.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(
      item => item.id.toLowerCase().includes(needle) || item.name.toLowerCase().includes(needle)
    );
  }, [provider, fetched, query]);

  const applyRoute = (route: StageModelRoute | undefined) => {
    if (segment === 'primary') onChange({ model: route, fallbackModel });
    else onChange({ model, fallbackModel: route });
  };

  const selectModel = (id: string) => {
    applyRoute({ provider, model: id });
    setOpen(false);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        data-testid="stage-model-trigger"
        className="h-8 w-full justify-between gap-2 rounded-lg border-zinc-200 px-2.5 text-xs font-normal dark:border-zinc-700"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Cpu className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{triggerLabel}</span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </Button>

      <ModalShell
        open={open}
        onOpenChange={next => setOpen(next)}
        size="lg"
        icon={<Cpu className="h-5 w-5" />}
        title={title}
        description="Основная модель этапа и её резерв. Изменения применяются сразу."
        footer={
          <Button variant="ghost" className="rounded-xl" onClick={() => setOpen(false)}>
            Готово
          </Button>
        }
      >
        <div className="space-y-4">
          {/* Сегмент: какая часть маршрута правится */}
          <SegmentedControl
            value={segment}
            onChange={value => {
              setSegment(value);
              const route = value === 'primary' ? model : fallbackModel;
              if (route) setProvider(route.provider);
            }}
            ariaLabel="Что редактируем: основную модель или резерв"
            size="sm"
            fill
            options={[
              { id: 'primary', label: 'Основная', testId: 'stage-model-segment-primary' },
              { id: 'fallback', label: 'Резерв', testId: 'stage-model-segment-fallback' },
            ]}
          />

          {/* Сброс на настройки API / отказ от своего резерва */}
          <button
            type="button"
            data-testid="stage-model-reset"
            onClick={() => {
              applyRoute(undefined);
              setOpen(false);
            }}
            className={cn(
              'w-full px-3 py-2 text-left text-xs',
              selectableRowClass(!activeRoute)
            )}
          >
            <span className="font-semibold">
              {segment === 'primary' ? 'Как в настройках API' : 'Без своего резерва'}
            </span>
            <span className="mt-0.5 block text-2xs text-muted-foreground">
              {segment === 'primary'
                ? `Активный провайдер: ${ROUTE_PROVIDER_LABELS[settings.defaultProvider]} · ${settings[settings.defaultProvider].model || 'модель не выбрана'}`
                : 'Резерв из настроек API: он сработает, как раньше'}
            </span>
          </button>

          {/* Чипы провайдеров */}
          <div className="flex flex-wrap gap-1.5">
            {PROVIDER_ORDER.map(value => {
              const available = hasRouteCredentials({ provider: value });
              return (
                <button
                  key={value}
                  type="button"
                  disabled={!available}
                  aria-pressed={provider === value}
                  data-testid={`stage-model-provider-${value}`}
                  onClick={() => {
                    if (!available) return;
                    setProvider(value);
                    setQuery('');
                    setFocusedModelId(null);
                  }}
                  className={cn(
                    'rounded-xl border px-2.5 py-1 text-2xs font-semibold transition-colors',
                    provider === value
                      ? selectableChipClass(true)
                      : available
                        ? selectableChipClass(false)
                        : 'cursor-not-allowed border-dashed border-zinc-200 text-zinc-400 dark:border-zinc-700 dark:text-muted-foreground'
                  )}
                >
                  {PROVIDER_METADATA[value].tabTitle}
                  {!available && <span className="ml-1 font-normal">Нет ключа</span>}
                </button>
              );
            })}
          </div>

          {provider !== 'local' && (
            <p className="text-2xs leading-snug text-muted-foreground">{PROVIDER_METADATA[provider].hint}</p>
          )}

          {/* Поиск по списку моделей */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Поиск по названию или id"
              aria-label="Поиск модели"
              className="h-8 rounded-lg pl-8 text-xs"
            />
          </div>

          {/* Список моделей слева, панель описания справа: выбор и справка рядом. */}
          <div className="flex flex-col gap-3 sm:flex-row">
            {/* Курсор ушёл — панель снова подсказка, а не забытая модель. */}
            <div
              onMouseLeave={() => setFocusedModelId(null)}
              className="max-h-64 min-w-0 flex-1 space-y-1 overflow-y-auto scrollbar-soft pr-1"
            >
              {models.length === 0 ? (
                <p className="rounded-xl bg-zinc-50 px-3 py-4 text-center text-2xs text-muted-foreground dark:bg-zinc-800/40">
                  {loading
                    ? 'Загружаем список моделей…'
                    : 'Список пуст — укажите модель вручную ниже.'}
                </p>
              ) : (
                models.map(item => {
                  const isSelected =
                    activeRoute?.provider === provider && activeRoute?.model === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`stage-model-option-${item.id}`}
                      onClick={() => selectModel(item.id)}
                      onMouseEnter={() => setFocusedModelId(item.id)}
                      onFocus={() => setFocusedModelId(item.id)}
                      className={cn(
                        'flex w-full items-start justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors',
                        selectableRowClass(isSelected)
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                          {item.name}
                        </span>
                        <span className="block truncate text-2xs text-muted-foreground">
                          {item.id}
                        </span>
                      </span>
                      {item.tag && (
                        <span className="shrink-0 rounded-lg bg-zinc-100 px-1.5 py-0.5 text-2xs text-muted-foreground dark:bg-zinc-800 dark:text-zinc-300">
                          {item.tag}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Высота панели зарезервирована: без этого модалка вырастала при
                заполнении подсказки, перецентрировалась — и строка под курсором
                менялась, пока панель уже показывала другую модель. */}
            <aside
              data-testid="stage-model-detail"
              className="shrink-0 border-zinc-200/80 text-2xs leading-snug dark:border-zinc-800 sm:min-h-[20rem] sm:w-60 sm:border-l sm:pl-3"
            >
              <ModelDetail
                provider={provider}
                modelId={focusedModelId}
                entry={models.find(item => item.id === focusedModelId) ?? null}
              />
            </aside>
          </div>

          {loading && <p className="text-2xs text-muted-foreground">Обновляем список моделей…</p>}
          {fetchError && !loading && (
            <p className="text-2xs text-danger">Список моделей недоступен: {fetchError}</p>
          )}

          {/* Своя модель: локальные серверы и новые модели */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Input
                value={customModel}
                onChange={event => setCustomModel(event.target.value)}
                placeholder={provider === 'local' ? 'qwen2.5:7b' : 'Своя модель (id)'}
                aria-label="Своя модель (id)"
                data-testid="stage-model-custom-input"
                className="h-8 rounded-lg text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!customModel.trim()}
                data-testid="stage-model-custom-apply"
                onClick={() => {
                  const id = customModel.trim();
                  if (!id) return;
                  applyRoute({ provider, model: id });
                  setCustomModel('');
                  setOpen(false);
                }}
                className="h-8 shrink-0 rounded-lg text-2xs"
              >
                Применить
              </Button>
            </div>
            {provider === 'local' && (
              <p className="text-2xs leading-snug text-muted-foreground">
                Адрес локального сервера задаётся в настройках API.
              </p>
            )}
          </div>

          <p className="flex items-start gap-1.5 rounded-xl bg-zinc-50 px-3 py-2 text-2xs leading-snug text-muted-foreground dark:bg-zinc-900">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span>
              Точность нужна — берите модель посильнее; Хранителю мира хватает локальной 7B. Если
              модель этапа недоступна, этап уйдёт во внешний чат с готовым промптом.
            </span>
          </p>
        </div>
      </ModalShell>
    </>
  );
};

/**
 * «Когда брать» — одно правило на модель, выведенное из её возможностей.
 *
 * Каталог не хранит советов по применению, а придумывать текст на каждую модель
 * значит завести вторую таблицу, которая разъедется с `modelCapabilities`.
 * Поэтому подпись говорит то, что действительно следует из типа модели.
 */
function modelWhenToUse(caps: { kind: string; supportsJsonMode: boolean }): string {
  if (caps.kind === 'reasoner') {
    return 'Структура, анализ и проверка связности: модель думает дольше и не отдаёт JSON-режим.';
  }
  if (!caps.supportsJsonMode) {
    return 'Проза и диалоги: модель не держит строгий JSON-ответ.';
  }
  return 'Проза, диалоги и служебные этапы с JSON-ответом.';
}

/**
 * Панель модели: описание, контекст, возможности и цена.
 *
 * Выбор модели — это выбор между «сильной» и «дешёвой», поэтому справка стоит
 * рядом со списком, а не в подсказке к строке: контекст и цена сравниваются
 * глазами, а не памятью. Цена — ориентир из `data/modelPricing.ts`; у моделей вне
 * курируемого каталога её нет, и панель честно отправляет к провайдеру.
 */
const ModelDetail: React.FC<{
  provider: LLMProvider;
  modelId: string | null;
  entry: FetchedModel | null;
}> = ({ provider, modelId, entry }) => {
  if (!modelId) {
    return (
      <p className="text-2xs leading-snug text-muted-foreground">
        Наведите модель, чтобы увидеть контекст, возможности и ориентировочную цену.
      </p>
    );
  }

  const caps = getModelCapabilities(provider, modelId);
  const price = getModelPricing(provider, modelId);

  return (
    <div className="space-y-2">
      <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-50">
        {entry?.name ?? modelId}
      </span>
      <span className="block font-mono text-2xs text-muted-foreground">{modelId}</span>

      <p className="text-2xs leading-relaxed text-zinc-500 dark:text-zinc-400">
        {entry?.description || 'Описание у провайдера не задано.'}
      </p>

      <dl className="space-y-1">
        <div className="flex gap-2">
          <dt className="w-[68px] shrink-0 font-semibold text-zinc-700 dark:text-zinc-300">
            Контекст
          </dt>
          <dd className="min-w-0 flex-1 text-zinc-500 dark:text-zinc-400">
            {entry?.contextLength
              ? `≈ ${formatTokens(entry.contextLength)} токенов`
              : 'провайдер не отдал'}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-[68px] shrink-0 font-semibold text-zinc-700 dark:text-zinc-300">
            JSON-режим
          </dt>
          <dd className="min-w-0 flex-1 text-zinc-500 dark:text-zinc-400">
            {caps.supportsJsonMode ? 'есть' : 'нет — только текст'}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-[68px] shrink-0 font-semibold text-zinc-700 dark:text-zinc-300">
            Температура
          </dt>
          <dd className="min-w-0 flex-1 text-zinc-500 dark:text-zinc-400">
            {caps.supportsTemperature ? 'учитывается' : 'игнорируется'}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="w-[68px] shrink-0 font-semibold text-zinc-700 dark:text-zinc-300">Цена</dt>
          <dd className="min-w-0 flex-1 text-zinc-500 dark:text-zinc-400">
            {provider === 'local'
              ? 'локальная модель — без оплаты за токены'
              : price
                ? formatModelPrice(price)
                : 'цена у провайдера'}
            {price?.note && <span className="block text-muted-foreground">{price.note}</span>}
          </dd>
        </div>
      </dl>

      {price && provider !== 'local' && (
        <p className="text-2xs leading-snug text-muted-foreground">{MODEL_PRICING_DISCLAIMER}.</p>
      )}

      <p className="rounded-lg bg-zinc-50 px-2 py-1.5 text-2xs leading-snug text-muted-foreground dark:bg-zinc-800/40">
        {modelWhenToUse(caps)}
      </p>
    </div>
  );
};

/** Подпись основной модели для триггера: без выбора — модель активного провайдера. */
function activePrimaryLabel(
  model: StageModelRoute | undefined,
  settings: ReturnType<typeof useSettingsStore.getState>['settings']
): string {
  const provider = model?.provider ?? settings.defaultProvider;
  const modelId = model?.model?.trim() || settings[provider]?.model?.trim();
  if (!model) return `Как в настройках${modelId ? ` · ${modelId}` : ''}`;
  return modelId ? `${ROUTE_PROVIDER_LABELS[provider]} · ${modelId}` : ROUTE_PROVIDER_LABELS[provider];
}
