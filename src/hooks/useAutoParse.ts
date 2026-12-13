/**
 * Автоматический разбор ответа модели.
 *
 * Правило одно на все места, где автор вставляет ответ внешнего чата: **первый
 * разбор — автоматический, повторный — по кнопке**. Вставка разбирается сразу,
 * набор — с паузой после остановки, пустой текст разбор отменяет.
 *
 * Один текст — один разбор: вставка приходит двумя путями (событие `paste` и
 * пауза набора через 500 мс), и без памяти о разобранном подпись «Распознано N
 * из M» мигала дважды. Таймер вставки снимается и в cleanup эффекта, и на
 * размонтировании: иначе разбор «догонял» уже закрытый диалог.
 *
 * Хук не знает, что именно разбирается (идея, бриф, структура, промпты): он
 * держит только ритм и признак «уже разобрано», а разбор приходит функцией.
 * Поэтому один и тот же контракт работает и в диалоге идеи, и в карточке брифа,
 * и в канале служебного агента — и подпись кнопки везде честная.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** Пауза после остановки набора, прежде чем разбирать текст. */
const AUTO_PARSE_DELAY_MS = 500;

interface UseAutoParseOptions<T> {
  /** Текст ответа из чата (управляемое поле). */
  text: string;
  /** Разбор текста: вызывается и по вставке, и по кнопке. */
  parse: (text: string) => T;
  /** Готовый результат разбора. */
  onParsed: (value: T) => void;
  /** Пауза после набора; по умолчанию 500 мс. */
  delayMs?: number;
}

interface AutoParseState {
  /** Текст уже разобран — кнопка называется «Разобрать заново». */
  parsed: boolean;
  /** Идёт пауза после набора: правку можно применить, не дожидаясь её. */
  pending: boolean;
  /** Разобрать сейчас, не дожидаясь паузы (кнопка) — в том числе повторно. */
  parseNow: () => void;
  /** Обработчик `onPaste` поля: разбор сразу после вставки. */
  handlePaste: () => void;
}

export function useAutoParse<T>({
  text,
  parse,
  onParsed,
  delayMs = AUTO_PARSE_DELAY_MS,
}: UseAutoParseOptions<T>): AutoParseState {
  const [parsed, setParsed] = useState(false);
  const [pending, setPending] = useState(false);

  // Свежие текст, разбор и приёмник результата: таймер паузы не должен
  // перезапускаться от смены идентичности колбэков на каждый рендер.
  const textRef = useRef(text);
  textRef.current = text;
  const parseRef = useRef(parse);
  parseRef.current = parse;
  const onParsedRef = useRef(onParsed);
  onParsedRef.current = onParsed;

  /** Текст, который уже разобран: повторный разбор того же текста не нужен. */
  const lastParsedRef = useRef<string | null>(null);
  /** Таймер вставки: живёт вне эффектов, поэтому снимается отдельно. */
  const pasteTimerRef = useRef<number | null>(null);

  const run = useCallback((force = false) => {
    const value = textRef.current;
    if (!value.trim()) {
      lastParsedRef.current = null;
      setParsed(false);
      setPending(false);
      return;
    }
    if (!force && lastParsedRef.current === value) {
      // Тот же текст уже разобран: вставка (0 мс) и пауза набора (500 мс) давали
      // второй разбор одного и того же — подпись мигала, работа шла дважды.
      setParsed(true);
      setPending(false);
      return;
    }
    lastParsedRef.current = value;
    onParsedRef.current(parseRef.current(value));
    setParsed(true);
    setPending(false);
  }, []);

  // Набор текста: разбор с паузой после остановки.
  useEffect(() => {
    if (!text.trim()) {
      setParsed(false);
      setPending(false);
      return;
    }
    setPending(true);
    const timer = window.setTimeout(() => run(), delayMs);
    return () => window.clearTimeout(timer);
  }, [text, delayMs, run]);

  // Вставка: содержимое поля обновляется уже после события `paste`, поэтому
  // разбор уходит в следующий тик — с новым текстом и без паузы.
  const handlePaste = useCallback(() => {
    if (pasteTimerRef.current !== null) window.clearTimeout(pasteTimerRef.current);
    pasteTimerRef.current = window.setTimeout(() => {
      pasteTimerRef.current = null;
      run();
    }, 0);
  }, [run]);

  // Диалог закрыли в момент вставки — разбор не должен догонять размонтированный
  // компонент.
  useEffect(
    () => () => {
      if (pasteTimerRef.current !== null) {
        window.clearTimeout(pasteTimerRef.current);
        pasteTimerRef.current = null;
      }
    },
    []
  );

  // Кнопка «Разобрать заново» — единственный вход для повторного разбора.
  const parseNow = useCallback(() => run(true), [run]);

  return { parsed, pending, parseNow, handlePaste };
}
