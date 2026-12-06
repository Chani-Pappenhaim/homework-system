import { describe, it, expect, vi, afterEach } from 'vitest';
import { getRepoStatus, getTagStatus, githubHeaders, normalizeRepoName, parseRepoRef } from '../../src/utils/github';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('normalizeRepoName', () => {
  it('keeps a bare repo name', () => {
    expect(normalizeRepoName('  my-repo ')).toBe('my-repo');
  });
  it('extracts the repo from a pasted URL', () => {
    expect(normalizeRepoName('https://github.com/dina/my-repo.git')).toBe('my-repo');
    expect(normalizeRepoName('github.com/dina/my-repo/')).toBe('my-repo');
  });
  it('takes the last segment of owner/repo', () => {
    expect(normalizeRepoName('dina/my-repo')).toBe('my-repo');
  });
});

describe('getRepoStatus', () => {
  it('maps 200 to exists and 404 to missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: true, status: 200 }).mockResolvedValueOnce({ ok: false, status: 404 }));
    expect(await getRepoStatus('dina', 'a')).toBe('exists');
    expect(await getRepoStatus('dina', 'b')).toBe('missing');
  });
  it('checks the public repo page when the API is rate-limited', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 403 }).mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce({ ok: false, status: 429 }).mockResolvedValueOnce({ ok: false, status: 404 });
    vi.stubGlobal('fetch', fetchMock);
    expect(await getRepoStatus('dina', 'a')).toBe('exists');
    expect(fetchMock.mock.calls[1][0]).toBe('https://github.com/dina/a');
    expect(await getRepoStatus('dina', 'b')).toBe('missing');
  });
  it('is unknown only when both the API and the public page fail', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 403 }).mockRejectedValueOnce(new Error('blocked'))
      .mockRejectedValueOnce(new Error('blocked')).mockResolvedValueOnce({ ok: false, status: 503 }));
    expect(await getRepoStatus('dina', 'a')).toBe('unknown');
    expect(await getRepoStatus('dina', 'b')).toBe('unknown');
  });
});

describe('githubHeaders', () => {
  it('sends no Authorization header without any credentials', () => {
    vi.stubEnv('GITHUB_TOKEN', '');
    vi.stubEnv('GITHUB_CLIENT_ID', '');
    vi.stubEnv('GITHUB_CLIENT_SECRET', '');
    expect(githubHeaders().Authorization).toBeUndefined();
  });
  it('falls back to the OAuth app credentials as Basic auth', () => {
    vi.stubEnv('GITHUB_TOKEN', '');
    vi.stubEnv('GITHUB_CLIENT_ID', 'cid');
    vi.stubEnv('GITHUB_CLIENT_SECRET', 'secret');
    expect(githubHeaders().Authorization).toBe(`Basic ${Buffer.from('cid:secret').toString('base64')}`);
  });
  it('authenticates with GITHUB_TOKEN when set', () => {
    vi.stubEnv('GITHUB_TOKEN', 'ghp_test');
    expect(githubHeaders().Authorization).toBe('Bearer ghp_test');
  });
});

describe('parseRepoRef', () => {
  it('reads a bare name, owner/repo and a pasted link', () => {
    expect(parseRepoRef(' my-repo ')).toEqual({ repo: 'my-repo' });
    expect(parseRepoRef('dina/my-repo')).toEqual({ owner: 'dina', repo: 'my-repo' });
    expect(parseRepoRef('https://github.com/dina/my-repo.git/')).toEqual({ owner: 'dina', repo: 'my-repo' });
    expect(parseRepoRef('github.com/dina/my-repo/tree/main')).toEqual({ owner: 'dina', repo: 'my-repo' });
  });

  it('rejects text that cannot be a repo', () => {
    expect(parseRepoRef('')).toBeNull();
    expect(parseRepoRef('my repo')).toBeNull();
    expect(parseRepoRef('a/b/c')).toBeNull();
    expect(parseRepoRef('https://gitlab.com/dina/x')).toBeNull();
  });
});

describe('getTagStatus', () => {
  it('asks GitHub for the tag ref and maps the answer', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({ ok: false, status: 403 });
    vi.stubGlobal('fetch', fetchMock);
    expect(await getTagStatus('dina', 'a', 'part1')).toBe('exists');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.github.com/repos/dina/a/git/ref/tags/part1');
    expect(await getTagStatus('dina', 'a', 'part2')).toBe('missing');
    expect(await getTagStatus('dina', 'a', 'part3')).toBe('unknown');
  });
});
