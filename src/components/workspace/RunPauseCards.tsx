import React, { useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  ExternalLink,
  FastForward,
  Flag,
  Play,
  ScrollText,
  Sparkles,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Note } from '../ui/note';
import { RunCritiquePanel } from './RunCritiquePanel';
import { RunIdeasPanel } from './RunIdeasPanel';
import { RunPlanCard } from './RunPlanCard';
import { ideasLabel } from '../../utils/pluralize';
import { emitAppCommand } from '../../utils/commandBus';
import { resolveRunPauseKind } from '../../utils/runTitle';
import { useRunStore } from '../../stores/useRunStore';
import { buildRunChapterDigest, describeRevisionDigest } from './runChapterDigest';
import { wordsLabel } from '../../utils/pluralize';
import type { Book } from '../../types/book';
import type { ContinuousGenerationController } from '../../hooks/useContinuousGeneration';

/** Карточка паузы: объяснение + действие, второй модалки не открываем. */
const PauseCard: React.FC<{ title: string; children?: React.ReactNode }> = ({
  title,
  children,
}) => (
  <Note tone="attention" title={title}>
    {children}
  </Note>
);

/**
 * Паузы прогона — закреплённая карточка над вкладками монитора.
 *
 * Раньше пауза жила внутри вкладки «Прогон»: открыв «Текст главы», автор не
 * видел, что прогон встал и ждёт его решения. Теперь карточка одна на все
 * вкладки, а действие в ней — одно главное (плюс честные альтернативы).
 *
 * Какая пауза сейчас — решает `resolveRunPauseKind`, а не цепочка `!pendingX &&`
 * здесь: иначе карточка, действие в доке и HUD zen-режима расходились в том,
 * «что главное».
 *
 * Warning — не цвет действия: он остаётся за деградацией (нет ключа), а кнопки
 * пауз — `primary`, и только «Продолжить» — `success`.
 */
