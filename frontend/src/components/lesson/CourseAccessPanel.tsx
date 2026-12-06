import { coursesApi } from '@/api/courses.api';
import { AccessGrantPanel } from './AccessGrantPanel';

/**
 * Special permission for a whole course: students outside the course's group
 * who get every lesson in it, including ones added later.
 */
export function CourseAccessPanel({ courseId }: { courseId: string }) {
  return (
    <AccessGrantPanel
      scopeId={courseId}
      api={coursesApi}
      queryKey="course-access"
      title="הרשאה מיוחדת לקורס"
      description="מתן גישה לכל הקורס לתלמידה, לקבוצה שלמה, או לרשימת מיילים מקובץ - שאינן בקבוצה של הקורס, למשל תלמידה פרטית. לגישה לשיעור בודד בלבד יש לשייך מתוך דף השיעור."
    />
  );
}
