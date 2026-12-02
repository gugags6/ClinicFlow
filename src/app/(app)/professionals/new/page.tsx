import Link from "next/link";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { ProfessionalForm } from "@/features/professionals/professional-form";
import { requirePermission } from "@/lib/auth/session";
import { specialtyService } from "@/services/professional.service";

export const metadata = { title: "New professional" };

export default async function NewProfessionalPage() {
  const actor = await requirePermission("professional:write");
  const specialties = await specialtyService.list(actor);
  return (
    <>
      <PageHeader
        title="Register professional"
        breadcrumb={<Link href="/professionals" className="hover:underline">Professionals</Link>}
        description="Working hours can be configured after registration."
      />
      <Card className="max-w-4xl">
        <CardBody>
          <ProfessionalForm specialties={specialties.map((s) => ({ id: s.id, name: s.name }))} />
        </CardBody>
      </Card>
    </>
  );
}
