import Link from "next/link";
import { Alert, Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { AppointmentForm } from "@/features/appointments/appointment-form";
import { loadSchedulingData } from "@/features/appointments/scheduling-data";
import { RESCHEDULABLE_STATUSES, STATUS_LABEL } from "@/domain/appointment-status";
import { requirePermission } from "@/lib/auth/session";
import { handlePageError } from "@/lib/page-errors";
import { appointmentService } from "@/services/appointment.service";

export const metadata = { title: "Reschedule appointment" };

export default async function RescheduleAppointmentPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("appointment:write");
  const { id } = await params;
  const [appointment, data] = await Promise.all([
    appointmentService.get(actor, id).catch(handlePageError),
    loadSchedulingData(actor),
  ]);
  const slot = appointmentService.toSlotFields(appointment, data.timeZone);

  return (
    <>
      <PageHeader
        title="Reschedule appointment"
        description={`${appointment.patient.fullName} · currently ${slot.date} ${slot.startTime}–${slot.endTime} with ${appointment.professional.user.name}`}
        breadcrumb={
          <>
            <Link href="/appointments" className="hover:underline">Appointments</Link> /{" "}
            <Link href={`/appointments/${id}`} className="hover:underline">{appointment.patient.fullName}</Link>
          </>
        }
      />
      <Card className="max-w-4xl">
        <CardBody>
          {!RESCHEDULABLE_STATUSES.includes(appointment.status) ? (
            <Alert tone="warning">
              Appointments that are {STATUS_LABEL[appointment.status].toLowerCase()} cannot be rescheduled.
            </Alert>
          ) : (
            <AppointmentForm
              mode={{ kind: "reschedule", appointmentId: id }}
              professionals={data.professionals}
              rooms={data.rooms}
              timeZone={data.timeZone}
              defaultValues={{
                patientId: appointment.patientId,
                professionalId: appointment.professionalId,
                roomId: appointment.roomId ?? "",
                ...slot,
                type: appointment.type,
                notes: appointment.notes ?? "",
              }}
            />
          )}
        </CardBody>
      </Card>
    </>
  );
}
