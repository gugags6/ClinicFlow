import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { userService } from "@/services/user.service";

/**
 * Auth.js configuration: email/password credentials with a stateless JWT session. The token only
 * carries identifiers; role and active status are re-read from the database on every request
 * (see lib/auth/session.ts), so deactivation and role changes take effect immediately.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  pages: { signIn: "/login" },
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 }, // one working shift
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      authorize: async (credentials) => userService.authenticate(credentials?.email, credentials?.password),
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.uid = user.id!;
        token.role = user.role;
        token.clinicId = user.clinicId;
        token.professionalId = user.professionalId;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.uid;
      session.user.role = token.role;
      session.user.clinicId = token.clinicId;
      session.user.professionalId = token.professionalId;
      return session;
    },
  },
});
