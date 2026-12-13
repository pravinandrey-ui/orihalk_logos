import React from 'react';
import type { AuthorStyleProfile } from '../../../data/schemas';
import { GenreGroups, StyleOperatorFields } from '../../style/StyleOperatorTable';
import { effectiveQuoteSource, quoteFieldLabel } from '../../style/styleOperators';
import { DetailChips, DetailField, DetailFields, DetailQuoteField } from '../../ui/detailFields';

/**
 * Панель стиля — **единственный** сборщик манеры записи.
 *
 * Порядок «как пишет → факты о записи»: жанровые группы (чипы), затем **один**
 * список пар «метка → значение» — операторы, «Произведения», «Избегать», образец.
 * Раньше операторы печатались дважды — списком в `DetailFields` и таблицей под
 * ним, — потому что `StyleOperatorTable` признали каноном позже, а старые строки
 * не сняли. Затем операторная таблица осталась рамкой с зеброй рядом с чипами:
 * два языка в одной области. Теперь `dl` один, и он же продолжает чипы.
 *
 * Один компонент в четырёх местах закрывает причину, а не следствие: «Манеры»
 * Библиотеки, выбор манеры книги, предпросмотр импорта и панель цели импорта.
 *
 * «Основной» печатает `GenreGroups`, поэтому отдельного поля или бейджа жанра
 * рядом с именем нет — это был бы второй раз тот же факт.
 */
export const StyleProfileView: React.FC<{
  profile: AuthorStyleProfile;
  /** Узкая панель импорта: до трёх значений в группе жанра. */
  compactGenres?: boolean;
}> = ({ profile, compactGenres }) => (
  <div className="space-y-2.5">
    <GenreGroups profile={profile} compact={compactGenres} />

    <DetailFields>
      <StyleOperatorFields profile={profile} />
      {profile.notable_works.length > 0 && (
        <DetailField label="Произведения">
          <DetailChips items={profile.notable_works} />
        </DetailField>
      )}
      <DetailField label="Избегать">
        <DetailChips items={profile.style.antiPatterns} />
      </DetailField>
      <DetailQuoteField
        label={quoteFieldLabel(effectiveQuoteSource(profile))}
        quote={profile.style.sampleQuote}
      />
    </DetailFields>
  </div>
);
