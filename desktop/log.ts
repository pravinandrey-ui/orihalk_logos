/**
 * Журнал нативной оболочки.
 *
 * Пишем в `app.getPath('logs')/desktop.log`: ошибки загрузки окон чата и
 * Qwen-канала иначе видны только в консоли запуска, а пользователь присылает
 * «ничего не происходит» без деталей.
 */
import { app } from 'electron';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export function logLine(message: string): void {
  try {
    const logsDir = app.getPath('logs');
    mkdirSync(logsDir, { recursive: true });
    appendFileSync(path.join(logsDir, 'desktop.log'), `[${new Date().toISOString()}] ${message}\n`, 'utf8');
  } catch {
    /* журнал — удобство, а не условие запуска */
  }
}
