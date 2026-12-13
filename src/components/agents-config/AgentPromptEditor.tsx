import React, { useRef, useState } from 'react';
import { useAgentStore } from '../../stores/useAgentStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { AgentConfig } from '../../types/agent';
import { getPromptSetDefaults, type PromptSetId } from '../../agents/prompts/sets';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Slider } from '../ui/slider';
import { Badge } from '../ui/badge';
import { Textarea } from '../ui/textarea';
import { PromptToken } from '../ui/prompt-token';
import { MaxTokensControl } from './MaxTokensControl';
import {
  AgentInputModeHint,
  InputModeSelect,
  JSON_FORMAT_HINT,
  SchemaSelect,
} from './AgentInputModeHint';
import { getModelCapabilities } from '../../data/modelCapabilities';
import { PROMPT_VARIABLES } from '../../utils/promptVariables';
import { askConfirm } from '../../utils/confirmAction';
import { agentUsageInPipelines } from '../../utils/agentUsage';
import { Check, RotateCcw, Trash2, AlertTriangle, ShieldAlert, Info } from 'lucide-react';

interface AgentPromptEditorProps {
  agent: AgentConfig;
  promptSet: PromptSetId;
  /** Удаление своего агента возвращает выбор к «Архитектору сюжета». */
  onRemoved: () => void;
}

/**
 * Редактор промпта агента — **полной ширины под сеткой плиток**.
 *
 * Раньше он стоял справа в `master-detail`, а список был узкой колонкой. Две
 * колонки плиток с описаниями в 288px не помещаются, поэтому редактор уехал под
 * сетку: выбор плитки подводит его в видимую область (`AgentsTab`), а заголовок
 * редактора называет агента, роль, описание и метки — как раньше.
 */
