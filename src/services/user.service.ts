import { validate } from "@/lib/validation";
import { transaction } from "@/lib/transaction";
import bcrypt from "bcryptjs";
import { BusinessRuleError, NotFoundError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { userRepository } from "@/repositories/user.repository";
import { createUserSchema, loginSchema } from "@/schemas/user";
import { recordActivity } from "./activity.service";
import type { Actor } from "@/types";

const BCRYPT_ROUNDS = 12;
// Compared against when the email is unknown, so login timing does not reveal which emails exist.
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= bcrypt.hash("clinicflow-timing-equaliser", BCRYPT_ROUNDS));

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export const userService = {
  /** Verifies credentials. Returns null for unknown, inactive or wrong-password accounts. */
  async authenticate(rawEmail: unknown, rawPassword: unknown) {
    const parsed = loginSchema.safeParse({ email: rawEmail, password: rawPassword });
    if (!parsed.success) return null;
    const { email, password } = parsed.data;

    const user = await userRepository.findByEmail(email);
    const valid = await bcrypt.compare(password, user?.passwordHash ?? (await getDummyHash()));
    if (!user || !valid || !user.isActive) return null;

    await userRepository.update(user.id, { lastLoginAt: new Date() });
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      clinicId: user.clinicId,
      professionalId: user.professional?.id ?? null,
    };
  },

  /** Resolves the current, active actor for a session user id (null when deactivated or deleted). */
  async resolveActor(userId: string): Promise<Actor | null> {
    const user = await userRepository.findById(userId);
    if (!user || !user.isActive) return null;
    return {
      userId: user.id,
      clinicId: user.clinicId,
      role: user.role,
      name: user.name,
      professionalId: user.professional?.id ?? null,
    };
  },

  list(actor: Actor) {
    assertCan(actor, "user:manage");
    return userRepository.list(actor.clinicId);
  },

  async create(actor: Actor, input: unknown) {
    assertCan(actor, "user:manage");
    const data = validate(createUserSchema, input);
    const passwordHash = await hashPassword(data.password);
    return transaction(async (tx) => {
      const user = await userRepository.create(
        { clinicId: actor.clinicId, name: data.name, email: data.email, role: data.role, passwordHash },
        tx,
      );
      await recordActivity(
        actor,
        { action: "user.created", entityType: "User", entityId: user.id, summary: `Created ${data.role.toLowerCase()} account for ${data.name}` },
        tx,
      );
      return user;
    });
  },

  async setActive(actor: Actor, userId: string, isActive: boolean) {
    assertCan(actor, "user:manage");
    if (userId === actor.userId && !isActive) {
      throw new BusinessRuleError("You cannot deactivate your own account.");
    }
    return transaction(async (tx) => {
      const user = await userRepository.findById(userId, tx);
      if (!user || user.clinicId !== actor.clinicId) throw new NotFoundError("User");
      if (!isActive && user.role === "ADMIN" && user.isActive) {
        const admins = await userRepository.countActiveAdmins(actor.clinicId, tx);
        if (admins <= 1) throw new BusinessRuleError("At least one active administrator is required.");
      }
      const updated = await userRepository.update(userId, { isActive }, tx);
      await recordActivity(
        actor,
        {
          action: isActive ? "user.activated" : "user.deactivated",
          entityType: "User",
          entityId: userId,
          summary: `${isActive ? "Activated" : "Deactivated"} account of ${user.name}`,
        },
        tx,
      );
      return updated;
    });
  },
};
