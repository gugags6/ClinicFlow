import Link from "next/link";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { ProfessionalForm } from "@/features/professionals/professional-form";
import { requirePermission } from "@/lib/auth/session";
import { handlePageError } from "@/lib/page-errors";
import { professionalService, specialtyService } from "@/services/professional.service";

export const metadata = { title: "Edit professional" };

export default async function EditProfessionalPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("professional:write");
  const { id } = await params;
  const [professional, specialties] = await Promise.all([
    professionalService.get(actor, id).catch(handlePageError),
    specialtyService.list(actor),
  ]);

  return (
    <>
      <PageHeader
        title={`Edit ${professional.user.name}`}
        breadcrumb={
          <>
            <Link href="/professionals" className="hover:underline">Professionals</Link> /{" "}
            <Link href={`/professionals/${id}`} className="hover:underline">{professional.user.name}</Link>
          </>
        }
      />
      <Card className="max-w-4xl">
        <CardBody>
          <ProfessionalForm
            professionalId={id}
            specialties={specialties.map((s) => ({ id: s.id, name: s.name }))}
            defaultValues={{
              name: professional.user.name,
              email: professional.user.email,
              licenseNumber: professional.licenseNumber ?? "",
              phone: professional.phone ?? "",
              bio: professional.bio ?? "",
              defaultDurationMinutes: professional.defaultDurationMinutes,
              specialtyIds: professional.specialties.map((s) => s.id),
              isActive: professional.user.isActive,
            }}
          />
        </CardBody>
      </Card>
    </>
  );
}
