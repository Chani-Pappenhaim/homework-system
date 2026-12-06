import { describe, it, expect, vi, beforeEach } from 'vitest';

// Every token signed here belongs to a live session.
vi.mock('../../src/services/session.service', () => ({
  isSessionCurrent: vi.fn(async () => true),
  touchLastSeen: vi.fn(),
  revokeAllSessions: vi.fn(async () => 1),
  getOnlineStudents: vi.fn(async () => ({ count: 0, windowMinutes: 5, students: [] })),
}));
vi.mock('bullmq', () => {
  class Queue { add = vi.fn(async () => ({})); }
  class Worker { on = vi.fn(); }
  class QueueEvents { on = vi.fn(); }
  return { Queue, Worker, QueueEvents };
});
vi.mock('../../src/services/grades-summary.service', () => ({
  exportGradesSummary: vi.fn(async () => ({ buffer: Buffer.from('xlsx'), label: 'ריאקט סמינר קבוצה א' })),
  reportScopeLabel: vi.fn(async () => 'סמינר קבוצה א'),
}));
vi.mock('../../src/services/grades.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/grades.service')>()),
  exportReport: vi.fn(async () => Buffer.from('xlsx')),
}));

import request from 'supertest';
import { createApp } from '../../src/app';
import { signAccessToken } from '../../src/utils/jwt';
import * as summary from '../../src/services/grades-summary.service';

// Production serves the page and the API from different origins; CORS is set up only with the page's origin.
process.env.FRONTEND_URL ??= 'http://localhost:5173';
const app = createApp();
const admin = `Bearer ${signAccessToken({ userId: 'admin1', role: 'ADMIN' })}`;
const student = `Bearer ${signAccessToken({ userId: 'stud1', role: 'STUDENT' })}`;

beforeEach(() => vi.clearAllMocks());

describe('grades report downloads', () => {
  it('downloads a course summary named after the course, its group and the days', async () => {
    const res = await request(app).get('/api/grades/report/summary?courseId=c1&from=2026-10-01').set('Authorization', admin);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain(encodeURIComponent('ציונים ריאקט סמינר קבוצה א מ-01.10.2026.xlsx'));
    expect(summary.exportGradesSummary).toHaveBeenCalledWith(expect.objectContaining({ courseId: 'c1', from: '2026-10-01' }));
  });

  it('downloads the summary without a course, for a student, as all of the filters select', async () => {
    const res = await request(app).get('/api/grades/report/summary?studentId=s1').set('Authorization', admin);
    expect(res.status).toBe(200);
    expect(summary.exportGradesSummary).toHaveBeenCalledWith(expect.objectContaining({ studentId: 's1' }));
    expect(summary.exportGradesSummary).toHaveBeenCalledWith(expect.not.objectContaining({ courseId: expect.anything() }));
  });

  it('is for the teacher only', async () => {
    const res = await request(app).get('/api/grades/report/summary?courseId=c1').set('Authorization', student);
    expect(res.status).toBe(403);
  });

  it('names the detailed export after what it covers', async () => {
    const res = await request(app).get('/api/grades/report/export?groupId=g1').set('Authorization', admin);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain(encodeURIComponent('פירוט הגשות סמינר קבוצה א.xlsx'));
  });

  it('lets the page read the file name across origins', async () => {
    const res = await request(app).get('/api/grades/report/summary?courseId=c1')
      .set('Authorization', admin).set('Origin', process.env.FRONTEND_URL!);
    expect(String(res.headers['access-control-expose-headers'])).toMatch(/Content-Disposition/i);
  });
});
