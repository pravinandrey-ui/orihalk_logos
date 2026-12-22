import React, { useState, useEffect } from 'react';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { LLMProvider } from '../../types/api';
import { fetchProviderModels, FetchedModel } from '../../utils/modelFetcher';
import { errorMessage } from '../../utils/jsonValue';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { ProviderTokenSaving } from './ProviderTokenSaving';
import { BibleContinuitySection } from './BibleContinuitySection';
import { TokenSavingDefaultsSection } from './TokenSavingDefaultsSection';
import { HumanizationLevelSection } from './HumanizationLevelSection';
import { NO_AUTOFILL_PROPS, secretFieldProps } from '../ui/fieldSemantics';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import {
  KeyRound,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  Server,
} from 'lucide-react';
import { DEFAULT_CURATED_MODELS, PROVIDER_METADATA } from './apiProviderCatalog';
import { ForgetKeysButton } from './ForgetKeysButton';
import { ProviderModelsSection } from './ProviderModelsSection';
import { ImageSettingsCard } from './ImageSettingsCard';
import { ILLUSTRATION } from '../icons/semantics';
import { LocalLatencySection } from './LocalLatencySection';
import { LocalDiagnosticsSection } from './LocalDiagnosticsSection';
import { LOCAL_LLM_SUGGESTED_BASES, mixedContentWarning } from '../../utils/localLlm';
import { PROVIDER_ORDER } from '../../data/providers';
import { Badge } from '../ui/badge';

interface ApiSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const ApiSettingsModal: React.FC<ApiSettingsModalProps> = ({ open, onOpenChange }) => {
  const settings = useSettingsStore(state => state.settings);
  const updateProviderConfig = useSettingsStore(state => state.updateProviderConfig);
  const setDefaultProvider = useSettingsStore(state => state.setDefaultProvider);
  const setFallbackProvider = useSettingsStore(state => state.setFallbackProvider);
  const hasKeyForProvider = useSettingsStore(state => state.hasKeyForProvider);
  const rememberKeys = useSettingsStore(state => state.rememberKeys);
  const setRememberKeys = useSettingsStore(state => state.setRememberKeys);
  // Модалка открывается на текущем основном провайдере, а не всегда на OpenRouter.
  const [activeTab, setActiveTab] = useState<LLMProvider>(settings.defaultProvider);
  const [section, setSection] = useState<'text' | 'images'>('text');
  const [testStatus, setTestStatus] = useState<{ [K in LLMProvider]?: 'testing' | 'success' | 'error' }>({});
  const requests = React.useRef<Partial<Record<LLMProvider, number>>>({});
  const testMessage = testStatus[activeTab] === 'success'
    ? 'Список моделей получен из источника. Доступ к генерации проверяется отдельно.'
    : null;
  /**
   * Ключ (или адрес локального сервера) подтверждён источником в этой сессии.
   * Живёт в состоянии модалки: она смонтирована постоянно (`pages/Index.tsx`),
   * а новых ключей хранения не заводим — «проверено» не должно переживать
   * перезагрузку, потому что сами ключи по умолчанию не сохраняются.
   */
  const [verified, setVerified] = useState<Record<LLMProvider, boolean>>({
    openrouter: false,
    opencodeGo: false,
    openai: false,
    gemini: false,
    deepseek: false,
    anthropic: false,
    local: false,
  });

