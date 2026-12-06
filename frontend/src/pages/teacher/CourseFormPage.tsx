import type { CoursePageProps } from '@/components/lesson/LessonRoute';
import { toExternalUrl, cn, groupDisplayName } from '@/lib/utils';
import { useState, useEffect } from 'react';
import { useSyncedForm } from '@/hooks/useSyncedForm';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, GripVertical, EyeOff, Copy, Settings, Link2 } from 'lucide-react';
import { coursesApi } from '@/api/courses.api';
import { groupsApi } from '@/api/groups.api';
import { lessonsApi } from '@/api/lessons.api';
import { Button } from '@/components/ui/button';
import { MarkdownField } from '@/components/ui/markdown-field';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FileUpload } from '@/components/ui/file-upload';
import { PreviewableTypes } from '@/components/ui/previewable-types';
import { FileGallery } from '@/components/ui/file-gallery';
import { BackLink } from '@/components/ui/back-link';
import { LinkExistingFile } from '@/components/teacher/LinkExistingFile';
import { useToast } from '@/components/ui/toast';
import { getApiErrorMessage } from '@/lib/errors';
import { clearedDeadlinesNote } from '@/components/lesson/LessonCopyModal';
import { usePageTitle } from '@/hooks/usePageTitle';
import { useTabParam } from '@/hooks/useTabParam';
import { sortGroups } from '@/lib/sort';

const COURSE_TABS = ['details', 'links'] as const;

