import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import passport from 'passport';
import { MulterError } from 'multer';
import { generalRateLimit } from './middleware/rateLimit';
import { originGuard } from './middleware/originGuard';
import { configurePassport } from './config/passport';
import { GENERIC_SERVER_ERROR } from './utils/http';

const MULTER_MESSAGES: Record<string, string> = {
  LIMIT_FILE_SIZE: 'הקובץ גדול מדי',
  LIMIT_FILE_COUNT: 'נבחרו יותר מדי קבצים',
  LIMIT_UNEXPECTED_FILE: 'הקובץ לא נקלט. אנא נסו שוב עם קובץ אחר.',
};

import authRoutes from './routes/auth.routes';
import groupRoutes from './routes/groups.routes';
import courseRoutes from './routes/courses.routes';
import lessonRoutes from './routes/lessons.routes';
import assignmentRoutes from './routes/assignments.routes';
import submissionRoutes from './routes/submissions.routes';
import gradeRoutes from './routes/grades.routes';
import quizRoutes from './routes/quizzes.routes';
import messageRoutes from './routes/messages.routes';
import aiUsageRoutes from './routes/ai-usage.routes';
import studentRoutes from './routes/students.routes';
import filesRoutes from './routes/files.routes';
import contentRoutes from './routes/content.routes';
import attendanceRoutes from './routes/attendance.routes';
import siteRoutes from './routes/site.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1); // nginx reverse proxy
  // Frontend and API are on different origins in production, so the default
  // Cross-Origin-Resource-Policy: same-origin blocks the frontend from loading
  // this server's own resources (file previews, downloads) in <img>/<audio>/
  // <video>/<iframe>. 'cross-origin' only relaxes that one header — every other
  // helmet protection (including the CSP frame-ancestors clickjacking guard) is
  // untouched.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({
    origin: process.env.FRONTEND_URL,
    credentials: true,
    // Downloads are named by the server (course and group); the page reads the name from here.
    exposedHeaders: ['Content-Disposition'],
  }));
  app.use(originGuard(process.env.FRONTEND_URL));
  // Text fields may hold pictures inlined as base64 (pasted, or from content
  // saved before Word images were uploaded separately); the 100KB default
  // refused to save such an assignment.
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  // Lightweight liveness probe — no auth, no DB — so an external keep-alive
  // pinger (and the client's warm-up call) can wake a spun-down free-tier
  // instance and confirm it's up without doing any real work. Kept before the
  // rate limiter so frequent pings are never throttled.
  app.get('/api/health', (_req, res) => {
    res.json({ success: true, data: { status: 'ok', uptime: process.uptime() } });
  });

  app.use(generalRateLimit);

  configurePassport(passport);
  app.use(passport.initialize());

  app.use('/api/auth', authRoutes);
  app.use('/api/groups', groupRoutes);
  app.use('/api/courses', courseRoutes);
  app.use('/api/courses', lessonRoutes);
  app.use('/api/lessons', lessonRoutes);
  app.use('/api/lessons', assignmentRoutes);
  app.use('/api/assignments', assignmentRoutes);
  app.use('/api/assignments', submissionRoutes);
  app.use('/api/submissions', submissionRoutes);
  app.use('/api/submissions', gradeRoutes);
  app.use('/api/grades', gradeRoutes);
  app.use('/api/lessons', quizRoutes);
  app.use('/api/messages', messageRoutes);
  app.use('/api/ai-usage', aiUsageRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/files', filesRoutes);
  app.use('/api/content', contentRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/site', siteRoutes);

  // Safety net: anything that escapes a controller's try/catch (or is thrown
  // synchronously by a route) lands here. Log the real error, return a generic
  // message so no internal detail (DB, keys, stack) ever reaches the client.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (err instanceof MulterError) {
      const message = MULTER_MESSAGES[err.code] ?? 'ההעלאה נכשלה. אנא בדקו את הקובץ ונסו שוב.';
      res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ success: false, error: message });
      return;
    }
    // body-parser failures: a body over the size limit, or JSON that does not parse.
    if (err?.type === 'entity.too.large') {
      res.status(413).json({ success: false, error: 'התוכן שנשלח גדול מדי' });
      return;
    }
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ success: false, error: 'הבקשה לא תקינה' });
      return;
    }
    console.error('[unhandled]', err);
    res.status(500).json({ success: false, error: GENERIC_SERVER_ERROR });
  });

  return app;
}