  // Модели по провайдерам (начинаем со стартового списка)
  const [providerModels, setProviderModels] = useState<Record<LLMProvider, FetchedModel[]>>(DEFAULT_CURATED_MODELS);
  const [isFetchingModels, setIsFetchingModels] = useState<Record<LLMProvider, boolean>>({
    openrouter: false,
    opencodeGo: false,
    openai: false,
    gemini: false,
    deepseek: false,
    anthropic: false,
    local: false,
  });
  const [errors, setErrors] = useState<Partial<Record<LLMProvider, string>>>({});
  const fetchError = errors[activeTab] ?? null;
  /**
   * Блок «Проверить окружение» раскрыт. Открывается сам после сбоя проверки
   * локального адреса: причина сбоя `fetch` в браузере не читается, поэтому
   * вместо догадок сразу показываем шаги диагностики.
   */
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  /** Показан курируемый каталог вместо ответа источника (после ошибки). */
  const [curatedFallback, setCuratedFallback] = useState<Record<LLMProvider, boolean>>({
    openrouter: false,
    opencodeGo: false,
    openai: false,
    gemini: false,
    deepseek: false,
    anthropic: false,
    local: false,
  });

  /**
   * Главное действие блока моделей: проверить ключ/адрес и получить список
   * моделей источника. Успех = источник ответил списком (значит, ключ принят),
   * после чего выбор модели открывается.
   */
  const verifyProvider = async (prov: LLMProvider) => {
    const config = settings[prov];
    const isLocal = prov === 'local';
    const request = (requests.current[prov] ?? 0) + 1;
    requests.current[prov] = request;
    const isCurrent = () => requests.current[prov] === request;
    const setFetchError = (message?: string) => setErrors(prev => ({ ...prev, [prov]: message }));
    setFetchError();
    setCuratedFallback(prev => ({ ...prev, [prov]: false }));

    if (isLocal && !(config.baseUrl || '').trim()) {
      setVerified(prev => ({ ...prev, [prov]: false }));
      setTestStatus(prev => ({ ...prev, [prov]: 'error' }));
      setFetchError('Укажите адрес локального сервера — без него список моделей не запросить.');
      return;
    }
    if (!isLocal && !config.apiKey.trim()) {
      setVerified(prev => ({ ...prev, [prov]: false }));
      setTestStatus(prev => ({ ...prev, [prov]: 'error' }));
      setFetchError('Введите API-ключ и повторите проверку.');
      return;
    }

    setIsFetchingModels(prev => ({ ...prev, [prov]: true }));
    setTestStatus(prev => ({ ...prev, [prov]: 'testing' }));

    try {
      const models = await fetchProviderModels(
        prov,
        config.apiKey.trim(),
        config.customEndpoint,
        config.baseUrl
      );
      if (!isCurrent()) return;
      if (!models || models.length === 0) {
        throw new Error('Источник не вернул моделей для выбора.');
      }
      setProviderModels(prev => ({ ...prev, [prov]: models }));
      setVerified(prev => ({ ...prev, [prov]: true }));
      setTestStatus(prev => ({ ...prev, [prov]: 'success' }));
    } catch (e: unknown) {
      if (!isCurrent()) return;
      // Ошибка не запирает пользователя: остаётся проверенный список по умолчанию.
      setVerified(prev => ({ ...prev, [prov]: false }));
      setTestStatus(prev => ({ ...prev, [prov]: 'error' }));
      setFetchError(errorMessage(e, 'Источник моделей недоступен.'));
      // Локальный адрес: «не удалось связаться» ничего не объясняет — открываем
      // диагностику, она назовёт причину (CORS, сервер не запущен, не тот путь).
      if (isLocal) setDiagnosticsOpen(true);
    } finally {
      if (isCurrent()) setIsFetchingModels(prev => ({ ...prev, [prov]: false }));
    }
  };

  /**
   * Переключение вкладки источника. Автозапрос списка остаётся только у
   * локальной модели: ключ ей не нужен, а адрес уже известен — источник
   * отвечает сразу (у остальных без ключа запрашивать нечего).
   */
  const switchTab = (prov: LLMProvider) => {
    setActiveTab(prov);
    setDiagnosticsOpen(false);
    if (prov === 'local' && !verified.local && !isFetchingModels.local) {
      if ((settings.local.baseUrl || '').trim()) void verifyProvider('local');
    }
  };