export default function CourseFormPage(props: Partial<CoursePageProps>) {
  const params = useParams();
  const id = props.courseId ?? params.id;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const isEdit = Boolean(id);

  const [name, setName] = useState('');
  const [year, setYear] = useState('');
  const [description, setDescription] = useState('');
  const [groupId, setGroupId] = useState('');
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState('');
  const [copyModal, setCopyModal] = useState(false);
  const [copyGroupId, setCopyGroupId] = useState('');
  const [newLink, setNewLink] = useState({ label: '', url: '' });
  const [tab, setTab] = useTabParam(COURSE_TABS, 'details');

  const { data: courseData } = useQuery({
    queryKey: ['course', id],
    queryFn: () => coursesApi.get(id!),
    enabled: isEdit,
  });

  const { data: groupsData } = useQuery({
    queryKey: ['groups'],
    queryFn: () => groupsApi.list(),
  });

  const course = courseData?.data.data.course;
  usePageTitle(isEdit ? 'עריכת קורס' : 'קורס חדש', course?.name);
  const groups = sortGroups(groupsData?.data.data.groups ?? []);

  useSyncedForm(
    course,
    (c) => ({ name: c.name, year: c.year ?? '', description: c.description ?? '', groupId: c.groupId, hidden: c.hidden }),
    { name, year, description, groupId, hidden },
    (v) => { setName(v.name); setYear(v.year); setDescription(v.description); setGroupId(v.groupId); setHidden(v.hidden); },
  );

  // Prefill group when creating a course from a group's view page (?groupId=...)
  useEffect(() => {
    if (!isEdit) {
      const preset = searchParams.get('groupId');
      if (preset) setGroupId(preset);
    }
  }, [isEdit, searchParams]);

  const saveMutation = useMutation({
    mutationFn: () => isEdit
      ? coursesApi.update(id!, { name, year, description, groupId, hidden })
      : coursesApi.create({ name, year, description, groupId, hidden }),
    onSuccess: async (res) => {
      // The course's address comes from its name — wait for the list with the
      // new name, or the page would open at the old address.
      await qc.invalidateQueries({ queryKey: ['courses'] });
      toast.success(isEdit ? 'הקורס נשמר בהצלחה' : 'הקורס נוצר בהצלחה');
      const cid = isEdit ? id! : res.data.data.course.id;
      navigate(`/teacher/courses/${cid}`);
    },
    onError: (e: any) => setError(getApiErrorMessage(e, 'שגיאה בשמירה')),
  });

  const addLinkMutation = useMutation({
    mutationFn: () => coursesApi.addLink(id!, newLink),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['course', id] }); setNewLink({ label: '', url: '' }); toast.success('הקישור נוסף'); },
    onError: (e) => toast.error(getApiErrorMessage(e, 'הוספת הקישור נכשלה')),
  });

  const deleteLinkMutation = useMutation({
    mutationFn: (linkId: string) => coursesApi.deleteLink(id!, linkId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['course', id] }),
  });

  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const uploadFileMutation = useMutation({
    mutationFn: (vars: { file: File; name?: string }) => {
      setUploadProgress(0);
      return coursesApi.uploadFile(id!, vars.file, vars.name, setUploadProgress);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['course', id] }); toast.success('הקובץ הועלה'); },
    onError: (e: any) => toast.error(getApiErrorMessage(e, 'העלאת הקובץ נכשלה')),
    onSettled: () => setUploadProgress(null),
  });

  const deleteFileMutation = useMutation({
    mutationFn: (fileId: string) => coursesApi.deleteFile(id!, fileId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['course', id] }),
  });

  const renameFileMutation = useMutation({
    mutationFn: ({ fileId, name }: { fileId: string; name: string }) => coursesApi.renameFile(id!, fileId, name),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['course', id] }),
  });

  const hiddenFileMutation = useMutation({
    mutationFn: ({ fileId, hidden }: { fileId: string; hidden: boolean }) => coursesApi.setFileHidden(id!, fileId, hidden),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['course', id] }),
  });

  const copyMutation = useMutation({
    mutationFn: () => coursesApi.copy(id!, copyGroupId),
    onSuccess: (res) => {
      setCopyModal(false);
      qc.invalidateQueries({ queryKey: ['courses'] });
      toast.success('הקורס הועתק בהצלחה' + clearedDeadlinesNote(res.data.data?.clearedDeadlines));
    },
  });

  const toggleHiddenMutation = useMutation({
    mutationFn: (lesson: { id: string; hidden: boolean }) =>
      lessonsApi.update(lesson.id, { hidden: !lesson.hidden }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['course', id] }),
  });

  const reorderMutation = useMutation({
    mutationFn: (lessons: { id: string; order: number }[]) => lessonsApi.reorder(lessons),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['course', id] }),
  });

  const [dragIndex, setDragIndex] = useState<number | null>(null);

  function handleLessonDrop(targetIndex: number) {
    if (dragIndex === null || dragIndex === targetIndex || !course) { setDragIndex(null); return; }
    const reordered = [...course.lessons];
    const [moved] = reordered.splice(dragIndex, 1);
    reordered.splice(targetIndex, 0, moved);
    setDragIndex(null);
    reorderMutation.mutate(reordered.map((l, i) => ({ id: l.id, order: i })));
  }

  return (
    <div className="space-y-5" dir="rtl">
      <div className="border-b border-rule pb-3">
        <BackLink className="mb-2" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-black text-ink md:text-3xl">{isEdit ? 'עריכת קורס' : 'קורס חדש'}</h1>
          <div className="flex items-center gap-2">
            {isEdit && (
              <Button variant="outline" size="sm" onClick={() => setCopyModal(true)}>
                <Copy size={13} /> העתק לקבוצה אחרת
              </Button>
            )}
            <Button loading={saveMutation.isPending} onClick={() => saveMutation.mutate()} disabled={!name || !groupId}>
              {isEdit ? 'שמור שינויים' : 'צור קורס'}
            </Button>
          </div>
        </div>
        {error && <p className="mt-2 text-sm text-coral">{error}</p>}
      </div>

      {/* Details / Links tab toggle — splits the busy edit screen into focused sections instead of one long page */}
      {isEdit && course && (
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab('details')}
            className={cn(
              'flex items-center gap-1.5 rounded-lg border border-rule px-4 py-2 text-sm font-semibold transition-colors',
              tab === 'details' ? 'bg-ink text-sheet shadow-soft' : 'bg-sheet text-ink-soft hover:bg-ground',
            )}
          >
            <Settings size={15} /> פרטי הקורס ושיעורים
          </button>
          <button
            onClick={() => setTab('links')}
            className={cn(
              'flex items-center gap-1.5 rounded-lg border border-rule px-4 py-2 text-sm font-semibold transition-colors',
              tab === 'links' ? 'bg-ink text-sheet shadow-soft' : 'bg-sheet text-ink-soft hover:bg-ground',
            )}
          >
            <Link2 size={15} /> קישורים וקבצים
          </button>
        </div>
      )}

      {/* Basic info + Lessons — form beside the lesson order list on wide edit screens; a plain narrow form when creating */}
      {(!isEdit || !course || tab === 'details') && (
      <div className={isEdit && course ? 'grid grid-cols-1 gap-5 lg:grid-cols-2' : 'mx-auto max-w-2xl'}>
        <Card className="h-full">
          <CardContent className="space-y-4">
            <Input label="שם הקורס *" value={name} onChange={(e) => setName(e.target.value)} placeholder="React מתקדם" />
            <Input label='שנה"ל' value={year} onChange={(e) => setYear(e.target.value)} placeholder='תשפ"ו' />
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium">קבוצה *</label>
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="w-full rounded-input border border-rule bg-sheet px-3 py-2 text-sm text-ink shadow-soft transition-colors focus:border-clay focus:outline-none"
              >
                <option value="">בחרי קבוצה...</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{groupDisplayName(g)}</option>)}
              </select>
            </div>
            <MarkdownField
              label="תיאור"
              value={description}
              onChange={setDescription}
              rows={3}
              placeholder="תיאור קצר של הקורס..."
            />
            <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
              <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} className="mt-0.5 accent-ink" />
              <span>
                הסתר קורס מהתלמידות
                <span className="block text-xs text-ink-soft">כדי להכין אותו בשקט ולפרסם כשהוא מוכן</span>
              </span>
            </label>
          </CardContent>
        </Card>

        {/* Lessons table — edit only */}
        {isEdit && course && (
          <Card className="h-full">
            <CardHeader>
              <h2 className="font-display text-base font-bold">שיעורים ({course.lessons.length})</h2>
            </CardHeader>
            <div className="divide-y divide-rule/20">
              {course.lessons.length === 0 && (
                <p className="px-5 py-4 text-sm text-ink-soft">אין שיעורים עדיין</p>
              )}
              {course.lessons.map((l, i) => (
                <div
                  key={l.id}
                  draggable
                  onDragStart={() => setDragIndex(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleLessonDrop(i)}
                  className={cn(
                    'px-5 py-3 flex items-center gap-3 transition-colors',
                    dragIndex === i && 'opacity-40',
                  )}
                >
                  <GripVertical size={14} className="text-ink/50 cursor-grab flex-shrink-0" />
                  <span className="text-xs text-ink/50 w-5 flex-shrink-0">{i + 1}</span>
                  <Link
                    to={`/teacher/lessons/${l.id}`}
                    className="flex-1 text-sm hover:text-clay transition"
                  >
                    {l.topic}
                  </Link>
                  {l.hidden && <EyeOff size={13} className="text-ink/50" />}
                  <Button size="sm" variant="outline" onClick={() => toggleHiddenMutation.mutate(l)}>
                    {l.hidden ? 'הצג' : 'הסתר'}
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
      )}

      {/* Links + Files — edit only, independent equal-weight sections side by side */}
      {isEdit && course && tab === 'links' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader><h2 className="font-display text-base font-bold">קישורים שימושיים</h2></CardHeader>
            <CardContent className="space-y-3">
              {course.links.map((l) => (
                <div key={l.id} className="flex items-center gap-2">
                  <a href={toExternalUrl(l.url)} target="_blank" rel="noreferrer" className="flex-1 text-sm text-clay hover:underline truncate">{l.label}</a>
                  <Button size="sm" variant="destructive" onClick={() => deleteLinkMutation.mutate(l.id)}>
                    <Trash2 size={12} />
                  </Button>
                </div>
              ))}
              <div className="flex gap-2 pt-1">
                <Input placeholder="תווית" value={newLink.label} onChange={(e) => setNewLink((p) => ({ ...p, label: e.target.value }))} wrapperClassName="min-w-0 flex-1" />
                <Input placeholder="https://..." value={newLink.url} onChange={(e) => setNewLink((p) => ({ ...p, url: e.target.value }))} dir="ltr" wrapperClassName="min-w-0 flex-1" />
                <Button size="sm" onClick={() => addLinkMutation.mutate()} disabled={!newLink.label || !newLink.url}>
                  <Plus size={13} />
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><h2 className="font-display text-base font-bold">קבצים</h2></CardHeader>
            <CardContent className="space-y-3">
              <FileUpload
                withName
                hint={<PreviewableTypes className="mt-1.5" />}
                onFile={(file, name) => uploadFileMutation.mutate({ file, name })}
                label={uploadFileMutation.isPending ? `מעלה... ${uploadProgress ?? 0}%` : 'העלה קובץ לקורס'}
              />
              <LinkExistingFile target="course" targetId={course.id} onLinked={() => qc.invalidateQueries({ queryKey: ['course', id] })} />
              <FileGallery source="course" files={course.files} onDelete={(fileId) => deleteFileMutation.mutate(fileId)} onRename={(fileId, name) => renameFileMutation.mutate({ fileId, name })} onToggleHidden={(fileId, hidden) => hiddenFileMutation.mutate({ fileId, hidden })} className="mt-1" />
            </CardContent>
          </Card>
        </div>
      )}

      {/* Copy modal */}
      <Dialog open={copyModal} onOpenChange={setCopyModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>העתקת קורס לקבוצה אחרת</DialogTitle>
          </DialogHeader>
          <DialogBody>
        <div className="space-y-3">
          <select
            value={copyGroupId}
            onChange={(e) => setCopyGroupId(e.target.value)}
            className="w-full rounded-input border border-rule bg-sheet px-3 py-2 text-sm text-ink shadow-soft transition-colors focus:border-clay focus:outline-none"
          >
            <option value="">בחרי קבוצה יעד...</option>
            {groups.filter((g) => g.id !== groupId).map((g) => (
              <option key={g.id} value={g.id}>{groupDisplayName(g)}</option>
            ))}
          </select>
          <div className="space-y-1 text-xs text-ink/60">
            <p>יועתקו פרטי הקורס, הקישורים, הקבצים, השיעורים והמטלות.</p>
            <p>
              הקבצים לא מועלים שוב: העותק משתמש באותם קבצים שכבר שמורים בענן, כך שלא נתפס מקום נוסף.
              מחיקת קובץ מאחד הקורסים לא מוחקת אותו מהקורס השני.
            </p>
            <p>בחנים, הגשות, ציונים והרשאות פרטיות לתלמידות לא מועתקים. כל השיעורים בעותק יהיו גלויים לתלמידות.</p>
          </div>
          <Button loading={copyMutation.isPending} onClick={() => copyMutation.mutate()} disabled={!copyGroupId} className="w-full">
            העתק קורס
          </Button>
        </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}
