/**
 * Публичный фасад зеркала рукописи.
 *
 * UI и хуки импортируют одно место — `utils/storage` (через
 * `mirrorIndex`), а не пять внутренних модулей: швы (`support`, `handle`,
 * `writer`, `queue`, `backups`) остаются правом реализации.
 */
export * from './mirrorSupport';
export * from './mirrorHandleStore';
export * from './mirrorWriter';
export * from './mirrorQueue';
export * from './mirrorBackups';
export type {
  FolderChannel,
  MirrorDirHandle,
  MirrorFileHandle,
  MirrorSnapshot,
  MirrorState,
  MirrorWritable,
} from './mirrorTypes';
