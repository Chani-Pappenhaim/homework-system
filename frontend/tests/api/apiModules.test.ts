import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock the shared axios instance used by every api module.
vi.mock('@/api/axios', () => {
  const api = {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
  };
  return { default: api };
});

// Cloudinary uploads go through XMLHttpRequest (fetch has no upload progress),
// so the helper itself is stubbed — otherwise the test would really call out.
vi.mock('@/lib/upload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/upload')>()),
  uploadToCloudinary: vi.fn(),
}));

import api from '@/api/axios';
import { uploadToCloudinary } from '@/lib/upload';
import { authApi } from '@/api/auth.api';
import { groupsApi } from '@/api/groups.api';
import { coursesApi } from '@/api/courses.api';
import { lessonsApi } from '@/api/lessons.api';
import { assignmentsApi } from '@/api/assignments.api';
import { submissionsApi } from '@/api/submissions.api';
import { gradesApi } from '@/api/grades.api';
import { quizzesApi } from '@/api/quizzes.api';
import { messagesApi } from '@/api/messages.api';
import { aiUsageApi } from '@/api/aiUsage.api';
import { attendanceApi } from '@/api/attendance.api';
import { studentsApi } from '@/api/students.api';

const get = api.get as unknown as ReturnType<typeof vi.fn>;
const post = api.post as unknown as ReturnType<typeof vi.fn>;
const put = api.put as unknown as ReturnType<typeof vi.fn>;
const patch = api.patch as unknown as ReturnType<typeof vi.fn>;
const del = api.delete as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

// uploadFile signs with the backend, uploads straight to Cloudinary, then posts
// the resulting URL back to the backend.
function mockUploadSignatureAndCloudinary() {
  post.mockResolvedValueOnce({
    data: { data: { apiKey: 'key', cloudName: 'cloud', timestamp: 1, signature: 'sig', folder: 'f' } },
  });
  (uploadToCloudinary as unknown as ReturnType<typeof vi.fn>)
    .mockResolvedValueOnce({ secure_url: 'https://cdn/x', bytes: 5 });
}

describe('authApi', () => {
  it('login posts credentials', () => {
    authApi.login('a@b.com', 'pw');
    expect(post).toHaveBeenCalledWith('/auth/login', { email: 'a@b.com', password: 'pw' });
  });
  it('logout posts', () => {
    authApi.logout();
    expect(post).toHaveBeenCalledWith('/auth/logout');
  });
  it('refresh posts', () => {
    authApi.refresh();
    expect(post).toHaveBeenCalledWith('/auth/refresh');
  });
  it('me gets', () => {
    authApi.me();
    expect(get).toHaveBeenCalledWith('/auth/me');
  });
  it('changePassword posts (the backend route is POST - PATCH used to 404)', () => {
    authApi.changePassword('old', 'new');
    expect(post).toHaveBeenCalledWith('/auth/change-password', { currentPassword: 'old', newPassword: 'new' });
  });
  it('returns the axios promise (data available to caller)', async () => {
    post.mockResolvedValueOnce({ data: { data: { accessToken: 't' } } });
    const res = await authApi.refresh();
    expect(res.data.data.accessToken).toBe('t');
  });
});