  /** Фолбэк после ошибки: выбрать модель из проверенного курируемого каталога. */
  const showCuratedModels = (prov: LLMProvider) => {
    setProviderModels(prev => ({ ...prev, [prov]: DEFAULT_CURATED_MODELS[prov] }));
    setCuratedFallback(prev => ({ ...prev, [prov]: true }));
    setTestStatus(prev => ({ ...prev, [prov]: undefined }));
    setErrors(prev => ({ ...prev, [prov]: undefined }));
  };

  // Открытие модалки: вкладка — текущий основной провайдер, статусы сброшены.
  useEffect(() => {
    if (!open) return;
    setActiveTab(useSettingsStore.getState().settings.defaultProvider);
    setSection('text');
  }, [open]);

  /**
   * Сброс подтверждения источника у провайдера.
   *
   * Ключ, адрес или шлюз изменились — прежняя проверка больше ничего не
   * подтверждает. Живёт это в одном месте: сбрасываются и флаг `verified`, и
   * `testStatus`, и текст сообщения, иначе футер продолжал бы говорить
   * «Соединение проверено» про уже другой ключ.
   */
  const resetVerification = (prov: LLMProvider) => {
    requests.current[prov] = (requests.current[prov] ?? 0) + 1;
    setIsFetchingModels(prev => ({ ...prev, [prov]: false }));
    setVerified(prev => ({ ...prev, [prov]: false }));
    setTestStatus(prev => ({ ...prev, [prov]: undefined }));
    setErrors(prev => ({ ...prev, [prov]: undefined }));
    setCuratedFallback(prev => ({ ...prev, [prov]: false }));
  };

  const handleKeyChange = (provider: LLMProvider, key: string) => {
    updateProviderConfig(provider, { apiKey: key });
    resetVerification(provider);
  };

  /** Адрес локального сервера: правка сбрасывает подтверждение источника. */
  const handleLocalBaseChange = (baseUrl: string) => {
    updateProviderConfig('local', { baseUrl });
    resetVerification('local');
  };

  const handleModelSelect = (provider: LLMProvider, modelId: string) => {
    updateProviderConfig(provider, { model: modelId });
  };

  const handleCustomEndpointChange = (provider: LLMProvider, customEndpoint: string) => {
    updateProviderConfig(provider, { customEndpoint: customEndpoint.trim() || undefined });
    resetVerification(provider);
  };

  const activeModelsList = providerModels[activeTab] || [];
  const activeIsLocal = activeTab === 'local';
  const activeTestStatus = testStatus[activeTab];

