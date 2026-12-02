import type { Role } from "@prisma/client";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    role: Role;
    clinicId: string;
    professionalId: string | null;
  }

  interface Session {
    user: {
      id: string;
      role: Role;
      clinicId: string;
      professionalId: string | null;
    } & DefaultSession["user"];
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    uid: string;
    role: Role;
    clinicId: string;
    professionalId: string | null;
  }
}
