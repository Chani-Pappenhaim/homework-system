import { MarkdownRenderer } from '@/components/ui/markdown-renderer';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Pencil, Sparkles, Users } from 'lucide-react';
import useAuthStore from '@/store/authStore';
import { groupsApi } from '@/api/groups.api';
import { coursesApi } from '@/api/courses.api';
import { gradesApi } from '@/api/grades.api';
import { aiUsageApi } from '@/api/aiUsage.api';
import { studentsApi } from '@/api/students.api';
import { formatUsd } from '@/lib/currency';
import { Tape, StatusPill, type PillVariant } from '@/components/decor';
import { cn, formatDate } from '@/lib/utils';
import { submissionPath } from '@/components/lesson/LessonRoute';
import { useQueryParam } from '@/hooks/useQueryParam';
import { unwrap } from '@/lib/api-utils';
import type { ReportRow } from '@/types';

// How often the dashboard refreshes the count of students online.
const ONLINE_REFRESH_MS = 60_000;
// Review-queue rows added by each click on "show more".
const QUEUE_PAGE_SIZE = 8;

function relTime(iso?: string): string {
  if (!iso) return '-';
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'עכשיו';
  if (m < 60) return m === 1 ? 'לפני דקה' : `לפני ${m} דקות`;
  const h = Math.floor(m / 60);
  if (h < 24) return h === 1 ? 'לפני שעה' : h === 2 ? 'לפני שעתיים' : `לפני ${h} שעות`;
  const d = Math.floor(h / 24);
  if (d < 7) return d === 1 ? 'אתמול' : d === 2 ? 'לפני יומיים' : `לפני ${d} ימים`;
  return formatDate(iso);
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'בוקר טוב' : h < 18 ? 'צהריים טובים' : 'ערב טוב';
}

function rowStatus(r: ReportRow): { variant: PillVariant; label: string } {
  if (r.contentScore != null) return { variant: 'approved', label: 'אושר' };
  if (r.aiReviewed) return { variant: 'ai', label: 'נבדק AI' };
  return { variant: 'pending', label: 'ממתין' };
}

