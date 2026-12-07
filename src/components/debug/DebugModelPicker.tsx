import React, { useEffect, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { CONFIRM, RETRY } from '../icons/semantics';
import { DEFAULT_CURATED_MODELS, PROVIDER_METADATA } from '../settings/apiProviderCatalog';
import { SEGMENT_ACTIVE_CLASS } from '../ui/selection';
import { PROVIDER_ORDER } from '../../data/providers';
import { fetchProviderModels, type FetchedModel } from '../../utils/modelFetcher';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { LLMProvider } from '../../types/api';
import type { StageModelRoute } from '../../types/pipeline';

/**
 * Выбор модели **строкой в панели пробы**, а не вторым диалогом.
 *
 * Вложенных модалок нет: диалог проб и так открыт, и «выбрать модель» здесь —
 * это выбор аргумента для повтора или для памяти агента, а не отдельный экран.
 *
 * Каталог тот же, что у `StageModelSelect`: курируемый список
 * (`DEFAULT_CURATED_MODELS`) плюс живой список провайдера. Живой список грузится
 * молча: его недоступность не мешает выбрать модель из курируемого.
 */
export const DebugModelPicker: React.FC<{
  /** Модель, которая отвечала за пробу: она же стартовое значение. */
  initial?: StageModelRoute | null;
  onRerun?: (route: StageModelRoute) => void;
  onRemember?: (route: StageModelRoute) => void;
  /** Подпись кнопки памяти: «Запомнить за агентом» или «Модель этапа «Мир»…». */
  rememberLabel?: string;
  onRememberAction?: () => void;
  busy?: boolean;
}> = ({ initial, onRerun, onRemember, rememberLabel, onRememberAction, busy }) => {
  const defaultProvider = useSettingsStore(state => state.settings.defaultProvider);
  const [provider, setProvider] = useState<LLMProvider>(initial?.provider ?? defaultProvider);
  const [model, setModel] = useState(initial?.model ?? '');
  const [ownModel, setOwnModel] = useState('');
  const [live, setLive] = useState<FetchedModel[]>([]);

  // Живой каталог: свой у каждого провайдера, ошибка не показывается — курируемый
  // список всегда остаётся рабочим вариантом.
  useEffect(() => {
    let cancelled = false;
    const settings = useSettingsStore.getState().settings;
    const config = settings[provider];
    void fetchProviderModels(provider, config.apiKey, config.customEndpoint, config.baseUrl)
      .then(list => {
        if (!cancelled) setLive(list);
      })
      .catch(() => {
        if (!cancelled) setLive([]);
      });
    return () => {
      cancelled = true;
    };
  }, [provider]);

  const models = useMemo(() => {
    const seen = new Set<string>();
    const merged: FetchedModel[] = [];
    for (const item of [...DEFAULT_CURATED_MODELS[provider], ...live]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    return merged;
  }, [provider, live]);

  const route: StageModelRoute = {
    provider,
    ...(ownModel.trim() || model ? { model: ownModel.trim() || model } : {}),
  };

  return (
    <div className="space-y-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/40">
      <div className="flex flex-wrap items-center gap-1">
        {PROVIDER_ORDER.map(id => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setProvider(id);
              setModel('');
              setOwnModel('');
            }}
            aria-pressed={provider === id}
            data-testid={`debug-model-provider-${id}`}
            className={cn(
              'rounded-lg px-2 py-1 text-2xs font-semibold transition-colors',
              provider === id ? SEGMENT_ACTIVE_CLASS : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {PROVIDER_METADATA[id].tabTitle}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Select value={model} onValueChange={setModel}>
          <SelectTrigger
            className="h-8 w-full min-w-0 flex-1 rounded-lg text-xs sm:w-56"
            data-testid="debug-model-select"
          >
            <SelectValue placeholder="Модель каталога" />
          </SelectTrigger>
          <SelectContent>
            {models.map(item => (
              <SelectItem key={item.id} value={item.id} className="text-xs">
                {item.name}
              </SelectItem>
            ))}
            {/* Пустой каталог — не повод врать: строка честно говорит, что
                модель вводится вручную. */}
            {models.length === 0 && (
              <div className="px-2 py-1.5 text-2xs text-muted-foreground">
                Каталог пуст — введите модель вручную
              </div>
            )}
          </SelectContent>
        </Select>
        <Input
          value={ownModel}
          onChange={event => setOwnModel(event.target.value)}
          placeholder="своя модель"
          aria-label="Своя модель"
          data-testid="debug-model-own"
          className="h-8 w-full rounded-lg text-xs sm:w-40"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {onRerun && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onRerun(route)}
            data-testid="debug-model-rerun"
            className="h-7 gap-1 rounded-lg px-2 text-2xs"
          >
            <RETRY className="h-3.5 w-3.5" /> Повторить с этой моделью
          </Button>
        )}
        {onRemember && rememberLabel && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onRemember(route)}
            data-testid="debug-model-remember"
            className="h-7 gap-1 rounded-lg px-2 text-2xs"
          >
            <CONFIRM className="h-3.5 w-3.5" /> {rememberLabel}
          </Button>
        )}
        {onRememberAction && rememberLabel && (
          <Button
            size="sm"
            variant="outline"
            onClick={onRememberAction}
            data-testid="debug-model-stage"
            className="h-7 gap-1 rounded-lg px-2 text-2xs"
          >
            {rememberLabel}
          </Button>
        )}
      </div>
    </div>
  );
};

