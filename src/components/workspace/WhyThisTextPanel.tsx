/**
 * Панель «Почему текст такой».
 *
 * Один экран, который отвечает на вопрос «из чего получился этот текст»: профиль
 * и бюджет прозы, запреты главы, расстояние до финала, активные блоки промпта,
 * маршруты моделей, провенанс последнего прогона и найденные проверками
 * замечания. Данные собирает `utils/whyThisText.ts` — панель ничего не считает
 * сама и ничего не пишет в книгу.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { useBookStore } from '../../stores/useBookStore';
import { buildWhyThisTextModel, buildWhyThisTextSummary } from '../../utils/whyThisText';
import type { WhyBlockRow, WhyQualityRow, WhyStageRow } from '../../utils/whyThisText';
import { copyTextToClipboard } from '../../utils/clipboard';
import { formatAbsoluteDateTime } from '../../utils/time';
import { cn } from '@/lib/utils';
import { SUMMARY } from '../icons/semantics';
import { WARNING } from '../icons/uiGlyphs';
import { PROSE_ISSUE_LABELS } from '../../utils/proseQuality';
import { CANON_ISSUE_LABELS } from '../../utils/canonGate';
import { STYLE_VARIANCE_LABELS } from '../../types/styleFeedback';

interface WhyThisTextPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Открытая глава: панель говорит именно о ней, а не о «первой». */
  chapterId: string | null;
}

const SEVERITY_TONE: Record<string, string> = {
  P0: 'text-danger dark:text-danger',
  P1: 'text-warning dark:text-warning',
  P2: 'text-muted-foreground',
  ban: 'text-danger dark:text-danger',
  warn: 'text-warning dark:text-warning',
  allow: 'text-muted-foreground',
};

const SEVERITY_WORD: Record<string, string> = {
  P0: 'P0',
  P1: 'P1',
  P2: 'P2',
  ban: 'запрещено',
  warn: 'осторожно',
  allow: 'разрешено',
};

const CHANNEL_WORD: Record<string, string> = {
  api: 'API',
  external: 'чат',
  auto: 'авто',
};

function Section({
  title,
  hint,
  testId,
  when = true,
  children,
}: {
  title: string;
  hint?: string;
  testId?: string;
  /** Секция говорит о главе — без открытой главы её нет. */
  when?: boolean;
  children: React.ReactNode;
}) {
  if (!when) return null;
  return (
    <section data-testid={testId} className="rounded-2xl border border-border bg-card p-4">
      <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{title}</h3>
      {hint ? <p className="mt-1 text-2xs leading-snug text-muted-foreground">{hint}</p> : null}
      <div className="mt-2.5 space-y-2">{children}</div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-2xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words text-zinc-700 dark:text-zinc-300">{value}</span>
    </div>
  );
}

function Chip({ children, tone }: { children: React.ReactNode; tone?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border border-border bg-muted/50 px-2 py-0.5 text-2xs font-medium',
        tone
      )}
    >
      {children}
    </span>
  );
}

function BlockRow({ block }: { block: WhyBlockRow }) {
  return (
    <div className="flex items-start gap-2 text-2xs">
      <span
        aria-hidden="true"
        className={cn(
          'mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md border text-2xs font-bold',
          block.active
            ? 'border-primary/30 bg-primary/10 text-primary'
            : 'border-border bg-muted/40 text-muted-foreground'
        )}
      >
        {block.active ? '✓' : '—'}
      </span>
      <div className="min-w-0">
        <span
          className={cn(
            'font-semibold',
            block.active ? 'text-zinc-800 dark:text-zinc-100' : 'text-muted-foreground'
          )}
        >
          {block.label}
        </span>
        <span className="text-muted-foreground"> — {block.note}</span>
      </div>
    </div>
  );
}

