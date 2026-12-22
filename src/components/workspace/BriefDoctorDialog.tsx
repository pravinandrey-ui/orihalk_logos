// icon-allow-file: один смысл «промпт/вопрос» в шапке диалога и на кнопке grill — осознанный повтор глифа
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PROMPT } from '../icons/semantics';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { CopyButton } from '../ui/copy-button';
import type { BriefDoctorGap, BriefDoctorGapKey } from '../../utils/briefDoctor';
import { checkBriefAnswer } from '../../utils/briefDoctor';

interface BriefDoctorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gaps: BriefDoctorGap[];
  /** Ответы по ключам: пустые/пропущенные не применяются. */
  onApply: (answers: Partial<Record<BriefDoctorGapKey, string>>) => void;
  /**
   * Уточнить вопросы моделью (Q14c). Не задан — доступен только
   * детерминированный проход. Ошибка показывает `llmError`, а вопросы остаются
   * прежними: grill — улучшение, а не блокер.
   */
  onRequestLlm?: () => Promise<BriefDoctorGap[]>;
  llmLoading?: boolean;
  llmError?: string | null;
  /** Готовый промпт для внешнего чата. */
  chatPrompt?: string;
  /** Разбор ответа внешнего чата; `null` — ответ не распознан. */
  onParseChat?: (raw: string) => BriefDoctorGap[] | null;
}

/**
 * «Допрос» брифа: один вопрос за раз.
 *
 * Нижний слой — детерминированные вопросы без модели. Верхний (Q14c) —
 * дополнительные уточнения через API или внешний чат; ответы всё равно пишутся
 * теми же метками `BRIEF_SECTIONS`, что разбирает `parseCreativeBrief`.
 */
