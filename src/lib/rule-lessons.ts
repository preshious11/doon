// Rule lessons are written as paragraphs, with a line starting "## " for each heading. They join the Learn list like any other lesson.
export type LessonShape = { id: string; title: string; level: string | null; reading_minutes: number | null; body: string; url: string | null; source_name: string | null; sections: { heading: string; body: string }[]; cover_url: string | null; sort_order: number };

export type RuleLessonRow = { rule: string; title: string; body: string; reading_minutes: number };

/** The id a rule's lesson has on the Learn screen. */
export const ruleLessonId = (rule: string) => `rule-${rule}`;

export function ruleLessonRows(rows: readonly RuleLessonRow[]): LessonShape[] {
  return rows.map((row, index) => {
    const sections = row.body.split(/^## /m).filter((part) => part.trim()).map((part) => {
      const [heading, ...rest] = part.split('\n');
      return { heading: heading.trim(), body: rest.join('\n').trim() };
    });
    return {
      id: ruleLessonId(row.rule),
      title: row.title,
      level: null,
      reading_minutes: row.reading_minutes,
      body: sections[0]?.body ?? '',
      url: null,
      source_name: 'Doon',
      sections,
      cover_url: null,
      sort_order: 1000 + index,
    };
  });
}