describe('groupsApi', () => {
  it('list gets /groups', () => { groupsApi.list(); expect(get).toHaveBeenCalledWith('/groups'); });
  it('get gets /groups/:id', () => { groupsApi.get('g1'); expect(get).toHaveBeenCalledWith('/groups/g1'); });
  it('create posts /groups', () => {
    groupsApi.create({ name: 'A', year: '2026' });
    expect(post).toHaveBeenCalledWith('/groups', { name: 'A', year: '2026' });
  });
  it('update puts /groups/:id', () => {
    groupsApi.update('g1', { name: 'B' });
    expect(put).toHaveBeenCalledWith('/groups/g1', { name: 'B' });
  });
  it('addStudent posts to nested students', () => {
    groupsApi.addStudent('g1', { name: 'N', email: 'e@x.com' });
    expect(post).toHaveBeenCalledWith('/groups/g1/students', { name: 'N', email: 'e@x.com' });
  });
  it('removeStudent deletes', () => {
    groupsApi.removeStudent('g1', 's1');
    expect(del).toHaveBeenCalledWith('/groups/g1/students/s1');
  });
  it('importStudents posts FormData', () => {
    groupsApi.importStudents('g1', new File(['x'], 'a.xlsx'));
    expect(post).toHaveBeenCalledWith('/groups/g1/import', expect.any(FormData), undefined);
  });
  it('importStudents with dryRun only asks the server to check the file', () => {
    groupsApi.importStudents('g1', new File(['x'], 'a.xlsx'), true);
    expect(post).toHaveBeenCalledWith('/groups/g1/import', expect.any(FormData), { params: { dryRun: 'true' } });
  });
  it('resetPassword posts', () => {
    groupsApi.resetPassword('g1', 's1');
    expect(post).toHaveBeenCalledWith('/groups/g1/reset-password/s1');
  });
});

describe('coursesApi', () => {
  it('list gets /courses', () => { coursesApi.list(); expect(get).toHaveBeenCalledWith('/courses'); });
  it('get gets /courses/:id', () => { coursesApi.get('c1'); expect(get).toHaveBeenCalledWith('/courses/c1'); });
  it('create posts /courses', () => {
    coursesApi.create({ name: 'C', groupId: 'g1' });
    expect(post).toHaveBeenCalledWith('/courses', { name: 'C', groupId: 'g1' });
  });
  it('update puts /courses/:id', () => {
    coursesApi.update('c1', { hidden: true });
    expect(put).toHaveBeenCalledWith('/courses/c1', { hidden: true });
  });
  it('copy posts targetGroupId', () => {
    coursesApi.copy('c1', 'g2');
    expect(post).toHaveBeenCalledWith('/courses/c1/copy', { targetGroupId: 'g2' });
  });
  it('grantAccess / revokeAccess', () => {
    coursesApi.grantAccess('c1', 's1');
    expect(post).toHaveBeenCalledWith('/courses/c1/access', { studentId: 's1' });
    coursesApi.revokeAccess('c1', 's1');
    expect(del).toHaveBeenCalledWith('/courses/c1/access/s1');
  });
  it('addLink / deleteLink', () => {
    coursesApi.addLink('c1', { label: 'L', url: 'u' });
    expect(post).toHaveBeenCalledWith('/courses/c1/links', { label: 'L', url: 'u' });
    coursesApi.deleteLink('c1', 'l1');
    expect(del).toHaveBeenCalledWith('/courses/c1/links/l1');
  });
  it('uploadFile signs, uploads to Cloudinary, then posts the URL / deleteFile deletes', async () => {
    mockUploadSignatureAndCloudinary();
    await coursesApi.uploadFile('c1', new File(['x'], 'f.pdf'));
    expect(post).toHaveBeenCalledWith('/courses/c1/upload-signature', { tagged: true });
    expect(uploadToCloudinary).toHaveBeenCalledWith(
      'https://api.cloudinary.com/v1_1/cloud/auto/upload', expect.any(FormData), undefined);
    expect(post).toHaveBeenCalledWith('/courses/c1/files', {
      uploadedFile: { url: 'https://cdn/x', bytes: 5, originalName: 'f.pdf' },
      name: undefined,
    });
    coursesApi.deleteFile('c1', 'f1');
    expect(del).toHaveBeenCalledWith('/courses/c1/files/f1');
  });
});

