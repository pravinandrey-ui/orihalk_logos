import React, { useMemo, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { CatalogBrowser } from '../pickers/CatalogBrowser';
import { SELECTED_SURFACE } from '../ui/selection';
import { cn } from '@/lib/utils';
import { DEBUG } from '../icons/semantics';
import type { CatalogItemBase } from '../pickers/types';
import { useDebugProbesStore } from '../../stores/useDebugProbesStore';
import { askConfirm } from '../../utils/confirmAction';
import { countLabel } from '../../utils/pluralize';
import { countDiffItems } from '../../types/revision';
import type { DebugProbe } from '../../types/debugProbe';
import { ModelDebugProbeCard } from './ModelDebugProbeCard';

interface ProbeItem extends CatalogItemBase {
  probe: DebugProbe;
}

/** Сколько полей меняет проба: у «Мира» — пункты диффа, у остальных — поля. */
function changedCount(probe: DebugProbe): number {
  if (probe.diff) return countDiffItems(probe.diff);
  return probe.fields.filter(field => field.before !== field.after).length;
}

function probeTime(at: number): string {
  return new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

/**
 * Очередь проб режима отладки — раскладка каталога: список слева, панель справа.
 *
 * Оболочка та же, что у Библии и Библиотеки (`CatalogBrowser`), поэтому проба
 * ведёт себя как запись каталога: наведение открывает панель, на телефоне она
 * раскрывается под строкой, высота блока не зависит от содержимого панели.
 *
 * Очередь — **сессия**: закрыли диалог — пробы никуда не делись, перезагрузили
 * приложение — очередь пуста (это сказано в карточке настроек).
 */
export const ModelDebugDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
}> = ({ open, onOpenChange }) => {
  const probes = useDebugProbesStore(state => state.probes);
  const applyAll = useDebugProbesStore(state => state.applyAll);
  const dismissAll = useDebugProbesStore(state => state.dismissAll);
  const [busyAll, setBusyAll] = useState(false);

  const items = useMemo<ProbeItem[]>(
    () =>
      probes.map(probe => ({
        id: probe.id,
        label: probe.agentName,
        hint: probe.target,
        probe,
      })),
    [probes]
  );

  const handleApplyAll = async () => {
    const confirmed = await askConfirm({
      title: 'Применить все пробы?',
      description: `Записей в книге станет больше на ${probes.length}. Отменить это будет нельзя.`,
      confirmLabel: 'Применить все',
    });
    if (!confirmed) return;
    setBusyAll(true);
    try {
      await applyAll();
    } finally {
      setBusyAll(false);
    }
  };

  const footer = (
    <>
      {probes.length > 0 ? (
        <>
          <Button
            variant="ghost"
            onClick={() => dismissAll()}
            data-testid="debug-probes-dismiss-all"
          >
            Отклонить все
          </Button>
          <Button
            onClick={() => void handleApplyAll()}
            disabled={busyAll}
            data-testid="debug-probes-apply-all"
          >
            Применить все ({probes.length})
          </Button>
        </>
      ) : (
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Закрыть
        </Button>
      )}
    </>
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="3xl"
      icon={<DEBUG className="h-5 w-5" />}
      title="Пробы отладки"
      description="Результат агентов не записан в книгу и ждёт решения"
      footer={footer}
      testId="model-debug-dialog"
      bodyClassName="p-4 sm:p-5"
    >
      <CatalogBrowser<ProbeItem>
        items={items}
        listTestId="debug-probes-list"
        detailTestId="debug-probe-detail"
        detailPlaceholder="Наведите пробу, чтобы сравнить «было → стало»."
        heightClass="sm:max-h-[62vh]"
        listClassName="space-y-1"
        emptyNode={
          <p
            data-testid="debug-probes-empty"
            className="rounded-xl border border-dashed border-zinc-200 px-3 py-8 text-center text-xs text-muted-foreground dark:border-zinc-800"
          >
            Пока проб нет. Включите режим отладки в «Настройках» и запустите агента — его результат
            появится здесь вместо записи в книгу.
          </p>
        }
        renderRow={(item, state) => (
          <div
            data-testid={`debug-probe-row-${item.id}`}
            className={cn(
              'rounded-xl border px-2.5 py-1.5',
              state.focused
                ? cn(SELECTED_SURFACE, 'border-primary/40 dark:border-primary/50')
                : 'border-zinc-200/80 dark:border-zinc-800'
            )}
          >
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-50">
                {item.probe.agentName}
              </span>
              <Badge variant="secondary" size="sm" className="shrink-0">
                {countLabel(changedCount(item.probe), ['поле', 'поля', 'полей'])}
              </Badge>
            </div>
            <p className="truncate text-2xs text-muted-foreground">
              {item.probe.target} · {item.probe.model} · {probeTime(item.probe.at)}
            </p>
          </div>
        )}
        renderDetail={item => <ModelDebugProbeCard probe={item.probe} />}
      />
    </ModalShell>
  );
};

