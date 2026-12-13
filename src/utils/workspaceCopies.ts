/**
 * Копия **всего** пространства в папке автора.
 *
 * Зеркало рукописи (`storage/mirrorWriter`) пишет по файлу на книгу: это спасает
 * текст, но не промпты, пайплайны, Библиотеку и настройки. Здесь другой
 * артефакт — тот же конверт, что у ручной выгрузки (`exportWorkspaceJson`),
 * только лёгший в подпапку «Пространство» выбранной папки. Импортируется он
 * штатным «Импортом»: особых правил чтения нет.
 *
 * Имя файла — дата, поэтому повторная запись в тот же день перезаписывает свою
 * же копию, а не плодит десятки: место предсказуемо, а восстановить можно любой
 * из семи последних дней (`WORKSPACE_COPIES_KEEP`).
 */
import type { MirrorDirHandle } from './storage/mirrorTypes';
import { writeFileAtomic } from './storage/mirrorWriter';

/** Подпапка в папке автора: рядом с файлами книг, но отдельным каталогом. */
export const WORKSPACE_COPIES_DIR = 'Пространство';

/** Сколько суточных копий держим: неделя — горизонт «заметил, что сломалось». */
export const WORKSPACE_COPIES_KEEP = 7;

const COPY_PREFIX = 'пространство-';
const COPY_PATTERN = /^пространство-(\d{4})-(\d{2})-(\d{2})\.json$/;

/** Копия в папке: имя, начало суток и размер (если браузер его отдаёт). */
export interface WorkspaceCopyInfo {
  name: string;
  /** Полночь тех суток, за которые снята копия. */
  at: number;
  bytes: number | null;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Дата в имени файла — локальные сутки, а не UTC: «вчера» автор считает по часам. */
export function dayStamp(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Имя суточной копии: `пространство-2026-11-01.json`. */
export function workspaceCopyName(at: number): string {
  return `${COPY_PREFIX}${dayStamp(at)}.json`;
}

/** Похоже ли имя на суточную копию (посторонние файлы не трогаем). */
export function isWorkspaceCopyName(name: string): boolean {
  return COPY_PATTERN.test(name);
}

/** Начало суток из имени файла; `null` — имя не наше. */
export function workspaceCopyDay(name: string): number | null {
  const match = COPY_PATTERN.exec(name);
  if (!match) return null;
  const at = Date.parse(`${match[1]}-${match[2]}-${match[3]}T00:00:00`);
  return Number.isFinite(at) ? at : null;
}

function openCopiesDir(
  folderRoot: MirrorDirHandle,
  create: boolean
): Promise<MirrorDirHandle> {
  return folderRoot.getDirectoryHandle(WORKSPACE_COPIES_DIR, { create });
}

/** Размер файла: `getFile` есть не во всех сборках, поэтому размер опционален. */
async function readSize(handle: unknown): Promise<number | null> {
  const source = handle as { getFile?: () => Promise<{ size?: number }> };
  if (typeof source.getFile !== 'function') return null;
  try {
    const file = await source.getFile();
    return typeof file.size === 'number' ? file.size : null;
  } catch {
    return null;
  }
}

/** Суточные копии в папке, свежие сверху. Пустой список — копий ещё нет. */
export async function listWorkspaceCopies(
  folderRoot: MirrorDirHandle
): Promise<WorkspaceCopyInfo[]> {
  let dir: MirrorDirHandle;
  try {
    dir = await openCopiesDir(folderRoot, false);
  } catch {
    // Каталога нет — это не ошибка, а «копий пока не было».
    return [];
  }
  if (typeof dir.entries !== 'function') return [];

  const copies: WorkspaceCopyInfo[] = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind !== 'file') continue;
    const at = workspaceCopyDay(name);
    if (at === null) continue;
    copies.push({ name, at, bytes: await readSize(handle) });
  }
  return copies.sort((a, b) => b.at - a.at);
}

/** Прочитать копию как текст. `null` — файла нет или браузер не даёт читать. */
export async function readWorkspaceCopy(
  folderRoot: MirrorDirHandle,
  name: string
): Promise<string | null> {
  if (!isWorkspaceCopyName(name)) return null;
  try {
    const dir = await openCopiesDir(folderRoot, false);
    const handle = (await dir.getFileHandle(name)) as unknown as {
      getFile?: () => Promise<{ text(): Promise<string> }>;
    };
    if (typeof handle.getFile !== 'function') return null;
    const file = await handle.getFile();
    return await file.text();
  } catch {
    return null;
  }
}

/**
 * Записать суточную копию и убрать лишние.
 *
 * Атомарность — из `writeFileAtomic`: оборванная запись не должна оставить
 * половину бэкапа, который потом примут за настоящий.
 */
export async function writeWorkspaceCopy(
  folderRoot: MirrorDirHandle,
  json: string,
  at: number = Date.now()
): Promise<WorkspaceCopyInfo> {
  const dir = await openCopiesDir(folderRoot, true);
  const name = workspaceCopyName(at);
  await writeFileAtomic(dir, name, json);

  const copies = await listWorkspaceCopies(folderRoot);
  for (const stale of copies.slice(WORKSPACE_COPIES_KEEP)) {
    await dir.removeEntry(stale.name, { recursive: false }).catch(() => undefined);
  }

  const kept = copies.find(copy => copy.name === name);
  return kept ?? { name, at: workspaceCopyDay(name) ?? at, bytes: json.length };
}
