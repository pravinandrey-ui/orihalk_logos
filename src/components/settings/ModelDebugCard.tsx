import React from 'react';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { Checkbox } from '../ui/checkbox';
import { DEBUG, RETRY } from '../icons/semantics';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useDebugProbesStore } from '../../stores/useDebugProbesStore';
import { MODEL_DEBUG_AGENTS } from '../../data/modelDebugAgents';
import { openDebugProbes } from '../../utils/modelDebug';
import { describeStageRoute } from '../../utils/stageModelRouting';

/**
 * Карточка «Отладка моделей» (Настройки → Подключение, только экспертный режим).
 *
 * Зачем: локальную модель нужно сравнить на **своих** данных, а не на демо.
 * Режим отладки не записывает результат выбранных агентов в книгу, а кладёт его
 * в очередь проб: «было → стало», «Применить», «Повторить с другой моделью».
 *
 * Три обещания карточки, все честные:
 *  1. пробы живут до перезагрузки (это сессия, а не книга и не бэкап);
 *  2. запомненная модель агента — настройка маршрута, а модель этапа сильнее её;
 *  3. «выключено» — не «не работает»: снятый тумблер возвращает обычную запись.
 */
export const ModelDebugCard: React.FC = () => {
  const modelDebug = useSettingsStore(state => state.modelDebug);
  const agentModels = useSettingsStore(state => state.agentModels);
  const setModelDebug = useSettingsStore(state => state.setModelDebug);
  const toggleModelDebugAgent = useSettingsStore(state => state.toggleModelDebugAgent);
  const forgetAgentModel = useSettingsStore(state => state.forgetAgentModel);
  const probeCount = useDebugProbesStore(state => state.probes.length);

  const remembered = Object.entries(agentModels);

  return (
    <section className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
          <DEBUG className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Отладка моделей</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Сравнение моделей на реальных данных книги: результат агента не записывается, а ждёт
            решения в пробах.
          </p>
        </div>
      </header>

      <div className="mt-4 flex items-start justify-between gap-3 rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/50">
        <div className="min-w-0">
          <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
            Режим отладки моделей
          </span>
          <span className="mt-0.5 block text-2xs leading-relaxed text-muted-foreground">
            Результат выбранных агентов не записывается в книгу, а ждёт решения в пробах.
          </span>
        </div>
        <Switch
          checked={modelDebug.enabled}
          onCheckedChange={value => setModelDebug({ enabled: value })}
          aria-label="Режим отладки моделей"
          data-testid="model-debug-toggle"
        />
      </div>

      <div className="mt-4 space-y-1.5">
        <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Агенты под наблюдением
        </span>
        {MODEL_DEBUG_AGENTS.map(agent => {
          const checked = modelDebug.agents.includes(agent.id);
          return (
            <label
              key={agent.id}
              data-testid={`model-debug-agent-${agent.id}`}
              className="flex cursor-pointer items-start gap-2 rounded-xl border border-zinc-200/80 px-2.5 py-2 transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/40"
            >
              <Checkbox
                checked={checked}
                disabled={!modelDebug.enabled}
                onCheckedChange={() => toggleModelDebugAgent(agent.id)}
                aria-label={agent.label}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-[4px] border-zinc-300 dark:border-zinc-600"
              />
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                  {agent.label}
                  {agent.blocking ? (
                    <span className="ml-1.5 text-2xs font-normal text-muted-foreground">
                      · прогон ждёт
                    </span>
                  ) : null}
                </span>
                <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
                  {agent.when}
                </span>
              </span>
            </label>
          );
        })}
      </div>

      {remembered.length > 0 && (
        <div className="mt-4 space-y-1.5">
          <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Модели агентов
          </span>
          {remembered.map(([agentId, route]) => (
            <div
              key={agentId}
              data-testid={`model-debug-remembered-${agentId}`}
              className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 px-2.5 py-1.5 text-2xs dark:bg-zinc-800/50"
            >
              <span className="min-w-0 truncate">
                <span className="font-semibold text-zinc-800 dark:text-zinc-100">
                  {MODEL_DEBUG_AGENTS.find(agent => agent.id === agentId)?.label ?? agentId}
                </span>{' '}
                <span className="text-muted-foreground">· {describeStageRoute(route)}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => forgetAgentModel(agentId)}
                className="h-6 shrink-0 gap-1 rounded-lg px-1.5 text-2xs text-muted-foreground"
              >
                <RETRY className="h-3 w-3" /> Забыть
              </Button>
            </div>
          ))}
          <p className="text-2xs leading-relaxed text-muted-foreground">
            Запомненная модель сильнее настроек по умолчанию, но слабее модели этапа: внутри прогона
            модель задаёт пайплайн.
          </p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={openDebugProbes}
          data-testid="model-debug-open-probes"
          className="gap-1.5 rounded-xl text-xs"
        >
          Открыть пробы ({probeCount})
        </Button>
        <span className="text-2xs text-muted-foreground">Пробы живут до перезагрузки — это сессия.</span>
      </div>
    </section>
  );
};

