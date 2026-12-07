import { describe, it, expect, vi, beforeEach } from 'vitest';

// The worker registers itself with `new Worker(name, processor)` at import time
// and never exports the processor. Capture it from the constructor so we can
// drive it directly.
const { getProcessor, setProcessor } = vi.hoisted(() => {
  let fn: ((job: any) => Promise<unknown>) | undefined;
  return { getProcessor: () => fn!, setProcessor: (f: any) => { fn = f; } };
});

vi.mock('bullmq', () => ({
  UnrecoverableError: class extends Error {},
  Worker: class {
    constructor(_name: string, processor: any) { setProcessor(processor); }
    on() {}
  },
}));
vi.mock('../../src/config/prisma', () => ({
  // update() must return a promise: the worker's error path calls .catch() on it,
  // mirroring the real Prisma client (a bare vi.fn() returns undefined and throws).
  prisma: { submission: { findUnique: vi.fn(), update: vi.fn().mockResolvedValue({}) } },
}));
vi.mock('../../src/services/gemini.service', () => ({
  reviewCode: vi.fn(),
  GeminiError: class extends Error {
    constructor(message: string, public kind?: string, public retryable?: boolean, public status?: number) {
      super(message);
    }
  },
}));
vi.mock('../../src/utils/code-extraction', () => ({
  fetchGithubCode: vi.fn(),
  fetchGithubDiff: vi.fn(),
  extractZipCode: vi.fn(),
  extractDocxText: vi.fn(),
  extractLessonFiles: vi.fn(),
  DEFAULT_REVIEW_LIMITS: { maxFiles: 20, maxFileChars: 5000 },
  LARGE_REVIEW_LIMITS: { maxFiles: 50, maxFileChars: 12_000 },
}));

import { prisma } from '../../src/config/prisma';
import * as gemini from '../../src/services/gemini.service';
import * as codeExtraction from '../../src/utils/code-extraction';
import { registerAiReviewWorker } from '../../src/workers/ai-review.worker';
import { AI_REVIEW_DAILY_QUOTA_ERROR, AI_REVIEW_GENERIC_ERROR } from '../../src/workers/ai-review-errors';

// Registering the worker constructs the (mocked) BullMQ Worker, which captures
// the processor via setProcessor. The connection is irrelevant under the mock.
registerAiReviewWorker({} as any);

