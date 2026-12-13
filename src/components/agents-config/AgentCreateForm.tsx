import React, { useState } from 'react';
import { useAgentStore } from '../../stores/useAgentStore';
import { AgentInputMode, AgentId } from '../../types/agent';
import type { PromptSetId } from '../../agents/prompts/sets';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Slider } from '../ui/slider';
import { Textarea } from '../ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { MaxTokensControl } from './MaxTokensControl';
import { InputModeSelect, SchemaSelect } from './AgentInputModeHint';
import { Plus, X } from 'lucide-react';

const emptyDraft = () => ({
  name: '',
  role: '',
  description: '',
  responseFormat: 'text' as 'text' | 'json',
  // Схема выбирается сразу при создании JSON-агента: иначе новый агент
  // начинается в состоянии, о котором предупреждает валидатор
  // (`custom-json-no-schema`), и правку приходится делать в редакторе.
  schemaId: undefined as string | undefined,
  temperature: 0.7,
  maxTokens: undefined as number | undefined,
  systemPrompt: '',
  inputMode: 'context' as AgentInputMode,
  customTaskHint: '',
});

export interface AgentCreateFormProps {
  promptSet: PromptSetId;
  onCreated: (id: AgentId) => void;
  onClose: () => void;
}

/**
 * Форма своего агента — полной ширины над сеткой «Команды».
 *
 * Раньше она раскрывалась в узкой колонке списка и сжимала поля до 140px:
 * температура, формат ответа и «что подаётся на вход» стояли по одному слову в
 * строке. Здесь у формы есть ширина, а сетка плиток остаётся под ней.
 */
export const AgentCreateForm: React.FC<AgentCreateFormProps> = ({
  promptSet,
  onCreated,
  onClose,
}) => {
  const addCustomAgent = useAgentStore(state => state.addCustomAgent);
  const [draft, setDraft] = useState(emptyDraft());

  const handleCreate = () => {
    if (!draft.name.trim() || !draft.systemPrompt.trim()) return;
    const id = addCustomAgent(
      {
        name: draft.name.trim(),
        role: draft.role.trim() || 'Свой агент',
        description: draft.description.trim(),
        responseFormat: draft.responseFormat,
        // Схема имеет смысл только у JSON-ответа: у текстового агента поле
        // осталось бы мёртвым и попало бы в данные без причины.
        schemaId: draft.responseFormat === 'json' ? draft.schemaId : undefined,
        temperature: draft.temperature,
        maxTokens: draft.maxTokens,
        systemPrompt: draft.systemPrompt.trim(),
        inputMode: draft.inputMode,
        customTaskHint: draft.customTaskHint.trim() || undefined,
      },
      promptSet
    );
    setDraft(emptyDraft());
    onCreated(id);
  };

  return (
    <div
      data-testid="agent-create-form"
      className="space-y-2.5 rounded-2xl border border-zinc-200 border-l-4 border-l-primary bg-zinc-50 p-3 dark:border-zinc-800 dark:border-l-primary dark:bg-zinc-800/40"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-primary dark:text-primary">Новый агент</span>
        <button
          type="button"
          onClick={onClose}
          className="text-primary hover:text-primary"
          aria-label="Закрыть"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Input
          placeholder="Название"
          value={draft.name}
          onChange={e => setDraft(d => ({ ...d, name: e.target.value }))}
          className="h-8 rounded-lg text-xs"
        />
        <Input
          placeholder="Роль (например, «Редактор диалогов»)"
          value={draft.role}
          onChange={e => setDraft(d => ({ ...d, role: e.target.value }))}
          className="h-8 rounded-lg text-xs"
        />
        <Input
          placeholder="Краткое описание"
          value={draft.description}
          onChange={e => setDraft(d => ({ ...d, description: e.target.value }))}
          className="h-8 rounded-lg text-xs"
        />
      </div>

      <div
        className={
          draft.responseFormat === 'json'
            ? 'grid grid-cols-1 gap-2 sm:grid-cols-3'
            : 'grid grid-cols-1 gap-2 sm:grid-cols-2'
        }
      >
        <Select
          value={draft.responseFormat}
          onValueChange={v => setDraft(d => ({ ...d, responseFormat: v as 'text' | 'json' }))}
        >
          <SelectTrigger className="h-8 rounded-lg text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="rounded-xl">
            <SelectItem value="text">Ответ: текст</SelectItem>
            <SelectItem value="json">Ответ: JSON</SelectItem>
          </SelectContent>
        </Select>
        <InputModeSelect
          value={draft.inputMode}
          onChange={v => setDraft(d => ({ ...d, inputMode: v }))}
          compact
        />
        {/* Тот же селект, что в редакторе агента: одна реализация на две формы. */}
        {draft.responseFormat === 'json' && (
          <SchemaSelect
            value={draft.schemaId}
            onChange={schemaId => setDraft(d => ({ ...d, schemaId }))}
          />
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between text-2xs font-medium text-zinc-600 dark:text-zinc-300">
            <span>Креативность</span>
            <span className="font-mono font-bold text-primary">{draft.temperature}</span>
          </div>
          <Slider
            min={0}
            max={1}
            step={0.05}
            value={[draft.temperature]}
            onValueChange={vals => setDraft(d => ({ ...d, temperature: vals[0] }))}
          />
        </div>
        <div className="w-full sm:max-w-[210px]">
          <MaxTokensControl
            value={draft.maxTokens}
            onChange={v => setDraft(d => ({ ...d, maxTokens: v }))}
          />
        </div>
      </div>

      <Textarea
        placeholder="Системный промпт (роль, задача, правила, формат вывода)"
        value={draft.systemPrompt}
        onChange={e => setDraft(d => ({ ...d, systemPrompt: e.target.value }))}
        rows={5}
        className="rounded-xl font-mono text-2xs"
      />
      <Input
        placeholder="Что подаётся на вход (подсказка/задача)"
        value={draft.customTaskHint}
        onChange={e => setDraft(d => ({ ...d, customTaskHint: e.target.value }))}
        className="h-8 rounded-lg text-xs"
      />
      <Button
        onClick={handleCreate}
        disabled={!draft.name.trim() || !draft.systemPrompt.trim()}
        className="w-full gap-1.5 rounded-xl text-xs sm:w-auto"
      >
        <Plus className="h-3.5 w-3.5" /> Создать
      </Button>
    </div>
  );
};
