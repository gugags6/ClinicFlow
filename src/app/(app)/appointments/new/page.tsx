import Link from "next/link";
import { Alert, Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { AppointmentForm } from "@/features/appointments/appointment-form";
import { loadSchedulingData } from "@/features/appointments/scheduling-data";
import { requirePermission } from "@/lib/auth/session";
import { isValidDateString, isValidTimeString, minutesToTime, timeToMinutes, todayDateString } from "@/lib/time";
import { param } from "@/lib/utils";
import { patientService } from "@/services/patient.service";

export const metadata = { title: "New appointment" };

export default async function NewAppointmentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requirePermission("appointment:write");
  const sp = await searchParams;
  const data = await loadSchedulingData(actor);

  // Prefill from links such as the calendar ("click a slot") or a patient profile.
  const patientId = param(sp.patientId);
  const initialPatient = patientId
    ? await patientService
        .get(actor, patientId)
        .then((p) => ({ id: p.id, fullName: p.fullName, phone: p.phone }))
        .catch(() => null)
    : null;
  const date = param(sp.date);
  const start = param(sp.start);
  const professionalId = param(sp.professionalId);
  const professional = data.professionals.find((p) => p.id === professionalId);
  const startTime = start && isValidTimeString(start) ? start : "";
  const end = startTime && professional ? timeToMinutes(startTime) + professional.defaultDurationMinutes : null;
  const endTime = end !== null && end < 1440 ? minutesToTime(end) : "";

  return (
    <>
      <PageHeader
        title="Schedule appointment"
        breadcrumb={<Link href="/appointments" className="hover:underline">Appointments</Link>}
      />
      <Card className="max-w-4xl">
        <CardBody>
          {data.professionals.length === 0 ? (
            <Alert tone="warning" title="No active professionals">
              Register a professional and configure their working hours before scheduling appointments.
            </Alert>
          ) : (
            <AppointmentForm
              mode={{ kind: "create", initialPatient }}
              professionals={data.professionals}
              rooms={data.rooms}
              timeZone={data.timeZone}
              defaultValues={{
                patientId: initialPatient?.id ?? "",
                professionalId: professional?.id ?? "",
                roomId: "",
                date: date && isValidDateString(date) ? date : todayDateString(data.timeZone),
                startTime,
                endTime,
                type: "",
                notes: "",
              }}
            />
          )}
        </CardBody>
      </Card>
    </>
  );
}
