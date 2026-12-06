import { describe, it, expect } from 'vitest';
import { safeReturnPath, loginUrlFor, pathAfterLogin, homePathFor } from '@/lib/returnTo';

describe('safeReturnPath', () => {
  it('keeps a path inside the site, with its query and hash', () => {
    expect(safeReturnPath('/student/quiz/abc')).toBe('/student/quiz/abc');
    expect(safeReturnPath('/student/messages?thread=1#top')).toBe('/student/messages?thread=1#top');
  });

  it.each(['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', 'student', '', null, undefined, '/a\nb', '/' + 'a'.repeat(600)])(
    'refuses %j', (value) => expect(safeReturnPath(value)).toBeNull(),
  );

  it('refuses the auth pages, which would send her straight back', () => {
    expect(safeReturnPath('/login')).toBeNull();
    expect(safeReturnPath('/login?next=/x')).toBeNull();
    expect(safeReturnPath('/auth/callback')).toBeNull();
  });
});

describe('loginUrlFor', () => {
  it('carries the page, query and hash as an encoded return address', () => {
    expect(loginUrlFor({ pathname: '/student/quiz/q1', search: '?a=1', hash: '#b' }))
      .toBe('/login?next=%2Fstudent%2Fquiz%2Fq1%3Fa%3D1%23b');
  });

  it('has nothing to carry from the site root or from the login page itself', () => {
    expect(loginUrlFor({ pathname: '/' })).toBe('/login');
    expect(loginUrlFor({ pathname: '/login', search: '?next=%2Fx' })).toBe('/login');
  });
});

describe('pathAfterLogin', () => {
  const student = { role: 'STUDENT', mustChangePassword: false };
  it('goes to the requested page, else to the role home', () => {
    expect(pathAfterLogin(student, '/student/quiz/q1')).toBe('/student/quiz/q1');
    expect(pathAfterLogin(student, null)).toBe('/student');
    expect(pathAfterLogin({ role: 'ADMIN', mustChangePassword: false }, null)).toBe('/teacher');
    expect(homePathFor({ role: 'ADMIN' })).toBe('/teacher');
  });

  it('puts the temporary-password page first and keeps the requested page for after it', () => {
    const temp = { role: 'STUDENT', mustChangePassword: true };
    expect(pathAfterLogin(temp, null)).toBe('/change-password');
    expect(pathAfterLogin(temp, '/student/quiz/q1')).toBe('/change-password?next=%2Fstudent%2Fquiz%2Fq1');
  });
});