function StageRow({ stage }: { stage: WhyStageRow }) {
  return (
    <div className="rounded-xl border border-border/70 p-2.5 text-2xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-zinc-700 dark:text-zinc-200">{stage.label}</span>
        <Chip>{stage.kind}</Chip>
        <Chip>{CHANNEL_WORD[stage.actualChannel] || stage.actualChannel}</Chip>
        {stage.temperature !== undefined ? (
          <span className="text-muted-foreground">t={stage.temperature}</span>
        ) : null}
      </div>
      <p className="mt-1 leading-snug text-muted-foreground">
        {stage.primary}
        {stage.fallback ? ` · резерв: ${stage.fallback}` : ''}
      </p>
    </div>
  );
}

function IssueRow({ issue, label }: { issue: WhyQualityRow; label: string }) {
  const tone = SEVERITY_TONE[issue.severity] || 'text-muted-foreground';
  return (
    <div className="rounded-xl border border-border/70 p-2.5 text-2xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <WARNING className={cn('h-3.5 w-3.5', tone)} />
        <span className={cn('font-bold', tone)}>{SEVERITY_WORD[issue.severity] || issue.severity}</span>
        <span className="font-semibold text-zinc-700 dark:text-zinc-300">{label}</span>
      </div>
      <p className="mt-1 leading-snug text-zinc-600 dark:text-zinc-400">{issue.message}</p>
      {issue.quote ? (
        <p className="mt-1 leading-snug italic text-muted-foreground">
          «{issue.quote.length > 140 ? `${issue.quote.slice(0, 140)}…` : issue.quote}»
        </p>
      ) : null}
    </div>
  );
}