  /**
   * Футер диалога: статус проверки слева, «Готово» справа. Шапка и футер
   * неподвижны — прокручивается только тело (`ModalShell`). Проверка ключа живёт
   * в блоке моделей: одна главная кнопка вместо двух дублей.
   */
  const footer = (
    <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <div
        data-testid="api-settings-test-status"
        className="min-w-0 flex-1 text-2xs leading-snug"
        aria-live="polite"
      >
        {section === 'images' ? (
          <span className="text-muted-foreground">
            Генератор изображений: провайдер, адрес, модель и ключ
          </span>
        ) : activeTestStatus === 'testing' ? (
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Проверяем соединение…
          </span>
        ) : activeTestStatus === 'success' ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-success dark:text-success">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> Каталог получен
          </span>
        ) : activeTestStatus === 'error' ? (
          <span className="flex items-start gap-1.5 text-danger line-clamp-2 break-words">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 break-words">{fetchError || testMessage || 'Проверка не прошла'}</span>
          </span>
        ) : (
          <span className="text-muted-foreground">
            {curatedFallback[activeTab] ? 'Резервный каталог' : activeIsLocal ? 'Ключ не нужен — проверьте соединение' : 'Каталог не загружен'}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Button
          onClick={() => onOpenChange(false)}
          className="bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs px-5"
        >
          Готово
        </Button>
      </div>
    </div>
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="3xl"
      icon={<KeyRound className="h-5 w-5" />}
      title="Ключи и модели API"
      description="Текст и изображения: провайдеры, модели и проверка подключения"
      footer={footer}
    >
      {/* 1. Выбор активного и fallback провайдера — только для текстовых моделей. */}
      {section === 'text' && (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 mb-6">
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-muted-foreground">
            Основной провайдер
          </Label>
          <Select
            value={settings.defaultProvider}
            onValueChange={(val: LLMProvider) => {
              setDefaultProvider(val);
              // Вкладка правки следует за основным провайдером: выбрали его —
              // сразу видно, что у него с ключом и моделями.
              setActiveTab(val);
            }}
          >
            <SelectTrigger className="rounded-xl bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {PROVIDER_ORDER.map(p => (
                <SelectItem key={p} value={p}>
                  <div className="flex items-center gap-2">
                    <span>{PROVIDER_METADATA[p].tabTitle}</span>
                    {hasKeyForProvider(p) ? (
                      <span className="w-2 h-2 rounded-full bg-success inline-block" />
                    ) : (
                      <span className="text-xs text-warning">(нет ключа)</span>
                    )}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-muted-foreground">
            Резервный провайдер (Fallback)
          </Label>
          <Select
            value={settings.fallbackProvider}
            onValueChange={(val: LLMProvider) => setFallbackProvider(val)}
          >
            <SelectTrigger className="rounded-xl bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="none">Без резерва</SelectItem>
              {PROVIDER_ORDER.map(p => (
                <SelectItem key={p} value={p} disabled={p === settings.defaultProvider}>
                  {PROVIDER_METADATA[p].tabTitle}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-2xs text-muted-foreground">
            Запросы идут напрямую из браузера. Резервный провайдер используется при ошибках 429 или 500.
          </p>
        </div>
      </div>
      )}

      {/* 2. Табы выбора провайдера */}
      <div className="flex flex-wrap gap-2 mb-4 border-b border-zinc-200 dark:border-zinc-800 pb-3">
        {PROVIDER_ORDER.map(prov => {
          const hasKey = hasKeyForProvider(prov);
          const isSelected = activeTab === prov;

          return (
            <button
              key={prov}
              data-testid={`provider-tab-${prov}`}
              aria-pressed={isSelected}
              onClick={() => {
                setSection('text');
                switchTab(prov);
              }}
              className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
                isSelected
                  ? 'bg-primary/10 text-primary shadow-sm ring-1 ring-primary/20 dark:bg-primary/15'
                  : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
              }`}
            >
              <span>{PROVIDER_METADATA[prov].tabTitle}</span>
              {hasKey && (
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isSelected ? 'bg-primary' : 'bg-success'
                  }`}
                />
              )}
            </button>
          );
        })}
        <button
          type="button"
          data-testid="api-settings-tab-images"
          aria-pressed={section === 'images'}
          onClick={() => setSection('images')}
          className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
            section === 'images'
              ? 'bg-primary/10 text-primary shadow-sm ring-1 ring-primary/20 dark:bg-primary/15'
              : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
          }`}
        >
          <ILLUSTRATION className="h-3.5 w-3.5" />
          <span>Генерация изображений</span>
        </button>
      </div>

      {section === 'images' ? (
        <ImageSettingsCard />
      ) : (
        <>
      {/* 3. Форма выбранного провайдера */}
      {(() => {
        const meta = PROVIDER_METADATA[activeTab];
        const config = settings[activeTab];
        const hasKey = hasKeyForProvider(activeTab);
        const isLocal = activeTab === 'local';
        const localBase = config.baseUrl || '';
        const mixedWarning = isLocal ? mixedContentWarning(localBase) : null;

        return (
          // Контейнер формы — «не логин»: браузер не должен искать здесь пару
          // «логин + пароль» из заголовка главы и ключа API. Настоящий `form`
          // (а не div) нужен потому, что `autocomplete="off"` браузеры читают
          // именно с формы; отправку гасим — это настройки, а не отправка данных.
          <form className="space-y-4" autoComplete="off" onSubmit={e => e.preventDefault()}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="font-semibold text-zinc-800 dark:text-zinc-200 text-sm flex items-center gap-2">
                  {meta.name}
                  {hasKey && (
                    <Badge variant="secondary" className="bg-success/10 text-success dark:bg-success/15 dark:text-success text-2xs rounded-lg">
                      {isLocal ? 'Настроен' : 'Ключ сохранён'}
                    </Badge>
                  )}
                </h4>
                <p className="text-xs text-muted-foreground mt-0.5">{meta.hint}</p>
              </div>
              <a
                href={meta.link}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-primary dark:text-primary hover:underline flex items-center gap-1 shrink-0"
              >
                {isLocal ? 'Документация Ollama' : 'Получить ключ'} <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* Пара «ключ | модели»: слева поле ключа (или адрес локального
                сервера), справа проверка и выбор модели. Так форма провайдера
                занимает вдвое меньше высоты и не требует прокрутки целиком. */}
            {/* Одна колонка до `lg`: на телефоне и планшете «ключ | модели» рядом
                не помещаются — поля сжимались до нечитаемого. */}
            <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
            <div className="min-w-0 space-y-3">
            {isLocal ? (
              /* Локальный сервер: вместо API-ключа — адрес OpenAI-совместимого сервера */
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Адрес сервера
                </Label>
                <div className="relative">
                  <Server className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    {...NO_AUTOFILL_PROPS}
                    name="orichalc-local-base"
                    type="text"
                    data-testid="provider-local-base"
                    placeholder={meta.placeholder}
                    value={localBase}
                    onChange={e => handleLocalBaseChange(e.target.value)}
                    className="pl-9 rounded-xl font-mono text-sm border-zinc-200 dark:border-zinc-700"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {LOCAL_LLM_SUGGESTED_BASES.map(base => (
                    <button
                      key={base}
                      type="button"
                      onClick={() => handleLocalBaseChange(base)}
                      className="px-2 py-1 rounded-lg text-2xs font-mono bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 transition-colors"
                    >
                      {base}
                    </button>
                  ))}
                </div>
                <p className="text-2xs text-muted-foreground dark:text-muted-foreground leading-snug pt-0.5">
                  Ключ не нужен. Запросы идут напрямую из браузера на ваш локальный сервер; по умолчанию
                  используется адрес Ollama. Выберите модель из списка ниже.
                </p>
                {mixedWarning && (
                  <div className="p-2.5 rounded-xl bg-warning/10 dark:bg-warning/15 border border-warning/25 dark:border-warning/30 text-2xs text-warning dark:text-warning flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                    <span>{mixedWarning}</span>
                  </div>
                )}
              </div>
            ) : (
              /* Поле ввода API ключа */
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  API Key
                </Label>
                <div className="relative">
                  <Input
                    // Ключ — не пароль: `new-password` + собственное имя снимают
                    // предложение Chrome «сохранить логин» (пара с заголовком главы).
                    {...secretFieldProps(activeTab)}
                    type="password"
                    data-testid="provider-api-key"
                    placeholder={meta.placeholder}
                    value={config.apiKey}
                    onChange={e => handleKeyChange(activeTab, e.target.value)}
                    className="pr-10 rounded-xl font-mono text-sm border-zinc-200 dark:border-zinc-700"
                  />
                </div>
                <div className="flex items-start justify-between gap-2 pt-1">
                  <div className="flex items-start gap-2">
                    <Checkbox
                      id={`remember-${activeTab}`}
                      checked={rememberKeys}
                      onCheckedChange={v => setRememberKeys(v === true)}
                      className="mt-0.5"
                    />
                    <Label
                      htmlFor={`remember-${activeTab}`}
                      className="text-2xs font-normal text-muted-foreground dark:text-muted-foreground leading-snug cursor-pointer"
                    >
                      Запомнить ключ на этом устройстве — ключи переживут перезапуск приложения.
                      <span className="mt-0.5 block">
                        Ключи сохраняются в локальном хранилище браузера (IndexedDB; localStorage —
                        только если IndexedDB недоступна). Не включайте на общих компьютерах: без этой
                        опции ключ живёт только в памяти вкладки.
                      </span>
                    </Label>
                  </div>
                  {hasKey && <ForgetKeysButton />}
                </div>
              </div>
            )}

            </div>

            {/* Модели источника: гейт «нет проверки — нет выбора». */}
            <div className="min-w-0">
              <ProviderModelsSection
                provider={activeTab}
                config={config}
                models={activeModelsList}
                verified={!!verified[activeTab]}
                loading={!!isFetchingModels[activeTab]}
                error={fetchError}
                curated={!!curatedFallback[activeTab]}
                onShowCurated={() => showCuratedModels(activeTab)}
                onVerify={() => void verifyProvider(activeTab)}
                onSelectModel={modelId => handleModelSelect(activeTab, modelId)}
                onDiagnose={isLocal ? () => setDiagnosticsOpen(true) : undefined}
              />
            </div>
            </div>

            {/* Диагностика локального сервера: пять шагов и готовая команда на сбой. */}
            {isLocal && (
              <LocalDiagnosticsSection
                config={config}
                open={diagnosticsOpen}
                onOpenChange={setDiagnosticsOpen}
              />
            )}

            {/* Таймаут локальной модели: замер скорости и ручная правка лимита. */}
            {isLocal && (
              <LocalLatencySection
                config={config}
                verified={!!verified.local}
                onChange={patch => updateProviderConfig('local', patch)}
              />
            )}

            {/* Пользовательский endpoint (опционально). Для локального провайдера
                эндпоинт вычисляется из адреса сервера, поэтому поле не показываем. */}
            {!isLocal && (
              <div className="space-y-1">
                <Label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Свой адрес шлюза (опционально)
                </Label>
                <Input
                  {...NO_AUTOFILL_PROPS}
                  name="orichalc-api-endpoint"
                  type="text"
                  placeholder="https://..."
                  value={config.customEndpoint || ''}
                  onChange={e => handleCustomEndpointChange(activeTab, e.target.value)}
                  className="rounded-xl text-xs border-zinc-200 dark:border-zinc-700 font-mono"
                />
              </div>
            )}

            {/* Экономия токенов — в карточке провайдера: у локального сервера
                кэш префикса и параллельность чаще всего выключают, у облачного
                — наоборот. Глобальные значения остались ниже как дефолты. */}
            <ProviderTokenSaving provider={activeTab} />

            {/* Полное сообщение проверки остаётся в теле — у блока моделей.
                Футер дублирует только статус действия, а не текст ошибки. */}
            {testMessage && (
              <div
                className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
                  testStatus[activeTab] === 'success'
                    ? 'bg-success/10 text-success dark:bg-success/15 dark:text-success border border-success/25 dark:border-success/30'
                    : 'bg-danger/10 text-danger dark:bg-danger/15 dark:text-danger border border-danger/25 dark:border-danger/30'
                }`}
              >
                {testStatus[activeTab] === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div className="space-y-2">
                  <span>{testMessage}</span>
                </div>
              </div>
            )}
          </form>
        );
      })()}

      {/* 4. Значения экономии по умолчанию — для провайдеров без своих настроек.
             Свои значения живут в карточке провайдера выше: один факт — одно
             место, иначе непонятно, какое из двух значений действует. Секция
             читает стор сама — свой файл `settings/TokenSavingDefaultsSection`. */}
      <TokenSavingDefaultsSection />
      <HumanizationLevelSection />

      {/* 5. Библия и непрерывность — свёрнута по умолчанию, свой файл. */}
      <BibleContinuitySection />
        </>
      )}
    </ModalShell>
  );
};
