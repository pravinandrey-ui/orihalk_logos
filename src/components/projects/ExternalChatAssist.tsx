import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { ExternalChatSelect } from '../external/ExternalChatSelect';
import { ChatPromptBlock } from '../external/ChatPromptBlock';
import { getString, setString } from '../../utils/localStore';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import {
  BRIEF_COMPONENT_LABELS,
  CreativeBrief,
  countRecognizedComponents,
  isBriefComplete,
  parseCreativeBrief,
  unrecognizedBriefTail,
} from '../../types/creativeBrief';
import { BriefFormatHint } from '../workspace/BriefFormatHint';
import type { BriefFillContext } from '../../utils/briefTemplate';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat, isChatLink } from '../../data/externalChats';
import { ExternalLink, MessagesSquare, ClipboardPaste, Eraser } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ExternalChatAssistProps {
  /** Готовый промпт для внешнего чата. Не задан — блок промпта не показывается. */
  prompt?: string;
  className?: string;
  /** Текст ответа из внешнего чата (управляемое поле, живёт в состоянии мастера). */
  value?: string;
  onValueChange?: (value: string) => void;
  /**
   * Колбэк с разобранным замыслом. Вызывается сам: по вставке — сразу, по набору
   * текста — с паузой после остановки. `null` — распознать не удалось, бриф в
   * книгу не уходит.
   */
  onParse?: (brief: CreativeBrief | null) => void;
  /**
   * Контекст книги для копируемого шаблона замысла: в мастере его даёт черновик
   * из состояния шага, поэтому шаблон приезжает под создаваемую книгу.
   */
  briefContext?: BriefFillContext;
}

/** Пауза после остановки набора, прежде чем разбирать текст. */
const PARSE_DEBOUNCE_MS = 500;

/**
 * Проработка замысла: промпт для внешнего чата (по желанию) и поле ответа.
 *
 * Кнопки «Разобрать» больше нет: разбор идёт сам — сразу после вставки и с
 * паузой после набора. Поле не блокируется: пользователь правит текст, пока
 * счётчик показывает, сколько компонентов замысла распознано.
 */
export const ExternalChatAssist: React.FC<ExternalChatAssistProps> = ({
  prompt,
  className,
  value = '',
  onValueChange,
  onParse,
  briefContext,
}) => {
  const [chatId, setChatId] = useState(
    () => getString(STORAGE_KEYS.externalFavoriteChat) || DEFAULT_EXTERNAL_CHAT_ID
  );

  const selectedChat = getExternalChat(chatId);
  const canOpenChat = isChatLink(selectedChat);
  const showPrompt = typeof prompt === 'string' && prompt.length > 0;

  // Свежий текст в ref: разбор после вставки идёт уже с новым значением поля.
  const valueRef = useRef(value);
  valueRef.current = value;
  const onParseRef = useRef(onParse);
  onParseRef.current = onParse;

  /**
   * Разбор текущего текста: бриф применяется только при ≥ 1 компоненте, иначе
   * в книгу уходит `null` (пустой замысел структуру бы не создал).
   */
  const parseNow = useCallback(() => {
    const parsed = parseCreativeBrief(valueRef.current);
    const recognized = countRecognizedComponents(parsed);
    onParseRef.current?.(recognized > 0 ? parsed : null);
  }, []);

  // Набор текста: разбор с паузой после остановки (сразу разборщик не дёргаем).
  useEffect(() => {
    if (!value.trim()) {
      onParseRef.current?.(null);
      return;
    }
    const timer = window.setTimeout(parseNow, PARSE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [value, parseNow]);

  const liveBrief = useMemo(() => parseCreativeBrief(value), [value]);
  const liveCount = countRecognizedComponents(liveBrief);
  // «6 из 7» без указания, чего нет, бесполезно: автор не знает, что дописать.
  const liveMissing = unrecognizedBriefTail(liveBrief);

  const handleChatChange = (id: string) => {
    setChatId(id);
    setString(STORAGE_KEYS.externalFavoriteChat, id);
  };

  /** Вставка — разбор сразу, без паузы. */
  const handlePaste = () => {
    window.setTimeout(parseNow, 0);
  };

  const handleClear = () => {
    onValueChange?.('');
    onParseRef.current?.(null);
  };

  return (
    <div className={`space-y-3 ${className || ''}`} data-testid="brief-chat-assist">
      {showPrompt && (
        <>
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            <MessagesSquare className="h-4 w-4 text-primary" />
            Проработка идеи во внешнем чате
          </div>

          {/* Селект чата по всему реестру + переход в сервис */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-full sm:w-[280px]">
                <ExternalChatSelect
                  value={chatId}
                  onValueChange={handleChatChange}
                  title="Чат для проработки идей"
                  className="h-9 rounded-xl"
                />
              </div>

              {canOpenChat ? (
                <a
                  href={selectedChat.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Открыть чат <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <Button variant="outline" size="sm" disabled className="gap-1.5 rounded-xl text-xs">
                  {selectedChat.name} — только приложение
                </Button>
              )}
            </div>

            <p className="text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
              {selectedChat.name} · владелец: {selectedChat.ownerCountry} · {selectedChat.note}
            </p>
          </div>

          {/* Промпт-заготовка — один вид на все диалоги: шапка со «Скопировать»,
              тело свёрнуто. Он длинный, а нужен редко. */}
          <ChatPromptBlock
            prompt={prompt}
            label="Промпт для внешнего чата"
            testId="brief-chat-prompt"
            promptTestId="brief-chat-prompt-text"
            copyTestId="brief-chat-copy"
          />
        </>
      )}

      {/* Тот же контракт разделов, что ждёт разборщик; шаблон — под черновик. */}
      <BriefFormatHint context={briefContext} />

      <div className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-700 dark:text-zinc-300">
            <ClipboardPaste className="h-3.5 w-3.5 text-primary" /> Ответ модели или ваш замысел
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleClear}
            disabled={!value.trim()}
            className="h-6 gap-1 rounded-lg text-2xs text-muted-foreground hover:text-danger"
          >
            <Eraser className="h-3.5 w-3.5" /> Очистить
          </Button>
        </div>

        <Textarea
          value={value}
          onPaste={handlePaste}
          onChange={e => onValueChange?.(e.target.value)}
          rows={6}
          placeholder="Вставьте ответ модели или напишите замысел по меткам — приложение разберёт его на конфликт, арку, финал, поворотные события, крючки, персонажей и локации."
          className="resize-y rounded-2xl text-2xs leading-relaxed"
        />

        <p
          data-testid="brief-recognized-count"
          aria-live="polite"
          className={cn(
            'text-2xs leading-snug',
            liveCount > 0 ? 'text-success dark:text-success' : 'text-muted-foreground'
          )}
        >
          {/* Цифры — только когда чего-то не хватает: полный замысел не хвалим счётчиком. */}
          {liveCount > 0 && !isBriefComplete(liveBrief)
            ? `Распознано ${liveCount} из ${BRIEF_COMPONENT_LABELS.length}${liveMissing ? ` · ${liveMissing}` : ' · допишите остальные разделы'}`
            : liveCount > 0
              ? 'Замысел распознан — пойдёт в структуру книги.'
              : 'Пока не распознано ни одного компонента — нужны метки разделов замысла (например, «## КОНФЛИКТ»).'}
        </p>
      </div>
    </div>
  );
};