export const BriefDoctorDialog: React.FC<BriefDoctorDialogProps> = ({
  open,
  onOpenChange,
  gaps,
  onApply,
  onRequestLlm,
  llmLoading = false,
  llmError,
  chatPrompt,
  onParseChat,
}) => {
  const [index, setIndex] = useState(0);
  const [value, setValue] = useState('');
  const [answers, setAnswers] = useState<Partial<Record<BriefDoctorGapKey, string>>>({});
  const [questions, setQuestions] = useState<BriefDoctorGap[]>(gaps);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatValue, setChatValue] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [softNag, setSoftNag] = useState(false);
  // Вопросы читаются в момент открытия: пересчёт `gaps` на каждом рендере
  // мастера не должен затирать ответы автора.
  const gapsRef = useRef(gaps);
  gapsRef.current = gaps;

  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setAnswers({});
    setValue('');
    setQuestions(gapsRef.current);
    setChatOpen(false);
    setChatValue('');
    setChatError(null);
    // Сброс — только при открытии: ответы модели не должны затираться
    // пересчётом `gaps` на каждом рендере мастера.
  }, [open]);

  const current = questions[index];
  const total = questions.length;
  const isLast = index >= total - 1;

  useEffect(() => {
    if (!current) return;
    setValue(answers[current.key] ?? '');
    setSoftNag(false);
  }, [current, answers]);

  const answersWithCurrent = () => {
    const next = { ...answers };
    if (!current) return next;
    if (value.trim()) next[current.key] = value.trim();
    else delete next[current.key];
    return next;
  };

  const goNext = () => {
    if (current && value.trim()) {
      const check = checkBriefAnswer(current.key, value);
      if (!check.accepted && !softNag) {
        setSoftNag(true);
        return;
      }
    }
    const nextAnswers = answersWithCurrent();
    setAnswers(nextAnswers);
    if (isLast) {
      onApply(nextAnswers);
      onOpenChange(false);
      return;
    }
    setIndex(i => i + 1);
  };

  const goPrev = () => {
    // «Назад» тоже сохраняет набранное, а пустое поле удаляет прежний ответ:
    // иначе исправить или стереть ответ было нельзя.
    setAnswers(answersWithCurrent());
    setIndex(i => Math.max(0, i - 1));
  };

  const skip = () => {
    const nextAnswers = answersWithCurrent();
    setAnswers(nextAnswers);
    if (isLast) {
      onApply(nextAnswers);
      onOpenChange(false);
      return;
    }
    setIndex(i => i + 1);
  };

  const askModel = () => {
    if (!onRequestLlm) return;
    void (async () => {
      try {
        const next = await onRequestLlm();
        setQuestions(next);
        setIndex(0);
      } catch {
        // Ошибку показывает родитель через `llmError`; вопросы не меняем.
      }
    })();
  };

  const parseChat = () => {
    if (!onParseChat) return;
    const next = onParseChat(chatValue);
    if (!next) {
      setChatError('Не удалось разобрать ответ чата: нужен JSON с полем questions.');
      return;
    }
    setChatError(null);
    setQuestions(next);
    setIndex(0);
    setChatOpen(false);
    setChatValue('');
  };

  const progress = useMemo(
    () => `${Math.min(index + 1, total)} из ${total}`,
    [index, total]
  );
  const answerCheck =
    current && value.trim() ? checkBriefAnswer(current.key, value) : null;

  if (!current) return null;

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<PROMPT className="h-5 w-5" />}
      title="Допросить замысел"
      description={`Красная зона входа · ${progress}`}
      testId="brief-doctor-dialog"
    >
      <div className="space-y-3">
        <div className="rounded-2xl border border-warning/25 bg-warning/10 p-3.5 text-xs leading-relaxed text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
          <div className="text-2xs font-bold uppercase tracking-wider">{current.label}</div>
          <p className="mt-1 text-sm font-semibold">{current.question}</p>
          <p className="mt-1 text-2xs opacity-80">{current.why}</p>
        </div>

        <Textarea
          value={value}
          onChange={event => setValue(event.target.value)}
          rows={5}
          data-testid="brief-doctor-answer"
          placeholder="Ответьте конкретно: правило, потеря, игроки, цена…"
          className="resize-y rounded-2xl text-xs leading-relaxed"
        />

        {softNag && answerCheck && !answerCheck.accepted && (
          <p
            data-testid="brief-doctor-soft-nag"
            className="rounded-xl bg-warning/10 px-2.5 py-1.5 text-2xs leading-snug text-warning dark:bg-warning/15"
          >
            {answerCheck.missing} Нажмите «Дальше» ещё раз, чтобы сохранить как есть.
          </p>
        )}

        {llmError && (
          <p
            data-testid="brief-doctor-llm-error"
            className="rounded-xl bg-warning/10 px-2.5 py-1.5 text-2xs leading-snug text-warning dark:bg-warning/15"
          >
            {llmError}
          </p>
        )}

        {(onRequestLlm || chatPrompt || onParseChat) && (
          <div className="space-y-2 rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/40">
            <div className="flex flex-wrap items-center gap-1.5">
              {onRequestLlm && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={askModel}
                  disabled={llmLoading}
                  data-testid="brief-doctor-llm"
                  className="gap-1.5 rounded-xl text-xs"
                >
                  <PROMPT className="h-3.5 w-3.5" />
                  {llmLoading ? 'Спрашиваю модель…' : 'Уточнить у модели'}
                </Button>
              )}
              {chatPrompt && (
                <CopyButton
                  text={chatPrompt}
                  label="Промпт для чата"
                  testId="brief-doctor-chat-copy"
                  className="h-8 rounded-xl text-xs"
                />
              )}
              {onParseChat && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setChatOpen(open => !open)}
                  data-testid="brief-doctor-chat-toggle"
                  className="rounded-xl text-xs"
                >
                  {chatOpen ? 'Скрыть ответ чата' : 'Вставить ответ чата'}
                </Button>
              )}
            </div>
            {chatOpen && onParseChat && (
              <div className="space-y-1.5">
                <Textarea
                  value={chatValue}
                  onChange={event => setChatValue(event.target.value)}
                  rows={4}
                  data-testid="brief-doctor-chat-answer"
                  placeholder='Вставьте JSON: {"questions":[{"field":"cost","question":"…","why":"…"}]}'
                  className="resize-y rounded-xl text-2xs leading-relaxed"
                />
                {chatError && (
                  <p className="text-2xs leading-snug text-warning dark:text-warning">
                    {chatError}
                  </p>
                )}
                <Button
                  size="sm"
                  onClick={parseChat}
                  disabled={!chatValue.trim()}
                  data-testid="brief-doctor-chat-parse"
                  className="rounded-xl text-xs"
                >
                  Разобрать ответ
                </Button>
              </div>
            )}
            <p className="text-2xs leading-snug text-muted-foreground">
              Модель не отвечает за автора: она только уточняет вопрос. Ответы всё равно
              вписываются в бриф и остаются вашими.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={goPrev}
            disabled={index === 0}
            className="gap-1.5 rounded-xl text-xs"
          >
            Назад
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={skip}
              data-testid="brief-doctor-skip"
              className="gap-1.5 rounded-xl text-xs"
            >
              Пропустить
            </Button>
            <Button
              size="sm"
              onClick={goNext}
              data-testid="brief-doctor-next"
              className="gap-1.5 rounded-xl text-xs font-semibold"
            >
              {isLast ? 'Применить' : 'Дальше'}
            </Button>
          </div>
        </div>
        <p className="text-2xs text-muted-foreground">
          Создание не блокируется: ответы добавляются в бриф теми же метками, что он уже
          понимает.
        </p>
      </div>
    </ModalShell>
  );
};