describe('lessonsApi', () => {
  it('list / get', () => {
    lessonsApi.list('c1'); expect(get).toHaveBeenCalledWith('/courses/c1/lessons');
    lessonsApi.get('l1'); expect(get).toHaveBeenCalledWith('/lessons/l1');
  });
  it('create / update', () => {
    lessonsApi.create('c1', { topic: 'T' });
    expect(post).toHaveBeenCalledWith('/courses/c1/lessons', { topic: 'T' });
    lessonsApi.update('l1', { hidden: true });
    expect(put).toHaveBeenCalledWith('/lessons/l1', { hidden: true });
  });
  it('reorder patches', () => {
    lessonsApi.reorder([{ id: 'l1', order: 0 }]);
    expect(patch).toHaveBeenCalledWith('/lessons/reorder', { lessons: [{ id: 'l1', order: 0 }] });
  });
  it('uploadFile / deleteFile', async () => {
    mockUploadSignatureAndCloudinary();
    await lessonsApi.uploadFile('l1', new File(['x'], 'a'));
    expect(post).toHaveBeenCalledWith('/lessons/l1/upload-signature', { tagged: true });
    expect(post).toHaveBeenCalledWith('/lessons/l1/files', {
      uploadedFile: { url: 'https://cdn/x', bytes: 5, originalName: 'a' },
      name: undefined,
    });
    lessonsApi.deleteFile('l1', 'f1');
    expect(del).toHaveBeenCalledWith('/lessons/l1/files/f1');
  });
  it('access endpoints', () => {
    lessonsApi.getAccess('l1'); expect(get).toHaveBeenCalledWith('/lessons/l1/access');
    lessonsApi.grantAccess('l1', 's1'); expect(post).toHaveBeenCalledWith('/lessons/l1/access', { studentId: 's1' });
    lessonsApi.revokeAccess('l1', 's1'); expect(del).toHaveBeenCalledWith('/lessons/l1/access/s1');
  });
});

describe('assignmentsApi', () => {
  it('list / create / update / delete / getSubmissions', () => {
    assignmentsApi.list('l1'); expect(get).toHaveBeenCalledWith('/lessons/l1/assignments');
    assignmentsApi.create('l1', { title: 'T' });
    expect(post).toHaveBeenCalledWith('/lessons/l1/assignments', { title: 'T' });
    assignmentsApi.update('a1', { title: 'U' });
    expect(put).toHaveBeenCalledWith('/assignments/a1', { title: 'U' });
    assignmentsApi.delete('a1'); expect(del).toHaveBeenCalledWith('/assignments/a1');
    assignmentsApi.getSubmissions('a1'); expect(get).toHaveBeenCalledWith('/assignments/a1/submissions');
  });
  it('importForCourse posts FormData to the course', () => {
    assignmentsApi.importForCourse('c1', new File(['x'], 'a.xlsx'));
    expect(post).toHaveBeenCalledWith('/courses/c1/assignments/import', expect.any(FormData));
  });
  it('downloadImportTemplate gets a blob', () => {
    assignmentsApi.downloadImportTemplate('c1');
    expect(get).toHaveBeenCalledWith('/courses/c1/assignments/import-template', { responseType: 'blob' });
  });
});

describe('submissionsApi', () => {
  it('submitFile posts FormData', () => {
    submissionsApi.submitFile('a1', new File(['x'], 'f'), 'note');
    expect(post).toHaveBeenCalledWith('/assignments/a1/submit', expect.any(FormData), {
      onUploadProgress: expect.any(Function),
    });
  });
  it('submitRepo posts repoName + notes', () => {
    submissionsApi.submitRepo('a1', 'repo', 'note');
    expect(post).toHaveBeenCalledWith('/assignments/a1/submit', { repoName: 'repo', notes: 'note' });
  });
  it('mine / get', () => {
    submissionsApi.mine(); expect(get).toHaveBeenCalledWith('/submissions/mine');
    submissionsApi.get('s1'); expect(get).toHaveBeenCalledWith('/submissions/s1');
  });
  it('ai endpoints', () => {
    submissionsApi.requestAiReview('s1'); expect(post).toHaveBeenCalledWith('/submissions/s1/request-ai-review');
    submissionsApi.approveAi('s1'); expect(post).toHaveBeenCalledWith('/submissions/s1/approve-ai');
    submissionsApi.allowExtraAi('s1'); expect(post).toHaveBeenCalledWith('/submissions/s1/allow-extra-ai');
    submissionsApi.allowChanges('s1', true); expect(post).toHaveBeenCalledWith('/submissions/s1/allow-changes', { allowed: true });
    submissionsApi.restoreAiScore('s1'); expect(post).toHaveBeenCalledWith('/submissions/s1/restore-ai-score');
  });
  it('importSubmissions posts FormData', () => {
    submissionsApi.importSubmissions(new File(['x'], 'a.xlsx'));
    expect(post).toHaveBeenCalledWith('/submissions/import', expect.any(FormData));
  });
  it('downloadImportTemplate fetches a blob', () => {
    submissionsApi.downloadImportTemplate();
    expect(get).toHaveBeenCalledWith('/submissions/import-template', { responseType: 'blob' });
  });
});

