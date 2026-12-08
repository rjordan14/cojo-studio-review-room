import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { timingSafeEqual } from "node:crypto";
import { findReviewer, testLoginEnabled, TEST_REVIEWERS } from "@/lib/reviewers";

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const providers = [];
if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
  providers.push(Google({ allowDangerousEmailAccountLinking: false }));
}
// Automated-test sign-in. Exists only while E2E_TEST_SECRET is set in the
// environment, and only for the two fixed test reviewers.
if (testLoginEnabled()) {
  providers.push(
    Credentials({
      id: "test",
      name: "Test reviewer",
      credentials: { email: {}, secret: {} },
      authorize: async (c) => {
        const email = String(c?.email || "").toLowerCase();
        const secret = String(c?.secret || "");
        const t = TEST_REVIEWERS.find((r) => r.email === email);
        if (!t || !safeEqual(secret, process.env.E2E_TEST_SECRET || "")) return null;
        return { id: t.email, email: t.email, name: t.name };
      },
    }),
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 30 },
  pages: { signIn: "/signin", error: "/signin" },
  trustHost: true,
  callbacks: {
    // Only the authorized reviewers can sign in at all.
    signIn: async ({ user, account, profile }) => {
      const email = (user?.email || "").toLowerCase();
      if (account?.provider === "google") {
        const verified = (profile as { email_verified?: boolean } | undefined)?.email_verified;
        if (verified === false) return false;
      }
      return !!findReviewer(email);
    },
    jwt: async ({ token, user }) => {
      if (user?.email) token.email = user.email.toLowerCase();
      return token;
    },
    session: async ({ session, token }) => {
      if (session.user && token.email) session.user.email = String(token.email);
      return session;
    },
  },
});
