import Link from "next/link";
import { Alert, Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { AppointmentDetailsForm } from "@/features/appointments/details-form";
import { TERMINAL_STATUSES } from "@/domain/appointment-status";
import { requirePermission } from "@/lib/auth/session";
import { handlePageError } from "@/lib/page-errors";
import { appointmentService } from "@/services/appointment.service";
import { roomService } from "@/services/room.service";

export const metadata = { title: "Edit appointment" };

export default async function EditAppointmentPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("appointment:write");
  const { id } = await params;
  const [appointment, rooms] = await Promise.all([
    appointmentService.get(actor, id).catch(handlePageError),
    roomService.listActive(actor),
  ]);
  // Keep the currently assigned room selectable even if it was deactivated since.
  const roomOptions = rooms.map((r) => ({ id: r.id, name: r.name }));
  if (appointment.room && !roomOptions.some((r) => r.id === appointment.room!.id)) roomOptions.unshift(appointment.room);

  return (
    <>
      <PageHeader
        title="Edit appointment details"
        breadcrumb={
          <>
            <Link href="/appointments" className="hover:underline">Appointments</Link> /{" "}
            <Link href={`/appointments/${id}`} className="hover:underline">{appointment.patient.fullName}</Link>
          </>
        }
        description="To change the date, time or professional, use Reschedule."
      />
      <Card className="max-w-3xl">
        <CardBody>
          {TERMINAL_STATUSES.includes(appointment.status) ? (
            <Alert tone="warning">This appointment is closed and can no longer be edited.</Alert>
          ) : (
            <AppointmentDetailsForm
              appointmentId={id}
              rooms={roomOptions}
              defaultValues={{ roomId: appointment.roomId ?? "", type: appointment.type, notes: appointment.notes ?? "" }}
            />
          )}
        </CardBody>
      </Card>
    </>
  );
}
