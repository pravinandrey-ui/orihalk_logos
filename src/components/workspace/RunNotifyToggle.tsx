import React, { useEffect, useState } from 'react';
import { Bell, BellOff, Moon } from 'lucide-react';
import { Switch } from '../ui/switch';
import { setRunPref, getRunPrefs } from '../../utils/uiPrefs';
import {
  browserNotifySupported,
  getNotifyPermission,
  requestNotifyPermission,
} from '../../utils/runBrowserNotify';

/**
 * Два тумблера окна прогона: «Уведомлять в фоне» и «Тишина 30 мин».
 *
 * Разрешение спрашивается **здесь и только здесь** — по клику автора. Отказ
 * запоминается браузером навсегда, поэтому тумблер гаснет с пояснением, а
 * второй запрос не делается: повторный `requestPermission` после отказа всё
 * равно молча вернёт `denied`.
 *
 * Нет API (iframe-превью, HTTP) — нет и первого тумблера: показывать кнопку,
 * которая заведомо не работает, хуже, чем не показывать вовсе.
 */

const MUTE_MS = 30 * 60 * 1000;

export const RunNotifyToggle: React.FC<{ className?: string }> = ({ className }) => {
  const [supported, setSupported] = useState(false);
  const [notify, setNotify] = useState(false);
  const [muted, setMuted] = useState(false);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    setSupported(browserNotifySupported());
    const prefs = getRunPrefs();
    setNotify(prefs.notifyWhenHidden);
    setMuted(typeof prefs.muteUntil === 'number' && prefs.muteUntil > Date.now());
    setDenied(getNotifyPermission() === 'denied');
  }, []);

  const toggleNotify = async (next: boolean) => {
    if (!next) {
      setNotify(false);
      setRunPref('notifyWhenHidden', false);
      return;
    }
    const permission = await requestNotifyPermission();
    if (permission === 'granted') {
      setNotify(true);
      setDenied(false);
      setRunPref('notifyWhenHidden', true);
      return;
    }
    // Отказ: тумблер остаётся выключенным, пояснение — рядом, без второго вопроса.
    setNotify(false);
    setDenied(true);
    setRunPref('notifyWhenHidden', false);
  };

  const toggleMute = (next: boolean) => {
    setMuted(next);
    setRunPref('muteUntil', next ? Date.now() + MUTE_MS : null);
  };

  return (
    <div data-testid="run-notify-toggle" className={className}>
      {supported && (
        <label className="flex items-center gap-1.5 text-2xs text-muted-foreground">
          {notify ? (
            <Bell className="h-3 w-3 text-primary" aria-hidden />
          ) : (
            <BellOff className="h-3 w-3" aria-hidden />
          )}
          <Switch
            checked={notify}
            onCheckedChange={value => {
              void toggleNotify(value === true);
            }}
            aria-label="Уведомлять, когда вкладка в фоне"
            data-testid="run-notify-toggle-switch"
          />
          <span className="whitespace-nowrap">Уведомлять в фоне</span>
        </label>
      )}

      <label className="flex items-center gap-1.5 text-2xs text-muted-foreground">
        <Moon className={muted ? 'h-3 w-3 text-primary' : 'h-3 w-3'} aria-hidden />
        <Switch
          checked={muted}
          onCheckedChange={value => toggleMute(value === true)}
          aria-label="Тишина 30 мин"
          data-testid="run-mute-toggle"
        />
        <span className="whitespace-nowrap">Тишина 30 мин</span>
      </label>

      {supported && denied && (
        <p data-testid="run-notify-denied" className="text-2xs leading-snug text-warning">
          Браузер не разрешил уведомления. Разрешение выдаётся в настройках сайта — второй раз
          приложение не спрашивает.
        </p>
      )}
    </div>
  );
};
