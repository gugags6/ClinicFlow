import { AppShell } from "@/components/layout/app-shell";
import { navigationFor, ROLE_LABEL } from "@/components/layout/nav";
import { requireActor } from "@/lib/auth/session";
import { clinicService } from "@/services/clinic.service";

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  const clinic = await clinicService.get(actor.clinicId);
  return (
    <AppShell
      nav={navigationFor(actor.role)}
      user={{ name: actor.name, roleLabel: ROLE_LABEL[actor.role] }}
      clinicName={clinic.name}
    >
      {children}
    </AppShell>
  );
}
