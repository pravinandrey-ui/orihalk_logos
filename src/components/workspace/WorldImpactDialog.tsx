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
          variant="outline"
          onClick={prompt.onConfirm}
          data-testid="world-impact-confirm"
          className="gap-1.5 rounded-xl text-xs"
        >
          <Globe2 className="h-3.5 w-3.5" />
          Обновить мир
        </Button>
        <Button
          onClick={prompt.onDecline}
          data-testid="world-impact-decline"
          className="rounded-xl text-xs font-semibold"
        >
          Перейти без обновления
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
        «Перейти без обновления» просто отпускает вкладку — про эту главу в текущей
        сессии больше не спросим. «Обновить мир» оставит вас в рабочей зоне и запустит
        этап «Мир»: через API Хранитель покажет дифф, в бесплатном чате откроется
        промпт для ручного выполнения.
      </p>
    </div>
  </ModalShell>
);