const p = prisma as any;
const run = (submissionId: string, opts?: { attemptsMade?: number; attempts?: number; byTeacher?: boolean }) =>
  getProcessor()({
    data: { submissionId, byTeacher: opts?.byTeacher },
    attemptsMade: opts?.attemptsMade ?? 0,
    opts: { attempts: opts?.attempts ?? 1 },
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('ai-review worker', () => {
  it('reviews a GitHub submission and lands on aiStatus "done"', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's1', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
      assignment: { aiReferenceFiles: [], title: 'Task', aiInstructions: 'be strict' }, student: {},
    });
    (codeExtraction.fetchGithubCode as any).mockResolvedValue('const x = 1;');
    (gemini.reviewCode as any).mockResolvedValue({ score: 88, codeReview: 'cr', verbalReview: 'vr' });

    await run('s1');

    expect(codeExtraction.fetchGithubCode).toHaveBeenCalledWith('https://github.com/u/r', codeExtraction.DEFAULT_REVIEW_LIMITS, 'HEAD');
    expect(p.submission.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 's1' },
      data: expect.objectContaining({
        aiStatus: 'done', aiScore: 88, aiCodeReview: 'cr',
        aiOriginalScore: 88, aiOriginalCodeReview: 'cr', aiOriginalVerbalReview: 'vr',
      }),
    }));
  });

  it('reads more and larger files for an assignment marked as a large exercise', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's1', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
      assignment: { aiReferenceFiles: [], title: 'Task', aiReviewLarge: true }, student: {},
    });
    (codeExtraction.fetchGithubCode as any).mockResolvedValue('const x = 1;');
    (gemini.reviewCode as any).mockResolvedValue({ score: 88, codeReview: 'cr', verbalReview: 'vr' });

    await run('s1');

    expect(codeExtraction.fetchGithubCode).toHaveBeenCalledWith('https://github.com/u/r', codeExtraction.LARGE_REVIEW_LIMITS, 'HEAD');
  });

  it('routes a .zip file through the zip extractor', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's2', githubUrl: null, fileName: 'work.zip', fileUrl: 'https://c/work.zip',
      assignment: { aiReferenceFiles: [], title: 'T' }, student: {},
    });
    (codeExtraction.extractZipCode as any).mockReturnValue('zipped code');
    (gemini.reviewCode as any).mockResolvedValue({ score: 70, codeReview: 'c', verbalReview: 'v' });
    // downloadFile uses global fetch
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }));

    await run('s2');

    expect(codeExtraction.extractZipCode).toHaveBeenCalled();
    expect(p.submission.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ aiStatus: 'done' }),
    }));
    vi.unstubAllGlobals();
  });

  const errorData = () => p.submission.update.mock.calls.at(-1)[0].data;

  it('reads only the file when the teacher limited the review to the file', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's5', githubUrl: 'https://github.com/u/r', fileName: 'work.zip', fileUrl: 'https://c/work.zip',
      assignment: { aiReferenceFiles: [], title: 'T', aiReviewTarget: 'FILE' }, student: {},
    });
    (codeExtraction.extractZipCode as any).mockReturnValue('zipped code');
    (gemini.reviewCode as any).mockResolvedValue({ score: 70, codeReview: 'c', verbalReview: 'v' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }));

    await run('s5');

    expect(codeExtraction.fetchGithubCode).not.toHaveBeenCalled();
    expect(codeExtraction.extractZipCode).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('reads only the repo when the teacher limited the review to the repo', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's6', githubUrl: 'https://github.com/u/r', fileName: 'work.zip', fileUrl: 'https://c/work.zip',
      assignment: { aiReferenceFiles: [], title: 'T', aiReviewTarget: 'GITHUB' }, student: {},
    });
    (codeExtraction.fetchGithubCode as any).mockResolvedValue('repo code');
    (gemini.reviewCode as any).mockResolvedValue({ score: 70, codeReview: 'c', verbalReview: 'v' });

    await run('s6');

    expect(codeExtraction.fetchGithubCode).toHaveBeenCalled();
    expect(codeExtraction.extractZipCode).not.toHaveBeenCalled();
  });

  it('fails an unsupported submission at once, without retries, with a message the student can act on', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's3', githubUrl: null, fileName: 'notes.txt', fileUrl: 'https://c/notes.txt',
      assignment: { aiReferenceFiles: [], title: 'T' }, student: {},
    });

    // Not the final attempt — but retrying can't help, so it is marked failed now.
    await expect(run('s3', { attemptsMade: 0, attempts: 3 })).rejects.toThrow(/Unsupported/);
    expect(errorData()).toEqual({ aiStatus: 'error', aiError: expect.stringContaining('ZIP') });
  });

  it('tells the student when the GitHub repo is missing or private', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's6', githubUrl: 'https://github.com/u/nope', fileName: null, fileUrl: null,
      assignment: { aiReferenceFiles: [], title: 'T' }, student: {},
    });
    (codeExtraction.fetchGithubCode as any).mockRejectedValue(Object.assign(new Error('GitHub API error: 404'), { status: 404 }));

    await expect(run('s6', { attempts: 3 })).rejects.toThrow(/404/);
    expect(errorData()).toEqual({ aiStatus: 'error', aiError: expect.stringContaining('הריפו לא נמצא') });
  });

  it('reads an exercise given in parts at its tag, with the changes since the previous part', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's1', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
      assignment: { aiReferenceFiles: [], title: 'Task', aiGitFromTag: 'lesson1', aiGitToTag: 'lesson3' }, student: {},
    });
    (codeExtraction.fetchGithubCode as any).mockResolvedValue('all code');
    (codeExtraction.fetchGithubDiff as any).mockResolvedValue('+new part');
    (gemini.reviewCode as any).mockResolvedValue({ score: 88, codeReview: 'cr', verbalReview: 'vr' });

    await run('s1');

    expect(codeExtraction.fetchGithubCode).toHaveBeenCalledWith('https://github.com/u/r', codeExtraction.DEFAULT_REVIEW_LIMITS, 'lesson3');
    expect(codeExtraction.fetchGithubDiff).toHaveBeenCalledWith('https://github.com/u/r', 'lesson1', 'lesson3');
    expect((gemini.reviewCode as any).mock.calls[0][0]).toBe('all code\n\n--- השינויים מתגית lesson1 עד lesson3 ---\n+new part');
  });

  it('compares with the latest code when only a start tag is set', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's1', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
      assignment: { aiReferenceFiles: [], title: 'Task', aiGitFromTag: 'lesson1', aiGitToTag: null }, student: {},
    });
    (codeExtraction.fetchGithubCode as any).mockResolvedValue('all code');
    (codeExtraction.fetchGithubDiff as any).mockResolvedValue('');
    (gemini.reviewCode as any).mockResolvedValue({ score: 88, codeReview: 'cr', verbalReview: 'vr' });

    await run('s1');

    expect(codeExtraction.fetchGithubCode).toHaveBeenCalledWith('https://github.com/u/r', codeExtraction.DEFAULT_REVIEW_LIMITS, 'HEAD');
    expect(codeExtraction.fetchGithubDiff).toHaveBeenCalledWith('https://github.com/u/r', 'lesson1', undefined);
    expect((gemini.reviewCode as any).mock.calls[0][0]).toContain('עד הקוד העדכני ---\n[לא השתנה אף קובץ קוד]');
  });

  it('tells the student how to create a tag her repo is missing, without using up her review', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's6', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
      assignment: { aiReferenceFiles: [], title: 'T', aiGitToTag: 'lesson3' }, student: {},
    });
    (codeExtraction.fetchGithubCode as any).mockRejectedValue(
      Object.assign(new Error('no tag'), { status: 404, missingTag: 'lesson3' })
    );

    await expect(run('s6', { attempts: 3 })).rejects.toThrow(/no tag/);
    expect(errorData()).toEqual({ aiStatus: 'error', aiError: expect.stringContaining('git push origin lesson3') });
    expect(gemini.reviewCode).not.toHaveBeenCalled();
  });

  it('ends a queued review with a message once the teacher turns AI review off for the assignment', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's9', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
      assignment: { aiReferenceFiles: [], title: 'T', aiReviewEnabled: false }, student: {},
    });

    await expect(run('s9', { attemptsMade: 0, attempts: 3 })).rejects.toThrow(/disabled/);
    expect(codeExtraction.fetchGithubCode).not.toHaveBeenCalled();
    expect(gemini.reviewCode).not.toHaveBeenCalled();
    expect(errorData()).toEqual({ aiStatus: 'error', aiError: 'המורה ביטלה את בדיקת ה-AI במטלה זו.' });
  });

  it('does not send an empty submission to the AI', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's7', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
      assignment: { aiReferenceFiles: [], title: 'T' }, student: {},
    });
    (codeExtraction.fetchGithubCode as any).mockResolvedValue('  ');

    await expect(run('s7', { attempts: 3 })).rejects.toThrow(/No reviewable content/);
    expect(gemini.reviewCode).not.toHaveBeenCalled();
    expect(errorData().aiError).toContain('לא נמצא בהגשה קוד');
  });

  it('leaves the status alone on a non-final attempt of a transient failure so a retry can still succeed', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's4', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
      assignment: { aiReferenceFiles: [], title: 'T' }, student: {},
    });
    (codeExtraction.fetchGithubCode as any).mockResolvedValue('code');
    (gemini.reviewCode as any).mockRejectedValue(new Error('Gemini API error: 503'));

    // attemptsMade+1 (2) < attempts (3) → not final → must NOT write 'error'.
    await expect(run('s4', { attemptsMade: 1, attempts: 3 })).rejects.toThrow();
    expect(p.submission.update).not.toHaveBeenCalled();

    // The final attempt shows a generic message — the Gemini detail stays in the logs.
    await expect(run('s4', { attemptsMade: 2, attempts: 3 })).rejects.toThrow();
    expect(errorData()).toEqual({ aiStatus: 'error', aiError: AI_REVIEW_GENERIC_ERROR });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('submission s4'), 'Gemini API error: 503');
  });

  it('tells the student at once when the AI spent its daily quota', async () => {
    p.submission.findUnique.mockResolvedValue({
      id: 's8', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
      assignment: { aiReferenceFiles: [], title: 'T' }, student: {},
    });
    (codeExtraction.fetchGithubCode as any).mockResolvedValue('code');
    (gemini.reviewCode as any).mockRejectedValue(
      new gemini.GeminiError('Gemini API error (FREE key): 429 quota', 'daily-quota', false, 429),
    );

    // A quota that resets at midnight Pacific: retrying in seconds cannot help.
    await expect(run('s8', { attemptsMade: 0, attempts: 3 })).rejects.toThrow(/429 quota/);
    expect(errorData()).toEqual({ aiStatus: 'error', aiError: AI_REVIEW_DAILY_QUOTA_ERROR });
  });
});

