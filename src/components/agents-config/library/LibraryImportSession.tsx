import React, { useMemo } from 'react';
import { useLibraryStore } from '../../../stores/useLibraryStore';
import { getEffectiveGenres } from '../../../data/genreCatalogue';
import type { LibraryImportRequest } from '../../../types/libraryImport';
import { LibraryImportWizard } from './LibraryImportWizard';

export interface LibraryImportSessionProps {
  open: boolean;
  request: LibraryImportRequest;
  onOpenChange: (open: boolean) => void;
}

/**
 * Собирает источники для мастера импорта: полный список жанров (справочник +
 * оверлей) и текущие пресеты. Каталога авторов больше нет, поэтому мастеру
 * нужны ровно эти два списка. Сам мастер остаётся «глупым» относительно данных —
 * так его можно тестировать на подготовленных списках.
 */
export const LibraryImportSession: React.FC<LibraryImportSessionProps> = ({
  open,
  request,
  onOpenChange,
}) => {
  const overlay = useLibraryStore(state => state.overlay);

  const allGenres = useMemo(() => getEffectiveGenres(overlay), [overlay]);

  return (
    <LibraryImportWizard
      open={open}
      onOpenChange={onOpenChange}
      request={request}
      allGenres={allGenres}
      presets={overlay.stylePresets}
    />
  );
};