export default function TeacherHomePage() {
  const user = useAuthStore((s) => s.user);
  const [search] = useQueryParam('q');
  const navigate = useNavigate();
  // How many review-queue rows are shown; each click on "show more" adds another page.
  const [shownCount, setShownCount] = useState(QUEUE_PAGE_SIZE);

  const { data: groupsData } = useQuery({ queryKey: ['groups'], queryFn: () => groupsApi.list() });
  const { data: coursesData } = useQuery({ queryKey: ['courses'], queryFn: () => coursesApi.list() });
  const { data: pendingData } = useQuery({ queryKey: ['pending'], queryFn: () => gradesApi.pending() });
  const { data: aiUsageData } = useQuery({ queryKey: ['ai-usage-summary'], queryFn: () => aiUsageApi.summary() });
  const { data: reportData, isLoading: reportLoading } = useQuery({ queryKey: ['report', {}], queryFn: () => gradesApi.report() });
  const { data: onlineData } = useQuery({
    queryKey: ['students-online'],
    queryFn: () => studentsApi.online(),
    refetchInterval: ONLINE_REFRESH_MS,
  });

  const groups = unwrap(groupsData)?.groups ?? [];
  const courses = unwrap(coursesData)?.courses ?? [];
  const pending = unwrap(pendingData)?.count ?? 0;
  const aiCost = unwrap(aiUsageData)?.totalCostUsd;
  const report: ReportRow[] = unwrap(reportData)?.report ?? [];
  const online = unwrap(onlineData);

  const q = search.trim().toLowerCase();
  // The review queue only holds submissions waiting for a grade, so a student
  // with nothing to grade (e.g. who has not submitted yet) is looked up in the
  // student directory itself.
  const { data: studentsData, isFetching: studentsLoading } = useQuery({
    queryKey: ['students-search', search.trim()],
    queryFn: () => studentsApi.search(search.trim()),
    enabled: q.length >= 2,
    staleTime: 30_000,
  });
  const studentMatches = q.length >= 2 ? unwrap(studentsData)?.students ?? [] : [];
  const matches = (r: ReportRow) =>
    !q || [r.studentName, r.courseName, r.assignmentTitle, r.groupName].some((f) => f?.toLowerCase().includes(q));

  // Feedback alone also counts as checked, matching the pending count from the server.
  const queue = report.filter((r) => (r.awaitingReview ?? (r.contentScore == null && !r.feedback)) && matches(r));
  const graded = report.filter((r) => r.contentScore != null);
  const latestFeedback = report.find((r) => r.feedback);
  const visible = queue.slice(0, shownCount);
  const avg = graded.length
    ? (graded.reduce((s, r) => s + (r.contentScore ?? 0), 0) / graded.length).toFixed(1)
    : '-';

  const dateMeta = new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  // Fallback name is a pun: "שלום" doubles as both the greeting word and a surname.
  const firstName = (user?.name ?? 'עדי שלום').split(' ')[0];

  const kpis = [
    { value: groups.length, label: 'קבוצות', accent: 'indigo' as const, to: '/teacher/groups' },
    { value: courses.length, label: 'קורסים', accent: 'clay' as const, to: '/teacher/courses' },
    { value: pending, label: 'ממתינות לבדיקה', accent: 'coral' as const, to: '/teacher/reports' },
    {
      value: online?.count ?? '-',
      label: 'מחוברות עכשיו',
      accent: 'sage' as const,
      to: '/teacher/students',
      title: online ? `תלמידות שהיו פעילות ב-${online.windowMinutes} הדקות האחרונות${online.students.length ? `: ${online.students.map((s) => s.name).join(', ')}` : ''}` : undefined,
    },
    { value: aiCost != null ? <span dir="ltr">{formatUsd(aiCost)}</span> : '-', label: 'עלות AI', accent: 'sage' as const, to: '/teacher/ai-usage' },
  ];

  return (
    <div className="space-y-5" dir="rtl">
      {/* Greeting sheet */}
      <section className="sheet relative p-5">
        <Tape color="indigo" rotate={2.5} className="-top-2.5 left-8 w-20" />
        <div className="label mb-1">{greeting()} · {dateMeta} · {pending > 0 ? `${pending} הגשות ממתינות` : 'אין ממתינות'}</div>
        <h1 className="font-display text-2xl font-bold text-ink">שלום, {firstName}!</h1>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
          {kpis.map((k) => (
            <button key={k.label} onClick={() => navigate(k.to)} title={'title' in k ? k.title : undefined} className="text-right">
              <div className="label mb-1">{k.label}</div>
              <div className={cn('font-display text-2xl font-bold tabular', `text-${k.accent}`)}>{k.value}</div>
            </button>
          ))}
        </div>
      </section>

      {q.length >= 2 && (
        <section className="sheet" aria-label="תלמידות שנמצאו">
          <div className="flex items-center gap-2 border-b border-rule px-4 py-3">
            <Users size={15} className="text-indigo" />
            <h2 className="font-display text-base font-bold">תלמידות</h2>
            <span className="label mr-auto">{studentMatches.length} תוצאות</span>
          </div>
          <div className="bg-margin">
            {studentMatches.length === 0 ? (
              <div className="py-6 text-center text-sm text-ink-soft">
                {studentsLoading ? 'מחפש…' : `לא נמצאה תלמידה בשם או במייל "${search.trim()}"`}
              </div>
            ) : (
              studentMatches.map((s) => (
                <button
                  key={s.id}
                  onClick={() => navigate(`/teacher/students/${s.id}`)}
                  className="flex w-full items-center gap-3 border-b border-rule/60 px-4 py-2.5 text-right transition-colors hover:bg-butter/10"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-indigo/12 text-xs font-semibold text-indigo">
                    {s.name?.[0] ?? '?'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-ink">{s.name}</div>
                    <div className="truncate text-[11px] text-ink-soft">
                      <span dir="ltr">{s.email}</span>{s.groupNames.length > 0 && ` · ${s.groupNames.join(', ')}`}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>
      )}

      <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-5', latestFeedback && 'lg:grid-cols-[2fr_1fr] lg:items-start')}>
        {/* Review queue */}
        <section className="sheet min-w-0">
          <div className="flex items-center gap-2 border-b border-rule px-4 py-3">
            <Pencil size={15} className="text-clay" />
            <h2 className="font-display text-base font-bold">יומן בדיקה</h2>
            <span className="label mr-auto">{queue.length} ממתינות</span>
          </div>

          <div className="bg-margin">
            {reportLoading ? (
              <div className="py-12 text-center text-sm text-ink-soft">טוען…</div>
            ) : queue.length === 0 ? (
              <div className="py-12 text-center text-sm text-ink-soft">
                {search ? `אין תוצאות ל"${search}"` : 'התור ריק - כל הכבוד'}
              </div>
            ) : (
              visible.map((r) => {
                const st = rowStatus(r);
                return (
                  <div
                    key={r.submissionId}
                    className="flex items-center gap-3 border-b border-rule/60 px-4 py-2.5 pr-12 transition-colors hover:bg-butter/10"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-indigo/12 text-xs font-semibold text-indigo">
                      {r.studentName?.[0] ?? '?'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-ink">{r.studentName}</div>
                      <div className="truncate text-[11px] text-ink-soft">{r.courseName} · {r.assignmentTitle}</div>
                    </div>
                    {r.isLate && <span className="hidden text-[10px] font-semibold text-coral sm:inline">איחור</span>}
                    <StatusPill variant={st.variant} className="hidden sm:inline-flex">{st.label}</StatusPill>
                    <span className="hidden w-24 whitespace-nowrap text-left text-[11px] text-ink-soft md:inline">{relTime(r.submittedAt)}</span>
                    {r.submissionScore != null && (
                      <span className="w-8 text-left font-display text-base font-bold tabular text-clay">{r.submissionScore}</span>
                    )}
                    <button
                      onClick={() => navigate(submissionPath(r.lessonId, r.assignmentId, r.submissionId))}
                      className="rounded-input border border-rule px-2.5 py-1 text-xs font-semibold text-ink transition-colors hover:bg-ground"
                    >
                      סקירה
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {queue.length > QUEUE_PAGE_SIZE && (
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="label">{visible.length}/{queue.length}</span>
              <div className="flex items-center gap-4">
                {shownCount > QUEUE_PAGE_SIZE && (
                  <button onClick={() => setShownCount(QUEUE_PAGE_SIZE)} className="text-sm font-semibold text-ink-soft hover:underline">
                    הצג פחות
                  </button>
                )}
                {shownCount < queue.length && (
                  <button onClick={() => setShownCount((n) => n + QUEUE_PAGE_SIZE)} className="text-sm font-semibold text-clay hover:underline">
                    הצג עוד
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Last feedback */}
        {latestFeedback && (
          <section className="sheet relative max-h-96 overflow-y-auto p-5">
            <div className="label mb-1 flex items-center gap-1.5"><Sparkles size={13} className="text-clay" /> משוב אחרון · {latestFeedback.assignmentTitle}</div>
            <MarkdownRenderer content={latestFeedback.feedback ?? ""} keepLineBreaks className="text-sm leading-relaxed text-ink" />
            <div className="mt-2 text-xs text-ink-soft">ממוצע השבוע: <span className="font-semibold text-clay tabular">{avg}</span></div>
          </section>
        )}
      </div>
    </div>
  );
}
