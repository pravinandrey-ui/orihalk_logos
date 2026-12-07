import React from 'react';
import { Badge } from '../ui/badge';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { cn } from '@/lib/utils';
import { ArrowRight } from 'lucide-react';
import type { AgentConfig } from '../../types/agent';
import type { AdaptedPromptMap } from '../../agents/runner';

/**
 * Ответ адаптера: id агента → принятый промпт, режим сборки и объём.
 * Тип живёт в раннере (`AdaptedPromptMap`) — диалог и чат-канал обязаны
 * показывать один и тот же результат.
 */
export type PromptAdapterResult = AdaptedPromptMap;

export interface PromptAdapterDiffProps {
  agents: AgentConfig[];
  selectedIds: string[];
  result: PromptAdapterResult;
  skippedIds: string[];
  applyChecked: Record<string, boolean>;
  onToggleApply: (id: string, value: boolean) => void;
  onExpand: (id: string) => void;
}

/** Первые 200 символов промпта + многоточие. */
function preview200(text: string): string {
  const trimmed = (text || '').trim();
  return trimmed.length > 200 ? `${trimmed.slice(0, 200)}…` : trimmed;
}

/**
 * Таблица «до/после» в диалоге адаптации: строка на выбранного агента, пропуск
 * помечен отдельно, клик по строке открывает полное сравнение.
 */
export const PromptAdapterDiff: React.FC<PromptAdapterDiffProps> = ({
  agents,
  selectedIds,
  result,
  skippedIds,
  applyChecked,
  onToggleApply,
  onExpand,
}) => (
  <section className="space-y-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
    <div className="flex items-center justify-between">
      <Label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
        Что изменилось
      </Label>
      {skippedIds.length > 0 && (
        <Badge className="rounded-lg bg-danger/15 text-2xs text-danger">
          Пропущено: {skippedIds.length}
        </Badge>
      )}
    </div>

    {/* Заголовок таблицы (скрыт на мобильных — там стек) */}
    <div className="hidden grid-cols-12 gap-2 px-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground sm:grid">
      <span className="col-span-3">Агент</span>
      <span className="col-span-3">Было (первые 200 симв.)</span>
      <span className="col-span-3">Стало (первые 200 симв.)</span>
      <span className="col-span-2">Объём</span>
      <span className="col-span-1 text-right">Применить</span>
    </div>

    <div className="space-y-1.5">
      {selectedIds.map(id => {
        const agent = agents.find(a => a.id === id);
        if (!agent) return null;
        const entry = result[id];
        if (!entry) {
          return (
            <div
              key={id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/10 p-2.5 text-xs dark:border-danger/35 dark:bg-danger/10"
            >
              <span className="font-medium text-zinc-800 dark:text-zinc-100">{agent.name}</span>
              <Badge className="rounded-lg bg-danger text-2xs text-danger-foreground">
                Пропущено
              </Badge>
            </div>
          );
        }
        const oldLen = agent.systemPrompt.length;
        const newLen = entry.systemPrompt.length;
        const delta = oldLen > 0 ? Math.round(((newLen - oldLen) / oldLen) * 100) : 0;
        return (
          <div
            key={id}
            role="button"
            tabIndex={0}
            onClick={() => onExpand(id)}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onExpand(id);
              }
            }}
            className="grid cursor-pointer grid-cols-1 gap-2 rounded-xl border border-zinc-200/80 p-2.5 text-2xs transition-colors hover:border-primary/25 dark:border-zinc-800 dark:hover:border-primary/30 sm:grid-cols-12 sm:items-center"
          >
            <span className="font-medium text-zinc-800 dark:text-zinc-100 sm:col-span-3">
              {agent.name}
            </span>
            <span className="line-clamp-3 text-muted-foreground sm:col-span-3">
              {preview200(agent.systemPrompt)}
            </span>
            <span className="line-clamp-3 text-muted-foreground sm:col-span-3">
              {preview200(entry.systemPrompt)}
            </span>
            <span className="flex flex-wrap items-center gap-1 tabular-nums text-muted-foreground sm:col-span-2">
              {oldLen}
              <ArrowRight className="h-3.5 w-3.5" />
              {newLen}
              <span
                className={cn('ml-1 font-semibold', delta >= 0 ? 'text-success' : 'text-warning')}
              >
                ({delta >= 0 ? '+' : ''}
                {delta}%)
              </span>
              <Badge
                variant="neutral"
                size="sm"
                title={
                  entry.mode === 'patched'
                    ? 'Собрано из правок: остальной текст промпта остался дословным'
                    : 'Модель вернула промпт целиком'
                }
                className="font-normal"
              >
                {entry.mode === 'patched' ? 'правки' : 'целиком'}
              </Badge>
            </span>
            <span
              className="flex justify-start sm:col-span-1 sm:justify-end"
              onClick={e => e.stopPropagation()}
            >
              <Checkbox
                checked={!!applyChecked[id]}
                onCheckedChange={v => onToggleApply(id, v === true)}
              />
            </span>
          </div>
        );
      })}
    </div>

    {skippedIds.length > 0 && (
      <p className="text-2xs leading-relaxed text-muted-foreground">
        Пропущенные остались с прежним промптом: ответ пришёл короче 80% исходного или правки не
        сошлись с текстом. Остальные можно применить уже сейчас, а адаптацию — запустить заново.
      </p>
    )}
  </section>
);
