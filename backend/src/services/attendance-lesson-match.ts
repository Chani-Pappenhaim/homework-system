/** A lesson that has a date, with its place in the course's lesson order (as the site numbers it). */
export interface DatedLesson {
  id: string;
  topic: string;
  lessonDate: Date;
  /** 1-based position in the course, shown on the site as "שיעור N". */
  number: number;
}

export type LessonPick = { lesson: DatedLesson } | { none: true } | { error: string };

/** Lower-cases and drops punctuation and repeated spaces, so small differences in typing still match. */
export function normalizeText(value: string): string {
  return value.toLowerCase().replace(/["'״׳.,:;!?()\-–_]/g, ' ').replace(/\s+/g, ' ').trim();
}

const LESSON_NUMBER = /^(?:שיעור|מפגש|lesson|#)?\s*(\d{1,3})$/i;

const describe = (lessons: DatedLesson[]) => lessons.map((l) => `"${l.topic}" (שיעור ${l.number})`).join(', ');

/**
 * Chooses which of a day's lessons a row refers to. The row's topic cell may be
 * the lesson's number or its topic (whole or part of it); without a topic only a
 * day with exactly one lesson is unambiguous.
 */
export function pickLesson(lessonsOnDay: DatedLesson[], topic: string | null): LessonPick {
  if (!topic) {
    if (lessonsOnDay.length === 0) return { none: true };
    if (lessonsOnDay.length === 1) return { lesson: lessonsOnDay[0] };
    return {
      error: `יש כמה שיעורים בתאריך הזה - יש למלא את עמודת נושא המפגש (כמו נושא השיעור או מספרו) כדי לקשר לשיעור הנכון: ${describe(lessonsOnDay)}`,
    };
  }

  const number = topic.trim().match(LESSON_NUMBER);
  if (number) {
    const byNumber = lessonsOnDay.find((l) => l.number === Number(number[1]));
    if (byNumber) return { lesson: byNumber };
  }

  const wanted = normalizeText(topic);
  const exact = lessonsOnDay.filter((l) => normalizeText(l.topic) === wanted);
  const matches = exact.length ? exact : lessonsOnDay.filter((l) => {
    const text = normalizeText(l.topic);
    return wanted.length >= 2 && text.length >= 2 && (text.includes(wanted) || wanted.includes(text));
  });
  if (matches.length === 1) return { lesson: matches[0] };
  if (matches.length > 1) {
    return { error: `הנושא "${topic}" מתאים ליותר משיעור אחד בתאריך הזה - יש לכתוב את השם המלא או את מספר השיעור: ${describe(matches)}` };
  }
  return { none: true };
}

/** The message for a topic that names none of the day's lessons that still lack a meeting. */
export function unmatchedTopicError(topic: string, lessonsOnDay: DatedLesson[]): string {
  return `הנושא "${topic}" לא תואם לאף שיעור בתאריך הזה - יש לכתוב את שם השיעור כפי שהוא באתר או את מספרו: ${describe(lessonsOnDay)}`;
}
