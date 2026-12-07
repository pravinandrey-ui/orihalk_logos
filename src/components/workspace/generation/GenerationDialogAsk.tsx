import React from 'react';

/**
 * Зона «Где спрашивать»: три галочки про паузы и вопросы прогона.
 *
 * Раньше они стояли вперемешку с диапазоном и этапами, и вопрос «что из этого
 * запомнится?» оставался без ответа. Область действия подписана чипом у
 * названия (`ScopeTag`), поэтому один блок отвечает и на «что», и на «насколько
 * долго». Дети передаются готовыми: у каждой галочки своя логика сохранения.
 */
export const GenerationDialogAsk: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <section className="space-y-2" aria-labelledby="generation-ask-title">
    <h3
      id="generation-ask-title"
      className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground"
    >
      Где спрашивать
    </h3>
    {children}
  </section>
);
