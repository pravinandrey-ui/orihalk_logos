/**
 * Компактная запись больших чисел для тесных UI-мест (шапка, сводки).
 *
 * 950 → «950», 1 500 → «1.5K», 313 000 → «313K», 2 400 000 → «2.4M».
 * Единая точка истины: не округляем вручную в каждом компоненте.
 */
const UNITS: Array<{ value: number; suffix: string }> = [
  { value: 1_000_000_000, suffix: 'B' },
  { value: 1_000_000, suffix: 'M' },
  { value: 1_000, suffix: 'K' },
];

export function formatCompactNumber(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);

  for (let i = 0; i < UNITS.length; i += 1) {
    const unit = UNITS[i];
    if (abs < unit.value) continue;

    const scaled = abs / unit.value;
    const rounded = scaled < 10 ? Math.round(scaled * 10) / 10 : Math.round(scaled);

    // Округление может поднять число до следующей единицы (999 999 → «1000K»).
    if (rounded >= 1000 && i > 0) {
      const bigger = UNITS[i - 1];
      const promoted = Math.round((abs / bigger.value) * 10) / 10;
      return `${sign}${promoted}${bigger.suffix}`;
    }

    return `${sign}${rounded}${unit.suffix}`;
  }

  return String(Math.round(n));
}
