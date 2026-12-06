import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { UserPlus, Trash2 } from 'lucide-react';
import { groupsApi } from '@/api/groups.api';
import type { lessonsApi } from '@/api/lessons.api';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { FilePickerButton } from '@/components/ui/file-picker-button';
import { StudentGrantPicker } from './StudentGrantPicker';
import { useToast } from '@/components/ui/toast';
import { getApiErrorMessage } from '@/lib/errors';
import { parseEmailList } from '@/lib/emails';
import { unwrap } from '@/lib/api-utils';
import { groupDisplayName } from '@/lib/utils';
import { sortGroups } from '@/lib/sort';
import { LtrText } from '@/components/ui/ltr-text';

/** The calls a scope (a lesson or a course) offers for managing who is let in beyond its group. */
export type AccessScopeApi = Pick<typeof lessonsApi, 'getAccess' | 'grantAccess' | 'grantAccessBulk' | 'revokeAccess'>;

type Method = 'student' | 'group' | 'file';

const METHODS: ReadonlyArray<readonly [Method, string]> = [
  ['student', 'תלמידה בודדת'],
  ['group', 'קבוצה שלמה'],
  ['file', 'קובץ מיילים'],
];

/**
 * Special permission for students outside a lesson's or course's own group:
 * grant by individual lookup, by whole group, or by a file of emails, and
 * review or revoke what was granted. One panel serves both scopes so they
 * look and behave the same; only `api` and the wording differ.
 */
export function AccessGrantPanel({ scopeId, api, queryKey, title, description }: {
  scopeId: string;
  api: AccessScopeApi;
  /** Cache key prefix for the granted list, unique per scope kind. */
  queryKey: string;
  title: string;
  description: string;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const listKey = [queryKey, scopeId];
  const [error, setError] = useState('');
  const [method, setMethod] = useState<Method>('student');
  const [groupId, setGroupId] = useState('');
  const [fileEmails, setFileEmails] = useState<string[]>([]);
  const [fileName, setFileName] = useState('');
  const [notFoundEmails, setNotFoundEmails] = useState<string[]>([]);
  const [newStudentEmail, setNewStudentEmail] = useState<string | null>(null);

  const { data: accessData } = useQuery({
    queryKey: listKey,
    queryFn: () => api.getAccess(scopeId),
    enabled: Boolean(scopeId),
  });
  const granted = unwrap(accessData)?.students ?? [];

  const { data: groupsData } = useQuery({ queryKey: ['groups'], queryFn: () => groupsApi.list() });
  const groups = sortGroups(unwrap(groupsData)?.groups ?? []);

  const grantMutation = useMutation({
    mutationFn: (studentId: string) => api.grantAccess(scopeId, studentId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: listKey });
      setError('');
    },
    onError: (e) => setError(getApiErrorMessage(e, 'שגיאה במתן הרשאה')),
  });

  const bulkMutation = useMutation({
    mutationFn: (data: { groupId?: string; emails?: string[] }) => api.grantAccessBulk(scopeId, data),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: listKey });
      const { granted: count, notFound } = unwrap(res)!;
      setGroupId('');
      setFileEmails([]);
      setFileName('');
      setNotFoundEmails(notFound ?? []);
      if (notFound && notFound.length > 0) {
        setError(`הוענקה הרשאה ל-${count} תלמידות. לא נמצאו ${notFound.length} כתובות:`);
      } else {
        setError('');
        toast.success(`הוענקה הרשאה ל-${count} תלמידות`);
      }
    },
    onError: (e) => setError(getApiErrorMessage(e, 'שגיאה במתן הרשאה')),
  });

  const revokeMutation = useMutation({
    mutationFn: (studentId: string) => api.revokeAccess(scopeId, studentId),
    onSuccess: () => qc.invalidateQueries({ queryKey: listKey }),
    onError: (e) => toast.error(getApiErrorMessage(e, 'שגיאה בביטול ההרשאה')),
  });

  const switchMethod = (next: Method) => {
    setMethod(next);
    setError('');
    setNotFoundEmails([]);
    setNewStudentEmail(null);
  };

  return (
    <Card>
      <CardHeader>
        <h2 className="font-display text-base font-bold">{title}</h2>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-ink-soft">{description}</p>

        <div className="flex flex-wrap gap-2" role="group" aria-label="דרך מתן ההרשאה">
          {METHODS.map(([key, label]) => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={method === key ? 'default' : 'outline'}
              aria-pressed={method === key}
              onClick={() => switchMethod(key)}
            >
              {label}
            </Button>
          ))}
        </div>

        {method === 'student' && (
          <StudentGrantPicker
            key={newStudentEmail ?? ''}
            initialEmail={newStudentEmail ?? undefined}
            onGrant={(studentId) => { setNewStudentEmail(null); grantMutation.mutate(studentId); }}
          />
        )}

        {method === 'group' && (
          <div className="flex gap-2">
            <select
              aria-label="קבוצה"
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className="flex-1 rounded-input border border-rule bg-sheet px-3 py-2 text-sm text-ink focus-visible:border-clay focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-clay/25"
            >
              <option value="">בחרי קבוצה...</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{groupDisplayName(g)}</option>)}
            </select>
            <Button
              size="sm"
              variant="secondary"
              loading={bulkMutation.isPending}
              disabled={!groupId}
              onClick={() => bulkMutation.mutate({ groupId })}
            >
              <UserPlus size={13} /> הענק לכל הקבוצה
            </Button>
          </div>
        )}

        {method === 'file' && (
          <div className="space-y-2">
            <FilePickerButton
              accept=".txt,.csv"
              fileName={fileName}
              onFile={async (file) => {
                setFileEmails(parseEmailList(await file.text()));
                setFileName(file.name);
              }}
            />
            {fileEmails.length > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-xs text-ink-soft">נמצאו {fileEmails.length} כתובות מייל</p>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={bulkMutation.isPending}
                  onClick={() => bulkMutation.mutate({ emails: fileEmails })}
                >
                  <UserPlus size={13} /> הענק הרשאה לכולן
                </Button>
              </div>
            )}
            <p className="text-xs text-ink-soft">קובץ txt/csv עם כתובת מייל אחת בכל שורה (או מופרדות בפסיקים)</p>
          </div>
        )}

        {error && <p className="text-xs text-coral">{error}</p>}
        {notFoundEmails.length > 0 && (
          <ul className="space-y-1">
            {notFoundEmails.map((email) => (
              <li key={email} className="flex items-center justify-between gap-2 text-xs">
                <LtrText className="text-ink/70">{email}</LtrText>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={() => {
                    setNotFoundEmails((prev) => prev.filter((e) => e !== email));
                    setError('');
                    setNewStudentEmail(email);
                    setMethod('student');
                  }}
                >
                  להוסיף כתלמידה חדשה?
                </Button>
              </li>
            ))}
          </ul>
        )}

        {granted.length > 0 && (
          <div className="divide-y divide-rule/20 rounded-card border border-rule/20">
            {granted.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{s.name}</p>
                  <p className="truncate text-xs text-ink/50"><LtrText>{s.email}</LtrText></p>
                </div>
                <Button
                  size="sm"
                  variant="destructive"
                  title="ביטול ההרשאה"
                  aria-label={`ביטול ההרשאה של ${s.name}`}
                  onClick={() => revokeMutation.mutate(s.id)}
                >
                  <Trash2 size={12} />
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
