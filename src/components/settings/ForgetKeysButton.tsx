import React from 'react';
import { Button } from '../ui/button';
import { confirmForgetKeys } from './forgetKeysAction';

/**
 * «Забыть ключи» — единственное разрушающее действие в блоке ключа настроек API.
 *
 * Подтверждение, текст и `danger: true` живут в `confirmForgetKeys()` — тот же
 * вход, что у строки палитры команд («одно действие — один вход»). Компонент
 * сам читает стор через общий модуль: родителю не нужны ни пропсы, ни
 * обработчик, а `ApiSettingsModal` не растёт от текста подтверждения.
 */
export const ForgetKeysButton: React.FC = () => (
  <Button
    variant="ghost"
    size="sm"
    onClick={() => void confirmForgetKeys()}
    data-testid="api-forget-keys"
    className="h-6 text-2xs rounded-lg text-muted-foreground hover:text-danger shrink-0"
  >
    Забыть ключи
  </Button>
);
