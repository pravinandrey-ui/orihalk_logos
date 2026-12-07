import React from 'react';
import { AlertCircle, CheckCircle, MessageSquare, ThumbsUp, Waves } from 'lucide-react';
import { tryParseCritique } from '../../utils/revisionBrief';
import { parseBetaRemarks } from '../../utils/betaFeedback';
import { parseNumberedPoints } from '../../types/revision';
import type { ChapterInsights } from '../../hooks/useContinuousGeneration';
import { cn } from '@/lib/utils';

/**
 * Замечания analysis-этапов главы прогона: Критик, Бета-читатель, Непрерывность.
 *
 * Раньше их нельзя было прочитать внутри прогона — только во вкладке «Аналитика»
 * после перезагрузки. Здесь то же содержимое, но привязанное к главе прогона, с
 * честной подписью «до ревизии»: заметки сняты с исходного текста.
 */

const Card: React.FC<{
  title: string;
  icon: React.ReactNode;
  tone: string;
  children: React.ReactNode;
  testId: string;
}> = ({ title, icon, tone, children, testId }) => (
  <div
    data-testid={testId}
    className={cn('space-y-2 rounded-2xl border p-3', tone)}
  >
    <div className="flex items-center gap-1.5 text-xs font-bold">
      {icon}
      {title}
    </div>
    {children}
  </div>
);

const List: React.FC<{ items: string[] }> = ({ items }) => (
  <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
    {items.map((item, index) => (
      <li key={index}>{item}</li>
    ))}
  </ul>
);

const Paragraph: React.FC<{ text: string }> = ({ text }) => (
  <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
    {text}
  </p>
);

export const RunNotesPanel: React.FC<{
  insights: ChapterInsights | null;
  /** Ревизия этой главы уже прошла — значит замечания к тексту «до». */
  revised: boolean;
}> = ({ insights, revised }) => {
  if (!insights || insights.results.length === 0) {
    return (
      <p data-testid="run-notes-empty" className="text-xs text-muted-foreground">
        Замечаний пока нет: они появятся после этапов анализа (Критик, Бета-читатель,
        Непрерывность).
      </p>
    );
  }

  const criticText =
    [...insights.results].reverse().find(result => result.agentId === 'critic')?.text ?? '';
  const critique = tryParseCritique(criticText);
  const betaFeedback =
    [...insights.results].reverse().find(result => result.agentId === 'betaReader')?.text ?? '';
  const continuityText =
    [...insights.results]
      .reverse()
      .find(result => result.agentId === 'continuityChecker')?.text ?? '';

  // В списке — только замечания: похвала в паспорт правок не едет.
  const betaPoints = parseBetaRemarks(betaFeedback);
  const continuityPoints = parseNumberedPoints(continuityText);

  return (
    <div data-testid="run-notes-panel" className="space-y-2">
      <p className="text-2xs leading-snug text-muted-foreground">
        Замечания к главе {insights.chapterNumber}
        {revised ? ' — сняты до ревизии, текст уже переписан' : ' — по текущему тексту'}.
      </p>

      {critique && (
        <Card
          testId="run-notes-critic"
          title="Критик"
          icon={<AlertCircle className="h-3.5 w-3.5 text-warning" />}
          tone="border-warning/25 bg-warning/10 dark:border-warning/30 dark:bg-warning/15"
        >
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: 'Темп', value: critique.pacingScore },
              { label: 'Диалоги', value: critique.dialogueScore },
              { label: 'Эмоции', value: critique.emotionalImpactScore },
            ].map(item => (
              <div
                key={item.label}
                className="rounded-xl bg-white/70 px-2 py-1 dark:bg-zinc-900/60"
              >
                <div className="text-2xs text-muted-foreground">{item.label}</div>
                <div className="text-sm font-bold tabular-nums text-zinc-800 dark:text-zinc-100">
                  {item.value}/10
                </div>
              </div>
            ))}
          </div>
          {(critique.strengths?.length ?? 0) > 0 && (
            <div className="space-y-1">
              <span className="flex items-center gap-1 text-2xs font-semibold text-success">
                <ThumbsUp className="h-3 w-3" /> Сильные стороны
              </span>
              <List items={critique.strengths} />
            </div>
          )}
          {(critique.weaknesses?.length ?? 0) > 0 && (
            <div className="space-y-1">
              <span className="text-2xs font-semibold text-warning">Слабые места</span>
              <List items={critique.weaknesses} />
            </div>
          )}
          {(critique.concreteSuggestions?.length ?? 0) > 0 && (
            <div className="space-y-1">
              <span className="flex items-center gap-1 text-2xs font-semibold text-primary">
                <CheckCircle className="h-3 w-3" /> Советы
              </span>
              <List items={critique.concreteSuggestions} />
            </div>
          )}
        </Card>
      )}

      {(betaPoints.length > 0 || betaFeedback.trim()) && (
        <Card
          testId="run-notes-beta"
          title="Бета-читатель"
          icon={<MessageSquare className="h-3.5 w-3.5 text-primary" />}
          tone="border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15"
        >
          {betaPoints.length > 0 ? (
            <List items={betaPoints} />
          ) : (
            <Paragraph text={betaFeedback} />
          )}
        </Card>
      )}

      {continuityText.trim() && (
        <Card
          testId="run-notes-continuity"
          title="Непрерывность"
          icon={<Waves className="h-3.5 w-3.5 text-info" />}
          tone="border-info/25 bg-info/10 dark:border-info/30 dark:bg-info/15"
        >
          {continuityPoints.length > 0 ? (
            <List items={continuityPoints} />
          ) : (
            <Paragraph text={continuityText} />
          )}
        </Card>
      )}
    </div>
  );
};
