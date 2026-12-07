import { PassportStatic } from 'passport';
import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as GitHubStrategy } from 'passport-github2';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import bcrypt from 'bcryptjs';
import { findUserByEmail } from '../services/auth.service';
import { signInWithProvider } from '../services/oauth-login.service';

export function configurePassport(passport: PassportStatic) {
  passport.use(
    new LocalStrategy({ usernameField: 'email' }, async (email, password, done) => {
      try {
        const user = await findUserByEmail(email);
        if (!user) return done(null, false, { message: 'Invalid credentials' });
        if (!user.password) return done(null, false, { message: 'Use OAuth to login' });

        const valid = await bcrypt.compare(password, user.password);
        if (!valid) return done(null, false, { message: 'Invalid credentials' });

        return done(null, user);
      } catch (err) {
        return done(err);
      }
    })
  );

  if (process.env.GITHUB_CLIENT_ID) {
    passport.use(
      new GitHubStrategy(
        {
          clientID: process.env.GITHUB_CLIENT_ID!,
          clientSecret: process.env.GITHUB_CLIENT_SECRET!,
          callbackURL: process.env.GITHUB_CALLBACK_URL!,
          scope: ['user:email'],
        },
        async (_accessToken: string, _refreshToken: string, profile: any, done: any) => {
          try {
            const result = await signInWithProvider('github', profile);
            // A refusal carries its reason so the login page can explain it.
            if (!result.ok) return done(null, false, { message: result.reason });
            return done(null, result.user);
          } catch (err) {
            return done(err);
          }
        }
      )
    );
  }

  if (process.env.GOOGLE_CLIENT_ID) {
    passport.use(
      new GoogleStrategy(
        {
          clientID: process.env.GOOGLE_CLIENT_ID!,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
          callbackURL: process.env.GOOGLE_CALLBACK_URL!,
        },
        async (_accessToken: string, _refreshToken: string, profile: any, done: any) => {
          try {
            const result = await signInWithProvider('google', profile);
            // A refusal carries its reason so the login page can explain it.
            if (!result.ok) return done(null, false, { message: result.reason });
            return done(null, result.user);
          } catch (err) {
            return done(err);
          }
        }
      )
    );
  }
}
