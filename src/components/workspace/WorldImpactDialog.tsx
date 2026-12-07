import React from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Globe2 } from 'lucide-react';
import type { WorldImpactPrompt } from './useWorldImpactPrompt';

/**
 * «Вы повлияли на мир?» — один вопрос при уходе из окна написания.
 *
 * Глава изменена, но её вклад в Библию ещё не учтён. Уводить автора молча
 * нельзя: Хранитель мира — единственное место, где правка превращается в
 * канон. Поэтому вопрос короткий и с двумя равноправными ответами:
 * «Нет» (просто уйти) и «Да, запуск Хранителя» (остаться в зоне и прогнать
 * этап «Мир»).
 *
 * Закрытие диалога не считается ответом: вкладка остаётся прежней, а вопрос
 * вернётся при следующей попытке уйти.
 */
export const WorldImpactDialog: React.FC<{ prompt: WorldImpactPrompt }> = ({ prompt }) => (
  <ModalShell
    open={prompt.open}
    onOpenChange={next => {
      if (!next) prompt.onCancel();
    }}
    size="md"
    icon={<Globe2 className="h-5 w-5" />}
    title="Вы повлияли на мир?"
    description="Глава была изменена — её вклад в Библию пока не учтён"
    footer={
      <>
        <Button
          variant="ghost"
          onClick={prompt.onCancel}
          className="rounded-xl text-xs text-muted-foreground"
        >
          Отмена
        </Button>
        <Button
          variant="outline"
          onClick={prompt.onDecline}
          data-testid="world-impact-decline"
          className="rounded-xl text-xs"
        >
          Нет
        </Button>
        <Button
          onClick={prompt.onConfirm}
          data-testid="world-impact-confirm"
          className="gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
        >
          <Globe2 className="h-3.5 w-3.5" />
          Да, запуск Хранителя
        </Button>
      </>
    }
  >
    <div className="my-3 space-y-3">
      <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-200">
        {prompt.chapterLabel ? `${prompt.chapterLabel}: т` : 'Т'}екст изменился после последнего
        обновления Библии. Если правка принесла в мир новое (событие, деталь, решение героя) —
        Хранитель запишет это в канон.
      </p>
      <p className="text-2xs leading-relaxed text-muted-foreground">
        «Да» оставит вас в рабочей зоне и запустит этап «Мир»: через API Хранитель покажет дифф, в
        бесплатном чате откроется промпт для ручного выполнения. «Нет» — уходим; про эту версию
        текста больше не спросим.
      </p>
    </div>
  </ModalShell>
);
