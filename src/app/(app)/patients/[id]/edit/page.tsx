import Link from "next/link";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { PatientForm } from "@/features/patients/patient-form";
import { requirePermission } from "@/lib/auth/session";
import { handlePageError } from "@/lib/page-errors";
import { patientService } from "@/services/patient.service";

export const metadata = { title: "Edit patient" };

export default async function EditPatientPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("patient:write");
  const { id } = await params;
  const patient = await patientService.get(actor, id).catch(handlePageError);

  return (
    <>
      <PageHeader
        title={`Edit ${patient.fullName}`}
        breadcrumb={
          <>
            <Link href="/patients" className="hover:underline">Patients</Link> /{" "}
            <Link href={`/patients/${id}`} className="hover:underline">{patient.fullName}</Link>
          </>
        }
      />
      <Card className="max-w-3xl">
        <CardBody>
          <PatientForm
            patientId={id}
            defaultValues={{
              fullName: patient.fullName,
              email: patient.email ?? "",
              phone: patient.phone,
              dateOfBirth: patient.dateOfBirth.toISOString().slice(0, 10),
              notes: patient.notes ?? "",
            }}
          />
        </CardBody>
      </Card>
    </>
  );
}
