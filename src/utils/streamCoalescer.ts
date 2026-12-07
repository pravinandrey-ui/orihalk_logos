/**
 * Коалесцер потока токенов: один колбэк на кадр вместо записи в стор на чанк.
 *
 * Планировщик инжектируется: в браузере — `requestAnimationFrame`, в тестах и в
 * окружениях без rAF — `setTimeout(16)`. `flush()` вызывается на завершении,
 * сбое и `pagehide`, чтобы хвост потока не потерялся.
 */
export interface StreamBatch {
  /** Накопленный текст с начала батча. */
  text: string;
  /** Сколько символов пришло (включая прогресс без текста). */
  chars: number;
  /** Сколько текстовых чанков пришло за батч. */
  chunks: number;
}

type StreamFlush = (batch: StreamBatch) => void;

export type StreamScheduler = (run: () => void) => () => void;

interface StreamCoalescerOptions {
  /** Планировщик кадра; по умолчанию rAF или `setTimeout(16)`. */
  schedule?: StreamScheduler;
}

interface StreamCoalescer {
  /** Текстовый чанк: попадёт и в буфер, и в счётчик символов. */
  push(chunk: string): void;
  /** Только прогресс (JSON-ответ): счётчик символов без текста. */
  addChars(count: number): void;
  /** Немедленный сброс накопленного (финиш, сбой, закрытие вкладки). */
  flush(): void;
  /** Сброс без колбэка (смена запроса). */
  reset(): void;
}

const FALLBACK_FRAME_MS = 16;

function defaultScheduler(run: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(run);
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(run, FALLBACK_FRAME_MS);
  return () => clearTimeout(id);
}

export function createStreamCoalescer(
  onFlush: StreamFlush,
  options: StreamCoalescerOptions = {}
): StreamCoalescer {
  const schedule = options.schedule ?? defaultScheduler;
  let cancel: (() => void) | null = null;
  let text = '';
  let chars = 0;
  let chunks = 0;

  const hasPending = () => text.length > 0 || chars > 0 || chunks > 0;

  function clearScheduled(): void {
    if (cancel) {
      cancel();
      cancel = null;
    }
  }

  function emit(): void {
    if (!hasPending()) return;
    const batch: StreamBatch = { text, chars, chunks };
    text = '';
    chars = 0;
    chunks = 0;
    onFlush(batch);
  }

  function ensureScheduled(): void {
    if (cancel) return;
    cancel = schedule(() => {
      cancel = null;
      emit();
    });
  }

  return {
    push(chunk: string) {
      if (!chunk) return;
      text += chunk;
      chars += chunk.length;
      chunks += 1;
      ensureScheduled();
    },
    addChars(count: number) {
      if (count <= 0) return;
      chars += count;
      ensureScheduled();
    },
    flush() {
      clearScheduled();
      emit();
    },
    reset() {
      clearScheduled();
      text = '';
      chars = 0;
      chunks = 0;
    },
  };
}
