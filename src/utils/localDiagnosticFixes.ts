/**
 * Готовые решения для диагностики локального сервера.
 *
 * Команды — данные, а не ветки в компоненте: у каждой причины свой короткий
 * список «сделай так», и добавить ещё один сервер можно, не трогая UI. Тексты
 * копируются целиком, поэтому пишутся как есть — без вступлений и «попробуйте».
 */
export type LocalDiagnosticFixId = 'start' | 'cors' | 'base-path' | 'model';

interface LocalFixCommand {
  /** Кому адресовано: «Ollama», «LM Studio», «vLLM». */
  target: string;
  /** Готовая команда или пункт настроек — копируется целиком. */
  command: string;
}

interface LocalDiagnosticFix {
  /** Что сделать, одной строкой. */
  summary: string;
  commands: LocalFixCommand[];
}

export const LOCAL_DIAGNOSTIC_FIXES: Record<LocalDiagnosticFixId, LocalDiagnosticFix> = {
  start: {
    summary: 'Запустите локальный сервер и повторите проверку.',
    commands: [
      { target: 'Ollama', command: 'ollama serve' },
      { target: 'LM Studio', command: 'Developer → Start Server' },
      { target: 'llama.cpp', command: 'llama-server -m модель.gguf --port 8080' },
      { target: 'vLLM', command: 'vllm serve модель --port 8000' },
    ],
  },
  cors: {
    summary: 'Разрешите запросы с адреса приложения — у Ollama это OLLAMA_ORIGINS.',
    commands: [
      { target: 'Ollama (macOS, Linux)', command: 'OLLAMA_ORIGINS="*" ollama serve' },
      {
        target: 'Ollama (служба macOS)',
        command: 'launchctl setenv OLLAMA_ORIGINS "*"',
      },
      { target: 'LM Studio', command: 'Developer → Server → Enable CORS' },
      { target: 'vLLM', command: 'vllm serve модель --allowed-origins "*"' },
    ],
  },
  'base-path': {
    summary: 'Приведите адрес к виду сервера: Ollama — корень, LM Studio и vLLM — с /v1.',
    commands: [
      { target: 'Ollama', command: 'http://localhost:11434' },
      { target: 'LM Studio', command: 'http://localhost:1234/v1' },
      { target: 'vLLM', command: 'http://localhost:8000/v1' },
    ],
  },
  model: {
    summary: 'Проверьте список моделей сервера и загрузите нужную.',
    commands: [
      { target: 'Ollama (список)', command: 'ollama list' },
      { target: 'Ollama (загрузка)', command: 'ollama pull llama3.1' },
      { target: 'LM Studio', command: 'My Models → Download' },
    ],
  },
};
