import React, { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { EntityDiffSections } from '../workspace/EntityDiffSections';
import { CLOSE, CONFIRM, CPU, DEBUG, PENCIL, RETRY } from '../icons/semantics';
import { allDiffKeys } from '../../types/revision';
import type { DebugProbe } from '../../types/debugProbe';
import type { StageModelRoute } from '../../types/pipeline';
import { useDebugProbesStore } from '../../stores/useDebugProbesStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { describeStageRoute } from '../../utils/stageModelRouting';
import { showSuccess } from '../../utils/toast';
import { DebugModelPicker } from './DebugModelPicker';

/** Время пробы: часы и минуты — секунды в очереди не нужны. */
function probeTime(at: number): string {
  return new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

/** Длинный текст не растягивает панель: `max-h` + внутренняя прокрутка. */
const FIELD_BOX = 'max-h-40 overflow-y-auto whitespace-pre-wrap break-words scrollbar-soft';

/**
 * Панель одной пробы: «было → стало», действия и строка выбора модели.
 *
 * Действия — одной переносимой строкой: **Применить**, «Отклонить», «Повторить»,
 * «Модель…», «Открыть агента». Тона взяты из реестра смыслов: применение —
 * `primary` с `CONFIRM`, повтор — `RETRY`, отказ — `CLOSE`.
 *
 * Строка модели раскрывается здесь же (не вторым диалогом). Для агента с этапом
 * пайплайна («Хранитель мира») вместо памяти модели — deep-link «Модель этапа
 * «Мир»…»: модель этапа принадлежит пайплайну, второго места правды нет.
 */
export const ModelDebugProbeCard: React.FC<{ probe: DebugProbe }> = ({ probe }) => {
  const apply = useDebugProbesStore(state => state.apply);
  const dismiss = useDebugProbesStore(state => state.dismiss);
  const push = useDebugProbesStore(state => state.push);
  const rememberAgentModel = useSettingsStore(state => state.rememberAgentModel);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Дифф «Мира» рисуется тем же компонентом, что в диалоге изменений: все пункты
  // выбраны, снять выбор можно — применение идёт через `applyEntityDiff`.
  const [selected, setSelected] = useState<Set<string>>(() =>
    probe.diff ? new Set(allDiffKeys(probe.diff)) : new Set<string>()
  );

  const fields = useMemo(
    () => probe.fields.filter(field => field.before !== field.after),
    [probe.fields]
  );

  const rerun = async (route?: StageModelRoute) => {
    if (!probe.rerun) return;
    setBusy(true);
    try {
      const next = await probe.rerun(route);
      push(next);
      showSuccess(`Проба повторена: ${describeStageRoute(route ?? null)}`);
    } finally {
      setBusy(false);
    }
  };

  const stageAgent = probe.agentId === 'entityExtractor';

  return (
    <div className="space-y-2.5" data-testid="debug-probe-card">
      <div className="space-y-0.5">
        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-50">
          {probe.agentName} · {probe.target}
        </p>
        <p className="text-2xs text-muted-foreground">
          {probe.model} · {probeTime(probe.at)}
        </p>
      </div>

      {probe.diff ? (
        <EntityDiffSections
          diff={probe.diff}
          selected={selected}
          onToggle={key =>
            setSelected(prev => {
              const next = new Set(prev);
              if (next.has(key)) next.delete(key);
              else next.add(key);
              return next;
            })
          }
        />
      ) : fields.length === 0 ? (
        <p className="rounded-xl bg-muted/50 p-2 text-2xs text-muted-foreground">
          Модель вернула те же значения — сравнивать нечего. Запись в книгу ничего не изменит.
        </p>
      ) : (
        <div className="space-y-2">
          {fields.map(field => (
            <div key={field.label} className="space-y-1">
              <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                {field.label}
              </p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {/* «Было» — приглушённая поверхность, «стало» — акцентная рамка.
                    Контраст держим на обычном тексте: белое на `primary` не читается. */}
                <div className={cn('rounded-xl bg-muted/50 p-2 text-2xs text-zinc-700 dark:text-zinc-300', FIELD_BOX)}>
                  {field.before}
                </div>
                <div
                  className={cn(
                    'rounded-xl border border-primary/25 bg-primary/10 p-2 text-2xs text-zinc-800 dark:text-zinc-100',
                    FIELD_BOX
                  )}
                >
                  {field.after}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-200/80 pt-2 dark:border-zinc-800">
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void apply(probe.id)}
          data-testid="debug-probe-apply"
          className="h-7 gap-1 rounded-lg px-2 text-2xs"
        >
          <CONFIRM className="h-3.5 w-3.5" /> Применить
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => dismiss(probe.id)}
          data-testid="debug-probe-dismiss"
          className="h-7 gap-1 rounded-lg px-2 text-2xs"
        >
          <CLOSE className="h-3.5 w-3.5" /> Отклонить
        </Button>
        {probe.rerun && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void rerun()}
            data-testid="debug-probe-rerun"
            className="h-7 gap-1 rounded-lg px-2 text-2xs"
          >
            <RETRY className="h-3.5 w-3.5" /> Повторить
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setPickerOpen(open => !open)}
          aria-expanded={pickerOpen}
          data-testid="debug-probe-model"
          className="h-7 gap-1 rounded-lg px-2 text-2xs"
        >
          <CPU className="h-3.5 w-3.5" /> Модель…
        </Button>
        {probe.openAgent && (
          <Button
            size="sm"
            variant="ghost"
            onClick={probe.openAgent}
            data-testid="debug-probe-open-agent"
            className="h-7 gap-1 rounded-lg px-2 text-2xs"
          >
            <PENCIL className="h-3.5 w-3.5" /> Открыть агента
          </Button>
        )}
      </div>

      {pickerOpen && (
        <DebugModelPicker
          initial={null}
          busy={busy}
          onRerun={probe.rerun ? route => void rerun(route) : undefined}
          onRemember={
            stageAgent
              ? undefined
              : route => {
                  rememberAgentModel(probe.agentId, route);
                  showSuccess(`Модель запомнена за агентом «${probe.agentName}»`);
                }
          }
          onRememberAction={
            stageAgent ? () => probe.openAgent?.() : undefined
          }
          rememberLabel={stageAgent ? 'Модель этапа «Мир»…' : 'Запомнить за агентом'}
        />
      )}

      {stageAgent && (
        <p className="flex items-start gap-1.5 text-2xs text-muted-foreground">
          <DEBUG className="mt-0.5 h-3 w-3 shrink-0" />
          Маркер свежести Библии не двигался: пока дифф не применён, Библия не считается обновлённой.
        </p>
      )}
    </div>
  );
};