export const RunPauseCards: React.FC<{
  continuous: ContinuousGenerationController;
  /** Книга: итог главы показывает слова и ревизию по её главе. */
  book: Book | null;
  hasKey: boolean;
  onOpenFinale: () => void;
  onOpenExternal: () => void;
  onOpenTextTab: () => void;
  /** Вкладка «Замечания»: цифра в итоге главы ведёт туда, а не в пустоту. */
  onOpenNotesTab: () => void;
}> = ({ continuous, book, hasKey, onOpenFinale, onOpenExternal, onOpenTextTab, onOpenNotesTab }) => {
  const { pendingIdeas, pendingFinale, pendingExternalStage, pendingPlan, progress } = continuous;
  const pendingCritique = continuous.pendingCritique;
  const pendingQualityGate = continuous.pendingQualityGate;
  const pendingChapterMeta = continuous.pendingChapterMeta;

  const kind = resolveRunPauseKind({
    pendingCritique,
    pendingQualityGate,
    pendingChapterMeta,
    pendingIdeas,
    pendingPlan,
    awaitingContinue: continuous.awaitingContinue,
    pendingFinale,
    pendingExternalStage,
    chapterNumber: progress?.chapterNumber ?? null,
  });

  // Выбор идей держит пауза: ей же рисовать «Передать N идей».
  const [selected, setSelected] = useState<string[]>([]);
  const [passAll, setPassAll] = useState(false);
  // «Больше не спрашивать про оценку» — галочка одной паузы, не настройка книги.
  const [gateRemember, setGateRemember] = useState(false);
  const pauseKey = pendingIdeas
    ? `${pendingIdeas.sourceChapterNumber}:${pendingIdeas.targetChapterNumber}`
    : '';
  const pendingIdeasRef = useRef(pendingIdeas);
  pendingIdeasRef.current = pendingIdeas;
  useEffect(() => {
    if (!pauseKey) return;
    const pending = pendingIdeasRef.current;
    if (!pending) return;
    setSelected(pending.ideas);
    setPassAll(false);
  }, [pauseKey]);

  const toggleIdea = (idea: string) =>
    setSelected(prev => (prev.includes(idea) ? prev.filter(item => item !== idea) : [...prev, idea]));

  // Паспорт через API: паспорт дешёвый, а ручная вставка ломает непрерывность.
  // Без ключа кнопки нет — остаётся чат.
  const apiMetaAvailable = Boolean(pendingChapterMeta) && hasKey && pendingChapterMeta?.reason !== 'no-key';

  // Итог главы: слова, ревизия, оценка Критика, линии. Факты сессии, не вопрос.
  const lastPatches = useRunStore(state => state.lastPatches);
  const runEntities = useRunStore(state => state.runEntities);
  const finishedChapter = progress?.chapterNumber ?? null;
  const digest =
    kind === 'continue' && finishedChapter !== null
      ? buildRunChapterDigest({
          chapterNumber: finishedChapter,
          book,
          insights: continuous.chapterInsights,
          lastPatches,
          entityDiff: runEntities?.byChapter[finishedChapter] ?? null,
        })
      : null;

  return (
    <>
      {kind === 'critique' && pendingCritique && (
        <PauseCard title={`Замечания → ревизия · глава ${pendingCritique.chapterNumber}`}>
          <RunCritiquePanel
            pending={pendingCritique}
            onOpenChapterText={onOpenTextTab}
            onSubmit={(brief, passAllChoice) =>
              continuous.resumeCritique({ brief, passAll: passAllChoice })
            }
            onSkip={() =>
              continuous.resumeCritique({
                brief: {
                  weaknesses: [],
                  suggestions: [],
                  continuityIssues: [],
                  planGaps: [],
                  betaPoints: [],
                  styleNotes: [],
                },
                passAll: false,
                skipRevision: true,
              })
            }
          />
        </PauseCard>
      )}

      {kind === 'qualityGate' && pendingQualityGate && (
        <PauseCard title={`Оценка ревизии · глава ${pendingQualityGate.chapterNumber}`}>
          <p className="mb-2 text-2xs leading-snug text-muted-foreground">
            Для дельты «до/после» нужен{' '}
            {pendingQualityGate.calls === 1
              ? 'один вызов Критика'
              : `${pendingQualityGate.calls} вызова Критика`}
            . Ревизия применится в любом случае — оценка только покажет, стало ли лучше.
          </p>
          <label className="mb-2 flex items-start gap-2 rounded-xl border border-zinc-200 p-2 dark:border-zinc-800">
            <Checkbox
              checked={gateRemember}
              onCheckedChange={value => setGateRemember(value === true)}
              className="mt-0.5"
            />
            <span className="text-2xs text-zinc-700 dark:text-zinc-300">
              Больше не спрашивать в этой сессии
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 rounded-xl text-2xs"
              onClick={() => {
                setGateRemember(false);
                continuous.resumeQualityGate(false, gateRemember);
              }}
            >
              Без оценки
            </Button>
            <Button
              size="sm"
              className="ml-auto h-8 gap-1.5 rounded-xl bg-primary px-3 text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
              onClick={() => {
                setGateRemember(false);
                continuous.resumeQualityGate(true, gateRemember);
              }}
            >
              Оценить
            </Button>
          </div>
        </PauseCard>
      )}

      {kind === 'chapterMeta' && pendingChapterMeta && (
        <PauseCard title={`Прогон ждёт паспорт главы ${pendingChapterMeta.chapterNumber}`}>
          <p className="mb-2 text-2xs leading-snug text-muted-foreground">
            {pendingChapterMeta.reason === 'no-key'
              ? 'Для канала «API» не задан ключ: соберите паспорт в чате или задайте ключ в настройках. Итог и идеи нужны следующей главе как контекст.'
              : 'Название, итог и идеи нужны следующей главе как контекст. Прогон пойдёт дальше, как только паспорт закрыт.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {apiMetaAvailable ? (
              <Button
                size="sm"
                className="h-8 gap-1.5 rounded-xl bg-primary text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
                data-testid="run-pause-meta-api"
                onClick={() => continuous.resumeChapterMeta({ applied: false, apiForRun: true })}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Собрать через API и продолжить
              </Button>
            ) : (
              <Button
                size="sm"
                className="h-8 gap-1.5 rounded-xl bg-primary text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
                onClick={() =>
                  emitAppCommand({
                    type: 'open-chapter-meta-chat',
                    chapterId: pendingChapterMeta.chapterId,
                  })
                }
              >
                <BookMarked className="h-3.5 w-3.5" />
                Собрать паспорт
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-8 rounded-xl text-2xs"
              onClick={() => continuous.stop()}
            >
              Остановить прогон
            </Button>
          </div>
        </PauseCard>
      )}

      {kind === 'ideas' && pendingIdeas && (
        <PauseCard title={`Идеи в работу → глава ${pendingIdeas.targetChapterNumber}`}>
          <p className="mb-2.5 text-2xs leading-snug text-muted-foreground">
            Мастер прозы сформировал идеи для продолжения. Отметьте, что войдёт в план главы{' '}
            {pendingIdeas.targetChapterNumber}.
          </p>
          <RunIdeasPanel
            pending={pendingIdeas}
            selected={selected}
            onToggle={toggleIdea}
            passAll={passAll}
            onPassAllChange={setPassAll}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 rounded-xl text-2xs"
              onClick={() => continuous.resumeIdeas({ ideas: [], passAll: false })}
            >
              Пропустить
            </Button>
            <Button
              size="sm"
              className="ml-auto h-8 gap-1.5 rounded-xl bg-primary px-3 text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
              disabled={selected.length === 0}
              onClick={() => continuous.resumeIdeas({ ideas: selected, passAll })}
            >
              Передать {ideasLabel(selected.length)}
            </Button>
          </div>
        </PauseCard>
      )}

      {kind === 'plan' && pendingPlan && (
        <PauseCard title={`План главы ${pendingPlan.chapterNumber} готов`}>
          <RunPlanCard
            pending={pendingPlan}
            onWrite={plan => continuous.resumePlan({ plan, regenerate: false })}
            onRegenerate={plan => continuous.resumePlan({ plan, regenerate: true })}
            onStop={() => continuous.stop()}
          />
        </PauseCard>
      )}

      {kind === 'continue' && (
        <PauseCard title={`Глава ${progress?.chapterNumber} готова`}>
          {digest && (
            <ul
              data-testid="run-chapter-digest"
              className="mb-2 space-y-0.5 text-2xs leading-snug text-muted-foreground"
            >
              <li>
                {wordsLabel(digest.words)}
                {digest.revision && <> · {describeRevisionDigest(digest.revision)}</>}
              </li>
              {(digest.criticScore !== null || digest.notes > 0) && (
                <li>
                  {digest.criticScore !== null && <>Критик {digest.criticScore.toFixed(1)}</>}
                  {digest.criticScore !== null && digest.notes > 0 && ' · '}
                  {digest.notes > 0 && (
                    <button
                      type="button"
                      onClick={onOpenNotesTab}
                      className="underline decoration-dotted underline-offset-2 transition-colors hover:text-primary"
                    >
                      замечаний: {digest.notes}
                    </button>
                  )}
                </li>
              )}
              {(digest.linesClosed > 0 || digest.linesOpened > 0) && (
                <li>
                  закрыто линий: {digest.linesClosed} · открыто: {digest.linesOpened}
                </li>
              )}
            </ul>
          )}
          <p className="mb-2 text-2xs leading-snug text-muted-foreground">
            Проверьте текст: «Продолжить» пойдёт к следующей главе, «Без подтверждений»
            снимет паузы до конца прогона.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              className="h-8 gap-1.5 rounded-xl bg-success text-2xs font-semibold text-success-foreground hover:bg-success/90"
              onClick={() => continuous.continueRun()}
            >
              <Play className="h-3.5 w-3.5" />
              Продолжить
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 rounded-xl text-2xs"
              onClick={() => continuous.continueRun(true)}
            >
              <FastForward className="h-3.5 w-3.5" />
              Без подтверждений
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto h-8 gap-1.5 rounded-xl text-2xs"
              onClick={onOpenTextTab}
            >
              <ScrollText className="h-3.5 w-3.5" />
              Открыть текст
            </Button>
          </div>
        </PauseCard>
      )}

      {kind === 'finale' && pendingFinale && (
        <PauseCard title={`Глава ${pendingFinale.chapterNumber} написана · нужен план финала`}>
          <p className="mb-2 text-2xs leading-snug text-muted-foreground">{pendingFinale.reason}</p>
          <Button
            size="sm"
            className="h-8 gap-1.5 rounded-xl bg-primary text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
            onClick={onOpenFinale}
          >
            <Flag className="h-3.5 w-3.5" />
            Спланировать финал
          </Button>
        </PauseCard>
      )}

      {kind === 'external' && pendingExternalStage && (
        <PauseCard title={`Ожидает внешний чат: ${pendingExternalStage.stageLabel}`}>
          <p className="mb-2 text-2xs leading-snug text-muted-foreground">
            {pendingExternalStage.reason === 'no-key'
              ? 'Для канала «API» не задан ключ — этап выполняется вручную. Примените ответ в чате, и прогон пойдёт дальше.'
              : pendingExternalStage.reason === 'model'
                ? 'Модель этапа недоступна — этап выполняется вручную. Примените ответ в чате, и прогон пойдёт дальше.'
                : pendingExternalStage.reason === 'quota'
                  ? 'У провайдера исчерпан лимит — этап выполняется вручную. Примените ответ в чате, и прогон пойдёт дальше.'
                  : 'Вставьте ответ в чат этапа и нажмите «Применить и продолжить» — прогон сам пойдёт дальше.'}
          </p>
          <Button
            size="sm"
            className="h-8 gap-1.5 rounded-xl bg-primary text-2xs font-semibold text-primary-foreground hover:bg-primary/90"
            onClick={onOpenExternal}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Открыть чат этапа
          </Button>
        </PauseCard>
      )}
    </>
  );
};
