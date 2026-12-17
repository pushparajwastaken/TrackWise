import NextAuth from "next-auth";
import { pool } from "../../../../lib/db";
import { AuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
export const authOptions: AuthOptions = {
  pages: {
    signIn: "/",
  },
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLECLIENT_ID ?? "",
      clientSecret: process.env.GOOGLECLIENT_SECRET ?? "",
    }),
  ],
  callbacks: {
    async signIn({ user, profile }) {
      // Accounts are matched by email, so only trust one Google has verified.
      const verified = (profile as { email_verified?: boolean } | undefined)?.email_verified;
      if (verified !== true || !user.email) return false;

      // Does nothing for a returning user, or when a simultaneous first
      // sign-in has just created the same one.
      await pool.query(
        `INSERT INTO users (id, name, email, budget)
         VALUES ($1, $2, $3, 0)
         ON CONFLICT (email) DO NOTHING`,
        [crypto.randomUUID(), user.name, user.email],
      );
      return true;
    },
    async jwt({ token }) {
      // Look the user up once (normally right after signIn); later calls reuse the token's userId.
      if (!token.userId && token.email) {
        const result = await pool.query(`SELECT id FROM users WHERE email = $1`, [
          token.email,
        ]);
        if (result.rows.length > 0) {
          token.userId = result.rows[0].id;
        }
      }

      return token;
    },
    async session({ session, token }) {
      session.user.id = token.userId;
      return session;
    },
  },
};

export const handler = NextAuth(authOptions);
export { handler as GET, handler as POST };
