import type { Role } from "@prisma/client";
import { can, type Permission } from "@/lib/permissions";
import type { IconName } from "@/components/ui/icons";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
}

const NAV: (NavItem & { permission: Permission })[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard", permission: "dashboard:view" },
  { href: "/appointments/calendar", label: "Calendar", icon: "calendar", permission: "appointment:read" },
  { href: "/appointments", label: "Appointments", icon: "list", permission: "appointment:read" },
  { href: "/waitlist", label: "Waiting list", icon: "clock", permission: "waitlist:manage" },
  { href: "/patients", label: "Patients", icon: "users", permission: "patient:read" },
  { href: "/professionals", label: "Professionals", icon: "stethoscope", permission: "professional:read" },
  { href: "/specialties", label: "Specialties", icon: "tag", permission: "professional:read" },
  { href: "/rooms", label: "Rooms", icon: "door", permission: "room:read" },
  { href: "/users", label: "Users", icon: "shield", permission: "user:manage" },
];

export function navigationFor(role: Role): NavItem[] {
  return NAV.filter((item) => can(role, item.permission)).map(({ href, label, icon }) => ({ href, label, icon }));
}

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "Administrator",
  RECEPTIONIST: "Receptionist",
  PROFESSIONAL: "Professional",
};
