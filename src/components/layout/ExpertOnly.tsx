import React from 'react';
import { useUiMode } from '../../hooks/useUiMode';

/**
 * «Рендерить только в экспертном режиме».
 *
 * Единственная обёртка для тонкостей, которые не заслуживают собственной ветки
 * в компоненте: сырой JSON прогона, разобранный ответ, технические причины
 * ошибок, статистика API. Правило «что скрыто» живёт в одном месте (здесь и в
 * `expertOnly` у вкладок), а не в десяти условиях по файлам.
 */
export const ExpertOnly: React.FC<{ children: React.ReactNode; fallback?: React.ReactNode }> = ({
  children,
  fallback = null,
}) => {
  const { isExpert } = useUiMode();
  return <>{isExpert ? children : fallback}</>;
};
