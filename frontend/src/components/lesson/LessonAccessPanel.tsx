import { lessonsApi } from '@/api/lessons.api';
import { AccessGrantPanel } from './AccessGrantPanel';

/** Special permission for a single lesson: lets students outside its group into just this lesson. */
export function LessonAccessPanel({ lessonId }: { lessonId: string }) {
  return (
    <AccessGrantPanel
      scopeId={lessonId}
      api={lessonsApi}
      queryKey="lesson-access"
      title="הרשאה מיוחדת לשיעור"
      description="מתן גישה לשיעור זה בלבד לתלמידה, לקבוצה שלמה, או לרשימת מיילים מקובץ - שאינן בקבוצה הרגילה של הקורס. שאר שיעורי הקורס יישארו נעולים בפניהן."
    />
  );
}