describe('studentsApi', () => {
  it('overview and profile hit the students page endpoints', () => {
    studentsApi.overview(); expect(get).toHaveBeenCalledWith('/students/overview');
    studentsApi.profile('s1'); expect(get).toHaveBeenCalledWith('/students/s1/profile');
  });
});

describe('grades sheet and submissions archive', () => {
  it('downloads the archive as a blob with no timeout, since building it takes a while', () => {
    submissionsApi.downloadArchive('a1');
    expect(get).toHaveBeenCalledWith('/assignments/a1/submissions/archive', { responseType: 'blob', timeout: 0 });
  });
  it('downloads the grades template as a blob', () => {
    gradesApi.downloadImportTemplate('a1');
    expect(get).toHaveBeenCalledWith('/assignments/a1/grades/import-template', { responseType: 'blob' });
  });
  it('previews a sheet by posting the file alone', () => {
    gradesApi.previewImport('a1', new File(['x'], 'g.xlsx'));
    const form = post.mock.calls.at(-1)![1] as FormData;
    expect(post.mock.calls.at(-1)![0]).toBe('/assignments/a1/grades/import/preview');
    expect(form.get('file')).toBeInstanceOf(File);
    expect(form.has('publish')).toBe(false);
  });
  it('imports a sheet with the publish choice as text', () => {
    gradesApi.importGrades('a1', new File(['x'], 'g.xlsx'), true);
    const form = post.mock.calls.at(-1)![1] as FormData;
    expect(post.mock.calls.at(-1)![0]).toBe('/assignments/a1/grades/import');
    expect(form.get('publish')).toBe('true');
  });
});

describe('gradesApi', () => {
  it('grade posts', () => {
    gradesApi.grade('s1', { score: 90 });
    expect(post).toHaveBeenCalledWith('/submissions/s1/grade', { score: 90 });
  });
  it('report gets with params', () => {
    gradesApi.report({ groupId: 'g1' });
    expect(get).toHaveBeenCalledWith('/grades/report', { params: { groupId: 'g1' } });
  });
  it('pending gets', () => {
    gradesApi.pending(); expect(get).toHaveBeenCalledWith('/grades/pending');
  });
  it('exportReport fetches a blob through axios so the auth header is sent', () => {
    // A plain <a download> navigation omits the Authorization header and the
    // route has no cookie fallback, so the export always came back 401.
    gradesApi.exportReport({ groupId: 'g1', courseId: 'c1' });
    expect(get).toHaveBeenCalledWith('/grades/report/export', {
      params: { groupId: 'g1', courseId: 'c1' },
      responseType: 'blob',
    });
  });
});

describe('quizzesApi', () => {
  it('get / attempt / results', () => {
    quizzesApi.get('l1'); expect(get).toHaveBeenCalledWith('/lessons/l1/quiz');
    quizzesApi.attempt('l1', [0, 1]);
    expect(post).toHaveBeenCalledWith('/lessons/l1/quiz/attempt', { answers: [0, 1] });
    quizzesApi.results('l1'); expect(get).toHaveBeenCalledWith('/lessons/l1/quiz/results');
  });
});

