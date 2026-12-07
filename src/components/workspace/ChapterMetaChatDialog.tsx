import React, { useMemo, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { buildChapterMetaChatTask } from '../../agents/runner';
import { resolveIdeasCount } from '../../utils/generationPrefs';
import { emitAppCommand } from '../../utils/commandBus';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { MetaChatDialog, type MetaChatCloseReason } from './MetaChatDialog';
import { applyChapterMeta } from './chapterMetaRun';
import { AlertCircle, Info, Sparkles } from 'lucide-react';

/** Пауза прогона: чем именно он ждёт автора и как это закрыть. */
export interface ChapterMetaRunPause {
  chapterNumber: number;
  /** `no-key` — канал «API» выбран, но ключ не задан. */
  reason?: 'manual' | 'no-key';
  /** Автор закрыл паузу: паспорт применён в чате или пропущен. */
  onResolve: (choice: { applied: boolean; apiForRun: boolean }) => void;
  /** Остановить прогон (паспорт не собран). */
  onStop: () => void;
}

interface ChapterMetaChatDialogProps {
  /** Глава, для которой собираем паспорт; `null` — диалог закрыт. */
  chapterId: string | null;
  /**
   * Причина закрытия. `dismissed` — крестик/`Esc`: пауза прогона остаётся живой,
   * чипс «Паспорт главы» никуда не исчезает.
   */
  onClose: (reason: MetaChatCloseReason) => void;
  /** Прогон ждёт этот паспорт — плашка, чекбокс и честные исходы. */
  runPause?: ChapterMetaRunPause | null;
}

/**
 * «Паспорт главы» во внешнем чате.
 *
 * Отдельный диалог, а не тост «скопировать промпт»: паспорт — это три поля
 * (название, итог, идеи), которые нужно ещё и применить. Промпт и разбор берутся
 * из пары `buildChapterMetaChatTask` — той же, что у API-ветки, поэтому каналы
 * не могут разойтись.
 *
 * Когда паспорт ждёт прогон, тот же диалог говорит об этом прямо: прогон не
 * «работает дальше», а стоит. Если ключ основного провайдера есть, первым
 * действием стоит «Собрать через API и продолжить» — паспорт дешёвый, а ручная
 * вставка ломает непрерывность. Остановка прогона — единственное опасное
 * действие, и только оно останавливает прогон.
 */
export const ChapterMetaChatDialog: React.FC<ChapterMetaChatDialogProps> = ({
  chapterId,
  onClose,
  runPause = null,
}) => {
  const book = useBookStore(state => state.currentBook);
  const chapter = chapterId ? book?.chapters.find(ch => ch.id === chapterId) ?? null : null;
  // Число идей — параметр задания: оно уже подставлено в промпт, и тем же
  // значением ограничивается разбор ответа.
  const ideasCount = resolveIdeasCount();
  /** «Дальше в этом прогоне — собирать паспорт через API» — обещание сессии. */
  const [apiForRun, setApiForRun] = useState(false);
  // Ключ основного провайдера: без него API-вариант был бы ложной кнопкой.
  const provider = useSettingsStore(state => state.getActiveConfig().provider);
  const hasKey = useSettingsStore(state => state.hasKeyForProvider)(provider);

  const task = useMemo(
    () => (book && chapter ? buildChapterMetaChatTask(book, chapter, ideasCount) : null),
    [book, chapter, ideasCount]
  );

  if (!chapterId || !chapter || !task) return null;

  // Снимок id: замыкание применяет паспорт к той главе, для которой он собран.
  const targetChapterId = chapterId;
  const apiAvailable = !!runPause && runPause.reason !== 'no-key' && hasKey;

  const collectViaApi = () => {
    runPause?.onResolve({ applied: false, apiForRun: true });
    onClose('applied');
  };

  const noticeNode = runPause ? (
    <div
      data-testid="chapter-meta-run-pause"
      className="space-y-2 rounded-2xl border border-warning/30 bg-warning/10 p-3 text-2xs leading-snug text-warning dark:border-warning/35 dark:bg-warning/15 dark:text-warning"
    >
      <p className="flex items-start gap-2 text-xs font-semibold">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        Прогон ждёт паспорт главы {runPause.chapterNumber}
      </p>
      <p>
        {runPause.reason === 'no-key'
          ? 'Для канала «API» не задан ключ: соберите паспорт в чате или задайте ключ в настройках. Название, итог и идеи нужны следующей главе как контекст.'
          : 'Название, итог и идеи нужны следующей главе как контекст. Прогон пойдёт дальше, как только вы закроете этот паспорт.'}
      </p>
      {apiAvailable && (
        <Button
          type="button"
          size="sm"
          className="h-8 gap-1.5 rounded-xl bg-primary text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
          data-testid="chapter-meta-run-api-go"
          onClick={collectViaApi}
        >
          <Sparkles className="h-3.5 w-3.5" />
          Собрать через API и продолжить
        </Button>
      )}
      <label className="flex items-start gap-2 rounded-xl border border-warning/25 bg-white/60 p-2 dark:border-warning/30 dark:bg-zinc-900/40">
        <Checkbox
          checked={apiForRun}
          onCheckedChange={value => setApiForRun(value === true)}
          className="mt-0.5"
          aria-label="Дальше в этом прогоне собирать паспорт через API"
          data-testid="chapter-meta-run-api"
        />
        <span className="text-2xs text-zinc-700 dark:text-zinc-200">
          Дальше в этом прогоне — собирать паспорт через API
        </span>
      </label>
      <p className="flex items-start gap-1.5 text-2xs text-muted-foreground">
        <Info className="mt-0.5 h-3 w-3 shrink-0" />
        <span>
          Постоянно через API —{' '}
          <button
            type="button"
            onClick={() =>
              emitAppCommand({ type: 'open-agent-tab', tab: 'agents', agentId: 'chapterMeta' })
            }
            className="font-semibold underline hover:text-primary"
          >
            в настройках канала агента «Паспорт главы»
          </button>
          .
        </span>
      </p>
    </div>
  ) : undefined;

  return (
    <MetaChatDialog
      open
      onClose={reason => onClose(reason ?? 'dismissed')}
      task={task}
      testId="chapter-meta-chat"
      successMessage="Паспорт главы применён: название, итог и идеи обновлены"
      noticeNode={noticeNode}
      applyLabel={runPause ? 'Применить и продолжить' : undefined}
      extraActions={
        runPause ? (
          <>
            <Button
              type="button"
              variant="ghost"
              className="rounded-xl text-muted-foreground"
              data-testid="chapter-meta-run-skip"
              onClick={() => {
                runPause.onResolve({ applied: false, apiForRun });
                onClose('skipped');
              }}
            >
              Пропустить — прогон продолжит
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="rounded-xl text-danger"
              data-testid="chapter-meta-run-stop"
              onClick={() => {
                runPause.onStop();
                onClose('dismissed');
              }}
            >
              Остановить прогон
            </Button>
          </>
        ) : undefined
      }
      onApply={meta => {
        applyChapterMeta(targetChapterId, meta);
        runPause?.onResolve({ applied: true, apiForRun });
      }}
    />
  );
};
