import { Card, CardBody, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { SpecialtyForm, SpecialtyRowActions } from "@/features/professionals/specialty-manager";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/permissions";
import { specialtyService } from "@/services/professional.service";

export const metadata = { title: "Specialties" };

export default async function SpecialtiesPage() {
  const actor = await requirePermission("professional:read");
  const specialties = await specialtyService.list(actor);
  const canWrite = can(actor.role, "specialty:write");

  return (
    <>
      <PageHeader title="Specialties" description="Medical specialties offered by the clinic" />
      {canWrite && (
        <Card className="mb-6">
          <CardHeader title="Add specialty" />
          <CardBody>
            <SpecialtyForm />
          </CardBody>
        </Card>
      )}
      <Card>
        {specialties.length === 0 ? (
          <EmptyState title="No specialties yet" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {specialties.map((s) => (
              <li key={s.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">{s.name}</p>
                  <p className="text-sm text-slate-500">
                    {s.description ? `${s.description} · ` : ""}
                    {s._count.professionals} professional(s)
                  </p>
                </div>
                {canWrite && (
                  <div className="sm:min-w-[24rem]">
                    <SpecialtyRowActions
                      specialty={{ id: s.id, name: s.name, description: s.description, professionalCount: s._count.professionals }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