describe('ai-review worker - attempts and the assignment description', () => {
  const githubSubmission = {
    id: 's5', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
    assignment: { aiReferenceFiles: [], title: 'Task', aiInstructions: 'strict', description: 'Build a todo list' }, student: {},
  };

  beforeEach(() => {
    p.submission.findUnique.mockResolvedValue(githubSubmission);
    (codeExtraction.fetchGithubCode as any).mockResolvedValue('code');
    (gemini.reviewCode as any).mockResolvedValue({ score: 90, codeReview: 'c', verbalReview: 'v' });
  });

  it('a student\'s request uses up one of her attempts', async () => {
    await run('s5');
    const data = p.submission.update.mock.calls.at(-1)[0].data;
    expect(data.aiReviewCount).toEqual({ increment: 1 });
  });

  it('a teacher\'s re-run does not', async () => {
    await run('s5', { byTeacher: true });
    const data = p.submission.update.mock.calls.at(-1)[0].data;
    expect(data).not.toHaveProperty('aiReviewCount');
    expect(data.aiStatus).toBe('done');
  });

  it('gives the AI the assignment description', async () => {
    await run('s5');
    expect(gemini.reviewCode).toHaveBeenCalledWith('code', 'Task', 'strict', 'Build a todo list', undefined);
  });
});