export const AgentPromptEditor: React.FC<AgentPromptEditorProps> = ({
  agent,
  promptSet,
  onRemoved,
}) => {
  const updateAgentPrompt = useAgentStore(state => state.updateAgentPrompt);
  // Отличие от стандарта набора видно до разрушительного сброса: иначе понять,
  // правился ли встроенный агент, можно было только кнопкой «Сбросить».
  const defaults = agent.builtIn ? getPromptSetDefaults(promptSet)[agent.id] : undefined;
  const modified =
    !!defaults &&
    (agent.systemPrompt !== defaults.systemPrompt ||
      agent.temperature !== defaults.temperature ||
      (agent.maxTokens ?? undefined) !== (defaults.maxTokens ?? undefined) ||
      (agent.inputMode ?? undefined) !== (defaults.inputMode ?? undefined) ||
      (agent.schemaId ?? undefined) !== (defaults.schemaId ?? undefined));
  const updateAgentConfig = useAgentStore(state => state.updateAgentConfig);
  const resetAgent = useAgentStore(state => state.resetAgent);
  const removeCustomAgent = useAgentStore(state => state.removeCustomAgent);
  const getActiveConfig = useSettingsStore(state => state.getActiveConfig);

  const [savedMessage, setSavedMessage] = useState(false);
  // Курсор в textarea системного промпта — для вставки плейсхолдеров объёма.
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const activeConfig = getActiveConfig();
  const temperatureSupported = getModelCapabilities(
    activeConfig.provider,
    activeConfig.config.model
  ).supportsTemperature;

  const handlePromptChange = (prompt: string) => {
    updateAgentPrompt(agent.id, prompt, promptSet);
    setSavedMessage(true);
    setTimeout(() => setSavedMessage(false), 2000);
  };

  /**
   * Вставка «книжного» плейсхолдера в позицию курсора: цифры объёма приходят из
   * настроек книги, а не из промпта, поэтому автор промпта не дублирует их руками.
   */
  const insertPromptToken = (token: string) => {
    const el = promptRef.current;
    const value = agent.systemPrompt;
    if (!el) {
      handlePromptChange(`${value}${token}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    handlePromptChange(`${value.slice(0, start)}${token}${value.slice(end)}`);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  /**
   * Сброс встроенного агента к стандарту: промпт, температура и лимит токенов
   * возвращаются к дефолту набора без корзины. Одного промаха быть не должно —
   * спрашиваем и называем набор, которого коснётся сброс.
   */
  const confirmResetAgent = async () => {
    const confirmed = await askConfirm({
      title: `Сбросить «${agent.name}» к стандарту?`,
      description: `Промпт, температура и лимит токенов вернутся к дефолту набора «${promptSet}». Ваши правки исчезнут.`,
      confirmLabel: 'Сбросить',
      danger: true,
    });
    if (!confirmed) return;
    resetAgent(agent.id, promptSet);
  };

  /** Удаление своего агента: перечисляем пайплайны, где он используется. */
  const confirmRemoveAgent = async () => {
    const places = agentUsageInPipelines(agent.id);
    const confirmed = await askConfirm({
      title: `Удалить своего агента «${agent.name}»?`,
      description: places.length
        ? `Агент используется в пайплайнах: ${places.join(', ')}. Этапы останутся с битой ссылкой.`
        : 'Агент исчезнет из списка и из меню запуска.',
      confirmLabel: 'Удалить агента',
      danger: true,
    });
    if (!confirmed) return;
    removeCustomAgent(agent.id, promptSet);
    onRemoved();
  };

  return (
    <div
      data-testid="agent-editor"
      // Ритм карточки — локальный (`gap-4`), а не `SECTION_STACK`: это не раздел
      // страницы, а рабочая поверхность под сеткой.
      className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-4 dark:border-zinc-800">
        {/* Имя агента — отдельная строка: метки переносятся, а не наезжают на него. */}
        <div className="min-w-0 flex-1">
          <h3
            data-testid="agent-editor-name"
            className="mb-1 break-words text-base font-bold text-zinc-900 dark:text-zinc-100"
          >
            {agent.name}
          </h3>
          <div
            data-testid="agent-editor-meta"
            className="mb-1 flex flex-wrap items-center gap-x-1.5 gap-y-1"
          >
            <Badge variant="muted" size="sm">
              {agent.role}
            </Badge>
            {agent.meta && (
              <Badge variant="neutral" size="sm">
                служебный
              </Badge>
            )}
            {!agent.builtIn && (
              <Badge variant="neutral" size="sm">
                свой
              </Badge>
            )}
            {modified && (
              <Badge variant="warning" size="sm" data-testid="agent-editor-modified">
                изменён
              </Badge>
            )}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">{agent.description}</p>
        </div>

        {agent.builtIn ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void confirmResetAgent();
            }}
            className="shrink-0 gap-1.5 rounded-xl text-xs"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Сбросить
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void confirmRemoveAgent();
            }}
            className="shrink-0 gap-1.5 rounded-xl text-xs text-danger hover:bg-danger/90 hover:text-danger-foreground dark:hover:bg-danger/90 dark:hover:text-danger-foreground"
          >
            <Trash2 className="w-3.5 h-3.5" /> Удалить
          </Button>
        )}
      </div>

      <div className="space-y-3 rounded-2xl border border-zinc-200/60 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-800/50">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-xs flex-1 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="text-zinc-700 dark:text-zinc-300">Креативность:</span>
              <span className="font-mono font-bold text-primary">{agent.temperature}</span>
            </div>
            <Slider
              min={0}
              max={1}
              step={0.05}
              value={[agent.temperature]}
              onValueChange={vals => updateAgentConfig(agent.id, { temperature: vals[0] }, promptSet)}
            />
            <div className="flex justify-between text-2xs text-muted-foreground">
              <span>Точный</span>
              <span>Креативный</span>
            </div>
          </div>
          <div className="w-full sm:max-w-[210px]">
            <MaxTokensControl
              value={agent.maxTokens}
              onChange={v => updateAgentConfig(agent.id, { maxTokens: v }, promptSet)}
            />
          </div>
        </div>

        {!temperatureSupported && (
          <div className="flex items-start gap-2 rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>
              Для выбранной модели ({activeConfig.provider} · {activeConfig.config.model})
              температура не применяется — агент ответит в дефолтном режиме.
            </span>
          </div>
        )}

        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span>
            {agent.responseFormat === 'json'
              ? JSON_FORMAT_HINT
              : 'Свободный художественный текст'}
          </span>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            Системный промпт (System Prompt)
          </Label>
          {savedMessage && (
            <span className="flex items-center gap-1 text-xs text-success">
              <Check className="w-3.5 h-3.5" /> Сохранено
            </span>
          )}
        </div>

        <Textarea
          ref={promptRef}
          data-testid="agent-system-prompt"
          value={agent.systemPrompt}
          onChange={e => handlePromptChange(e.target.value)}
          rows={14}
          className="rounded-2xl border-zinc-200 bg-zinc-50/50 font-mono text-xs leading-relaxed dark:border-zinc-700 dark:bg-zinc-950/50"
        />

        {/* Чипы книжных величин: подставляются в позицию курсора. */}
        <div className="space-y-1" data-testid="agent-volume-placeholders">
          <Label className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Объём и число глав (из настроек книги)
          </Label>
          {/* Один вид токена с промпт-мастерской: `PromptToken`, а не свои классы. */}
          <div className="flex flex-wrap gap-1.5">
            {PROMPT_VARIABLES.map(variable => (
              <PromptToken
                key={variable.token}
                token={variable.token}
                title={`${variable.label} — ${variable.description}`}
                onClick={() => insertPromptToken(variable.token)}
              />
            ))}
          </div>
          <p className="text-2xs leading-snug text-muted-foreground">
            Объём главы берётся из книги — «Стиль и объём» в строке действий.
          </p>
        </div>
      </div>

      {!agent.builtIn && (
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            Что подаётся на вход
          </Label>
          <InputModeSelect
            value={agent.inputMode || 'context'}
            onChange={v => updateAgentConfig(agent.id, { inputMode: v }, promptSet)}
          />
          <p className="text-2xs leading-snug text-muted-foreground">
            «Контекст + текст главы» — рекомендуемый режим для аналитиков и ревизоров: агент
            видит и канон, и сам текст.
          </p>
          <AgentInputModeHint mode={agent.inputMode || 'context'} />
        </div>
      )}

      {agent.responseFormat === 'json' && (
        <div className="space-y-3">
          <div className="flex items-start gap-2.5 rounded-xl border border-warning/25 bg-warning/10 p-3 text-2xs text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>{JSON_FORMAT_HINT}</span>
          </div>
          {!agent.builtIn && (
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Схема ответа
              </Label>
              {/* Выбор схемы — решение автора: без него JSON своего агента
                  принимался на анализе без проверки. */}
              <SchemaSelect
                value={agent.schemaId}
                onChange={schemaId => updateAgentConfig(agent.id, { schemaId }, promptSet)}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
