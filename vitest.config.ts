import { defineConfig } from 'vitest/config';
import path from 'path';

const BASE_SETUP = './src/test/setup.ts';
const STATEFUL_SETUP = './src/test/setupStateful.ts';

/**
 * Файлы, которым нужен сброс состояния (сторы, хранилище, миграции,
 * компоненты с хуками). Один список на два места — `exclude` проекта `unit` и
 * `include` проекта `unit-stateful`: так наборы не пересекаются, и ни один файл
 * не запускается дважды (и не пропадает из прогона).
 */
const STATEFUL_PATTERNS = [
  // Провенанс прогона пишется в реальный стор (`useBookStore`), поэтому тест
  // живёт в последовательном проекте, а не в изолированном `unit`.
  'src/utils/__tests__/runTelemetry.test.ts',
  'src/stores/__tests__/**/*.test.ts',
  'src/utils/__tests__/storageMigrations.test.ts',
  'src/utils/__tests__/workspaceTransfer.test.ts',
  'src/utils/__tests__/storage/**/*.test.ts',
  // Хуки прогона читают и пишут книгу настоящим стором: без сброса состояния
  // «свежая книга» в одном кейсе была бы книгой предыдущего.
  'src/hooks/__tests__/continuousRevisionStage.test.ts',
  'src/components/**/__tests__/**/*.test.ts',
  'src/components/**/__tests__/**/*.test.tsx',
];

/**
 * Общие настройки обоих проектов. Держим их здесь, а не надеемся на
 * наследование корня: «почему у одного проекта окружение другое» — вопрос,
 * на который конфиг обязан отвечать сам.
 *
 * `restoreMocks`/`clearMocks` — часть той же гигиены, что `src/test/setup.ts`:
 * шпионы не должны жить дольше кейса.
 */
const SHARED = {
  environment: 'node' as const,
  globals: true,
  restoreMocks: true,
  clearMocks: true,
};

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    // Две группы вместо одного setupFiles: сброс сторов импортирует граф всего
    // приложения, и чистым парсерам (большинству файлов) он не нужен.
    projects: [
      {
        test: {
          name: 'unit',
          ...SHARED,
          include: [
            'src/**/__tests__/**/*.test.ts',
            'src/**/__tests__/**/*.test.tsx',
            'server/**/*.test.ts',
            'desktop/**/*.test.ts',
            'launcher/**/*.test.ts',
          ],
          exclude: STATEFUL_PATTERNS,
          setupFiles: [BASE_SETUP],
        },
      },
      {
        test: {
          name: 'unit-stateful',
          ...SHARED,
          include: STATEFUL_PATTERNS,
          setupFiles: [BASE_SETUP, STATEFUL_SETUP],
        },
      },
    ],
  },
});
