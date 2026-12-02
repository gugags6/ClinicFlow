import Link from "next/link";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { PatientForm } from "@/features/patients/patient-form";
import { requirePermission } from "@/lib/auth/session";

export const metadata = { title: "New patient" };

export default async function NewPatientPage() {
  await requirePermission("patient:write");
  return (
    <>
      <PageHeader
        title="Register patient"
        breadcrumb={<Link href="/patients" className="hover:underline">Patients</Link>}
      />
      <Card className="max-w-3xl">
        <CardBody>
          <PatientForm />
        </CardBody>
      </Card>
    </>
  );
}