export const WhyThisTextPanel: React.FC<WhyThisTextPanelProps> = ({
  open,
  onOpenChange,
  chapterId,
}) => {
  const book = useBookStore(state => state.currentBook);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!open) setCopied(false);
  }, [open, chapterId]);
  const model = useMemo(
    () => (book ? buildWhyThisTextModel(book, chapterId) : null),
    [book, chapterId]
  );

  if (!book || !model) return null;

  const hasChapter = Boolean(model.chapter);
  const activeBlocks = model.blocks.filter(block => block.active).length;
  const p0 = model.quality.issues.filter(issue => issue.severity === 'P0').length;
  const canonP0 = model.canonIssues.filter(issue => issue.severity === 'P0').length;

  const copySnapshot = async () => {
    const ok = await copyTextToClipboard(buildWhyThisTextSummary(model));
    setCopied(ok);
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      testId="why-this-text-dialog"
      icon={<SUMMARY className="h-5 w-5" />}
      title="Почему текст такой"
      description="Условия, в которых писался текст: профиль, запреты, блоки промпта и проверки."
      footer={
        <>
          <Button
            variant="outline"
            className="rounded-xl"
            data-testid="why-this-text-copy"
            onClick={copySnapshot}
          >
            {copied ? 'Снимок скопирован' : 'Скопировать снимок'}
          </Button>
          <Button className="rounded-xl" onClick={() => onOpenChange(false)}>
            Закрыть
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {model.chapter ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip tone="font-semibold">
              Глава {model.chapter.number}. {model.chapter.title}
            </Chip>
            <Chip>
              {model.chapter.words.toLocaleString('ru-RU')} сл.
              {model.chapter.target
                ? ` · цель ${model.chapter.target.min}–${model.chapter.target.max}`
                : ''}
            </Chip>
            <Chip tone={p0 > 0 ? SEVERITY_TONE.P0 : undefined}>Проза P0 — {p0}</Chip>
            <Chip tone={canonP0 > 0 ? SEVERITY_TONE.P0 : undefined}>Канон P0 — {canonP0}</Chip>
            {model.rejectedWorld.length > 0 ? (
              <Chip tone={SEVERITY_TONE.P1}>Мир не применено — {model.rejectedWorld.length}</Chip>
            ) : null}
            <Chip>
              Блоки {activeBlocks}/{model.blocks.length}
            </Chip>
          </div>
        ) : (
          <p className="rounded-2xl border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            Глава не открыта. Откройте главу в дереве — панель покажет её профиль и прогон.
          </p>
        )}

        <Section
          title="Профиль и бюджет"
          hint="Жанр задаёт параметры, а не правила: один детектор — разные пороги."
          testId="why-this-text-profile"
        >
          <Row label="Жанры" value={model.style.genres.join(', ') || '—'} />
          <Row label="Манера" value={model.style.manners.join(', ') || 'не выбрана'} />
          <Row
            label="Повествование"
            value={`${model.style.tense === 'past' ? 'прошедшее' : model.style.tense === 'present' ? 'настоящее' : 'смешанное'}, ${model.style.pov}, ${(STYLE_VARIANCE_LABELS as Record<string, string>)[model.style.variance] || model.style.variance}`}
          />
          <Row
            label="Сравнения"
            value={`${model.style.budgets.similesPer1000Words} на 1 000 слов, ${model.style.budgets.similePerParagraph} на абзац`}
          />
          <Row
            label="Сенсорика"
            value={`${model.style.budgets.smellMarkersPer1000Words} маркеров запаха на 1 000 слов`}
          />
          <Row
            label="Абстракции"
            value={
              <span className="inline-flex flex-wrap gap-1">
                <span className={SEVERITY_TONE[model.style.budgets.abstractSensory]}>
                  сенсорная — {SEVERITY_WORD[model.style.budgets.abstractSensory]}
                </span>
                <span className={SEVERITY_TONE[model.style.budgets.appositiveTriad]}>
                  · триада — {SEVERITY_WORD[model.style.budgets.appositiveTriad]}
                </span>
                <span className={SEVERITY_TONE[model.style.budgets.doubleQualifier]}>
                  · усилитель — {SEVERITY_WORD[model.style.budgets.doubleQualifier]}
                </span>
              </span>
            }
          />
          {model.style.lexiconBan.length > 0 ? (
            <Row label="Запрещённая лексика" value={model.style.lexiconBan.join(', ')} />
          ) : null}
          {model.style.antiPatterns.length > 0 ? (
            <Row label="Антипаттерны жанра" value={model.style.antiPatterns.join(', ')} />
          ) : null}
        </Section>

        <Section
          title="Контракт главы"
          hint="Что эта глава обязана оставить открытым и чем ей разрешено закончиться."
          testId="why-this-text-contract"
          when={hasChapter}
        >
          <Row
            label="Не закрывать"
            value={model.contract.mustNotResolve.join(', ') || 'запретов нет'}
          />
          <Row label="Можно закрыть" value={model.contract.mayResolve.join(', ') || '—'} />
          <Row label="Финал главы" value={model.contract.endsWith} />
        </Section>

        <Section
          title="Финал книги"
          hint="Расстояние до цели и незакрытые линии: писатель видит границу, а не угадывает."
          testId="why-this-text-finale"
        >
          <Row
            label="Главы"
            value={
              model.finale.reached
                ? `${model.finale.written} из ${model.finale.target} — финал достигнут`
                : `${model.finale.written} из ${model.finale.target}, осталось ${model.finale.remaining}`
            }
          />
          <Row label="Открытых линий" value={String(model.finale.openLines)} />
          <Row label="Режим" value={model.finale.mode} />
          {model.scenePlan ? (
            <Row
              label="Сцена"
              value={`цель: ${model.scenePlan.goal}; препятствие: ${model.scenePlan.obstacle}; поворот: ${model.scenePlan.turn}; цена: ${model.scenePlan.cost}`}
            />
          ) : null}
        </Section>

        <Section
          title="Блоки промпта"
          hint="Что реально добавлено к системному промпту этой главы."
          testId="why-this-text-blocks"
          when={hasChapter}
        >
          {model.blocks.map(block => (
            <BlockRow key={block.id} block={block} />
          ))}
        </Section>

        <Section
          title="Модели этапов"
          hint="Заявленный режим и фактический канал: «авто» — это не отдельный провайдер."
          testId="why-this-text-stages"
        >
          {model.stages.length === 0 ? (
            <p className="text-2xs text-muted-foreground">В книге нет включённых этапов.</p>
          ) : (
            model.stages.map(stage => <StageRow key={stage.id} stage={stage} />)
          )}
        </Section>

        <Section
          title="Последний прогон"
          hint="Провенанс: кто и чем писал текст, каким был промпт и стиль на старте."
          testId="why-this-text-run"
          when={hasChapter}
        >
          {model.lastRun.length === 0 ? (
            <p className="text-2xs text-muted-foreground">
              Провенанса нет: текст написан вручную или прогон не завершён.
            </p>
          ) : (
            model.lastRun.map((run, index) => (
              <div
                key={`${run.agentId}:${index}`}
                className="rounded-xl border border-border/70 p-2.5 text-2xs"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-200">
                    {run.agentName}
                  </span>
                  <Chip>{run.kind}</Chip>
                  <Chip>{CHANNEL_WORD[run.channel] || run.channel}</Chip>
                  <Chip>промпт v{run.promptVersion}</Chip>
                </div>
                <p className="mt-1 leading-snug text-muted-foreground">
                  {run.provider} / {run.model} · {formatAbsoluteDateTime(run.finishedAt)}
                </p>
              </div>
            ))
          )}
          {model.revision ? (
            <Row
              label="Ревизия"
              value={`${model.revision.before ?? '—'} → ${model.revision.after ?? '—'}, вердикт: ${model.revision.verdict}`}
            />
          ) : null}
          {!model.style.fingerprint.same ? (
            <p className="rounded-xl border border-warning/40 bg-warning/10 p-2.5 text-2xs leading-snug text-warning">
              Стиль книги изменился после прогона: текст писался в других стилевых условиях.
              Следующая генерация пойдёт уже с новым стилем.
            </p>
          ) : null}
        </Section>

        <Section
          title="Проверки текста"
          hint="Детерминированные проверки: их видит и критик, и сам автор."
          testId="why-this-text-checks"
          when={hasChapter}
        >
          <Row
            label="Плотность"
            value={`сравнений ${model.quality.similesPer1000Words} / 1 000 слов, запаха ${model.quality.smellMarkersPer1000Words} / 1 000 слов`}
          />
          {model.canonIssues.length > 0 ? (
            <div className="space-y-2">
              {model.canonIssues.map((issue, index) => (
                <IssueRow
                  key={`canon:${index}`}
                  issue={issue}
                  label={CANON_ISSUE_LABELS[issue.kind as keyof typeof CANON_ISSUE_LABELS] || issue.kind}
                />
              ))}
            </div>
          ) : (
            <p className="text-2xs text-muted-foreground">Канон: нарушений нет.</p>
          )}
          {model.rejectedWorld.length > 0 ? (
            <div className="space-y-1.5 rounded-xl border border-warning/40 bg-warning/10 p-2.5">
              <p className="text-2xs font-semibold text-warning">
                Мир: {model.rejectedWorld.length} записей не применено
              </p>
              {model.rejectedWorld.map((record, index) => (
                <p key={`rejected:${index}`} className="text-2xs leading-snug text-muted-foreground">
                  {record.name} ({record.category}) — {record.reason}
                </p>
              ))}
            </div>
          ) : null}
          {model.quality.issues.length > 0 ? (
            <div className="space-y-2">
              {model.quality.issues.map((issue, index) => (
                <IssueRow
                  key={`prose:${index}`}
                  issue={issue}
                  label={PROSE_ISSUE_LABELS[issue.kind as keyof typeof PROSE_ISSUE_LABELS] || issue.kind}
                />
              ))}
            </div>
          ) : (
            <p className="text-2xs text-muted-foreground">Прозы: замечаний нет.</p>
          )}
        </Section>
      </div>
    </ModalShell>
  );
};