describe('ai-review worker - the lesson files the teacher picked', () => {
  const file = { name: 'rubric.pdf', url: 'https://c/rubric.pdf', sizeBytes: 10n };
  const withReferences = {
    id: 's6', githubUrl: 'https://github.com/u/r', fileName: null, fileUrl: null,
    assignment: { aiReferenceFiles: [file], title: 'Task', aiInstructions: null, description: 'D' }, student: {},
  };
  const pdf = { name: 'rubric.pdf', mimeType: 'application/pdf', data: 'AAA' };

  beforeEach(() => {
    p.submission.findUnique.mockResolvedValue(withReferences);
    (codeExtraction.fetchGithubCode as any).mockResolvedValue('code');
    (codeExtraction.extractLessonFiles as any).mockResolvedValue({ text: 'notes', inline: [pdf], used: ['rubric.pdf'], skipped: [] });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('reads only the picked files and hands them to the AI with the submission', async () => {
    (gemini.reviewCode as any).mockResolvedValue({ score: 90, codeReview: 'c', verbalReview: 'v' });
    await run('s6');
    expect(codeExtraction.extractLessonFiles).toHaveBeenCalledWith([file]);
    expect(gemini.reviewCode).toHaveBeenCalledWith('code', 'Task', null, 'D', { text: 'notes', attachments: [pdf] });
    expect(p.submission.update.mock.calls.at(-1)[0].data.aiStatus).toBe('done');
  });

  it('reads no lesson file when none was picked', async () => {
    p.submission.findUnique.mockResolvedValue({ ...withReferences, assignment: { ...withReferences.assignment, aiReferenceFiles: [] } });
    (gemini.reviewCode as any).mockResolvedValue({ score: 90, codeReview: 'c', verbalReview: 'v' });
    await run('s6');
    expect(codeExtraction.extractLessonFiles).not.toHaveBeenCalled();
  });

  it('reviews once more without the attached files when Gemini refuses them', async () => {
    (gemini.reviewCode as any)
      .mockRejectedValueOnce(new (gemini as any).GeminiError('bad pdf', 'invalid', false, 400))
      .mockResolvedValueOnce({ score: 80, codeReview: 'c', verbalReview: 'v' });
    await run('s6');
    expect(gemini.reviewCode).toHaveBeenLastCalledWith('code', 'Task', null, 'D', { text: 'notes', attachments: [] });
    expect(p.submission.update.mock.calls.at(-1)[0].data).toMatchObject({ aiStatus: 'done', aiScore: 80 });
  });

  it('does not retry a 400 when no file was attached - it is a real failure', async () => {
    (codeExtraction.extractLessonFiles as any).mockResolvedValue({ text: 'notes', inline: [], used: ['a.docx'], skipped: [] });
    (gemini.reviewCode as any).mockRejectedValue(new (gemini as any).GeminiError('bad', 'invalid', false, 400));
    await expect(run('s6')).rejects.toThrow();
    expect(gemini.reviewCode).toHaveBeenCalledTimes(1);
    expect(p.submission.update.mock.calls.at(-1)[0].data.aiStatus).toBe('error');
  });
});