describe('messagesApi', () => {
  it('covers all endpoints', () => {
    messagesApi.send('hi'); expect(post).toHaveBeenCalledWith('/messages', { content: 'hi' });
    messagesApi.getAll(); expect(get).toHaveBeenCalledWith('/messages', { params: undefined });
    messagesApi.getMine(); expect(get).toHaveBeenCalledWith('/messages/mine');
    messagesApi.getUnreadCount(); expect(get).toHaveBeenCalledWith('/messages/unread-count');
    messagesApi.markRead('m1'); expect(patch).toHaveBeenCalledWith('/messages/m1/read');
    messagesApi.reply('m1', 'r'); expect(post).toHaveBeenCalledWith('/messages/m1/reply', { reply: 'r' });
  });
});

describe('aiUsageApi', () => {
  it('summary gets', () => {
    aiUsageApi.summary(); expect(get).toHaveBeenCalledWith('/ai-usage/summary');
  });
  it('availability gets', () => {
    aiUsageApi.availability(); expect(get).toHaveBeenCalledWith('/ai-usage/availability');
  });
  it('updateSettings puts the chosen fallback', () => {
    aiUsageApi.updateSettings({ paidFallback: 'NEVER' });
    expect(put).toHaveBeenCalledWith('/ai-usage/settings', { paidFallback: 'NEVER' });
  });
});

describe('attendanceApi', () => {
  it('reads and opens meetings for a course', () => {
    attendanceApi.getCourse('c1'); expect(get).toHaveBeenCalledWith('/courses/c1/attendance');
    attendanceApi.createSession('c1', { date: '2026-10-10', lessonId: null, title: 'חזרה' });
    expect(post).toHaveBeenCalledWith('/courses/c1/attendance/sessions', { date: '2026-10-10', lessonId: null, title: 'חזרה' });
    attendanceApi.createSessionsFromLessons('c1'); expect(post).toHaveBeenCalledWith('/courses/c1/attendance/sessions/from-lessons');
    attendanceApi.setExclusion('c1', 's1', true);
    expect(put).toHaveBeenCalledWith('/courses/c1/attendance/exclusions/s1', { excluded: true });
  });

  it('edits a meeting, its marks and its homework', () => {
    attendanceApi.updateSession('a1', { title: 'x' }); expect(patch).toHaveBeenCalledWith('/attendance/sessions/a1', { title: 'x' });
    attendanceApi.deleteSession('a1'); expect(del).toHaveBeenCalledWith('/attendance/sessions/a1');
    attendanceApi.saveRecords('a1', [{ studentId: 's1', status: 'PRESENT' }]);
    expect(put).toHaveBeenCalledWith('/attendance/sessions/a1/records', { records: [{ studentId: 's1', status: 'PRESENT' }] });
    attendanceApi.addHomework('a1', 'תרגיל'); expect(post).toHaveBeenCalledWith('/attendance/sessions/a1/homework', { title: 'תרגיל' });
    attendanceApi.renameHomework('h1', 'חדש'); expect(patch).toHaveBeenCalledWith('/attendance/homework/h1', { title: 'חדש' });
    attendanceApi.deleteHomework('h1'); expect(del).toHaveBeenCalledWith('/attendance/homework/h1');
    attendanceApi.saveHomeworkMarks('h1', [{ studentId: 's1', done: true }]);
    expect(put).toHaveBeenCalledWith('/attendance/homework/h1/marks', { marks: [{ studentId: 's1', done: true }] });
  });

  it('downloads the template as a file and uploads a sheet as form data', () => {
    attendanceApi.downloadTemplate('c1');
    expect(get).toHaveBeenCalledWith('/courses/c1/attendance/template', { responseType: 'blob' });
    const file = new File(['x'], 'a.xlsx');
    attendanceApi.importFile('c1', file);
    const [url, body] = post.mock.calls.at(-1)!;
    expect(url).toBe('/courses/c1/attendance/import');
    expect((body as FormData).get('file')).toBe(file);
  });

  it("reads the student's own attendance", () => {
    attendanceApi.getMine(); expect(get).toHaveBeenCalledWith('/attendance/me');
  });
});
