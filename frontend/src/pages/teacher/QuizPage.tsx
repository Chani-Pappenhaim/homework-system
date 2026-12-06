import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { lessonsApi } from '@/api/lessons.api';
import { quizzesApi } from '@/api/quizzes.api';
import { QuizEditorSection } from '@/components/teacher/QuizEditorSection';
import QuizDashboard from '@/components/teacher/QuizDashboard';
import { PageHeader } from '@/components/ui/page-header';
import type { QuizResultsDTO } from '@/types';
import { usePageTitle } from '@/hooks/usePageTitle';

/**
 * Standalone page for managing a lesson's quiz: the class-wide results on top,
 * then the question editor, which can be folded away.
 */
export default function TeacherQuizPage() {
  usePageTitle('בוחן');
  const { lessonId } = useParams<{ lessonId: string }>();

  const { data: lessonData, isLoading } = useQuery({
    queryKey: ['lesson', lessonId],
    queryFn: () => lessonsApi.get(lessonId!),
    enabled: Boolean(lessonId),
  });

  // null here just means "no quiz yet" — the panel below handles that case.
  const { data: resultsData } = useQuery({
    queryKey: ['quiz-results', lessonId],
    queryFn: () => quizzesApi.results(lessonId!),
    enabled: Boolean(lessonId),
    retry: false,
  });

  const lesson = lessonData?.data.data.lesson;
  const results = (resultsData?.data as any)?.data as QuizResultsDTO | undefined;

  if (isLoading) return <div className="p-6 text-ink/50">טוען…</div>;
  if (!lesson) return <div className="p-6 text-coral">שיעור לא נמצא</div>;

  return (
    <div className="space-y-5" dir="rtl">
      <PageHeader
        title="חידון השיעור"
        meta={lesson.topic}
        back={`/teacher/lessons/${lessonId}`}
        backLabel="חזרה לשיעור"
      />

      {results && <QuizDashboard data={results} />}

      <QuizEditorSection
        lessonId={lessonId!}
        hasContent={Boolean(lesson.contentMd?.trim())}
        hasFiles={lesson.files.length > 0}
        quizExists={Boolean(lesson.quiz?.exists)}
      />
    </div>
  );
}
