import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, DescriptionList, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { StatusActions } from "@/features/appointments/status-actions";
import {
  ACTION_PERMISSION,
  RESCHEDULABLE_STATUSES,
  TERMINAL_STATUSES,
  availableActions,
} from "@/domain/appointment-status";
import { requirePermission } from "@/lib/auth/session";
import { handlePageError } from "@/lib/page-errors";
import { can, isScopedToOwnSchedule } from "@/lib/permissions";
import { formatDateLong, formatDateTime, toDateString, toTimeString } from "@/lib/time";
import { APPOINTMENT_TYPE_LABEL } from "@/schemas/appointment";
import { activityService } from "@/services/activity.service";
import { appointmentService } from "@/services/appointment.service";
import { clinicService } from "@/services/clinic.service";
import { notificationService } from "@/services/notification.service";
import { Badge, type BadgeTone } from "@/components/ui/primitives";

const NOTIFICATION_TONE: Record<string, BadgeTone> = { PENDING: "blue", PROCESSING: "amber", SENT: "green", FAILED: "red", CANCELLED: "slate" };
const NOTIFICATION_LABEL: Record<string, string> = {
  APPOINTMENT_SCHEDULED: "Booking confirmation",
  APPOINTMENT_RESCHEDULED: "Reschedule notice",
  APPOINTMENT_CANCELLED: "Cancellation notice",
  APPOINTMENT_REMINDER: "24 h reminder",
};

export const metadata = { title: "Appointment" };

export default async function AppointmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("appointment:read");
  const { id } = await params;
  const [appointment, timeZone] = await Promise.all([
    appointmentService.get(actor, id).catch(handlePageError),
    clinicService.getTimezone(actor.clinicId),
  ]);
  const [history, notifications] = can(actor.role, "activity:read")
    ? await Promise.all([
        activityService.listForEntity(actor, "Appointment", id),
        notificationService.listForAppointment(actor, id),
      ])
    : [null, null];

  const ownsAppointment = !isScopedToOwnSchedule(actor) || appointment.professionalId === actor.professionalId;
  const actions = ownsAppointment
    ? availableActions(appointment.status).filter((a) => can(actor.role, ACTION_PERMISSION[a]))
    : [];
  const canWrite = can(actor.role, "appointment:write");
  const timestamps = [
    { label: "Confirmed", at: appointment.confirmedAt },
    { label: "Checked in", at: appointment.checkedInAt },
    { label: "Started", at: appointment.startedAt },
    { label: "Completed", at: appointment.completedAt },
    { label: "Cancelled", at: appointment.cancelledAt },
  ].filter((t) => t.at);

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {appointment.patient.fullName}
            <span data-testid="appointment-status">
              <StatusBadge status={appointment.status} />
            </span>
          </span>
        }
        description={`${formatDateLong(toDateString(appointment.startsAt, timeZone))}, ${toTimeString(appointment.startsAt, timeZone)}–${toTimeString(appointment.endsAt, timeZone)} (${timeZone})`}
        breadcrumb={<Link href="/appointments" className="hover:underline">Appointments</Link>}
        actions={
          canWrite && (
            <>
              {!TERMINAL_STATUSES.includes(appointment.status) && (
                <ButtonLink href={`/appointments/${id}/edit`} variant="secondary">
                  Edit details
                </ButtonLink>
              )}
              {RESCHEDULABLE_STATUSES.includes(appointment.status) && (
                <ButtonLink href={`/appointments/${id}/reschedule`} variant="secondary">
                  Reschedule
                </ButtonLink>
              )}
            </>
          )
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {actions.length > 0 && (
            <Card>
              <CardHeader title="Workflow" description="Move the appointment through its lifecycle" />
              <CardBody>
                <StatusActions appointmentId={id} actions={actions} />
              </CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Details" />
            <CardBody className="space-y-5">
              <DescriptionList
                items={[
                  {
                    label: "Patient",
                    value: (
                      <Link href={`/patients/${appointment.patient.id}`} className="text-brand-700 hover:underline">
                        {appointment.patient.fullName}
                      </Link>
                    ),
                  },
                  { label: "Patient phone", value: appointment.patient.phone },
                  {
                    label: "Professional",
                    value: (
                      <Link href={`/professionals/${appointment.professional.id}`} className="text-brand-700 hover:underline">
                        {appointment.professional.user.name}
                      </Link>
                    ),
                  },
                  { label: "Type", value: APPOINTMENT_TYPE_LABEL[appointment.type] },
                  {
                    label: "Room",
                    value: appointment.room ? (
                      <Link href={`/rooms/${appointment.room.id}`} className="text-brand-700 hover:underline">
                        {appointment.room.name}
                      </Link>
                    ) : null,
                  },
                  { label: "Created by", value: appointment.createdBy?.name },
                ]}
              />
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Administrative notes</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{appointment.notes ?? <span className="text-slate-400">—</span>}</p>
              </div>
              {appointment.cancellationReason && (
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Cancellation reason</p>
                  <p className="mt-1 text-sm text-red-700">{appointment.cancellationReason}</p>
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Timeline" />
            <CardBody>
              <ul className="space-y-2 text-sm">
                <li className="flex justify-between gap-3">
                  <span className="text-slate-500">Created</span>
                  <span>{formatDateTime(appointment.createdAt, timeZone)}</span>
                </li>
                {timestamps.map((t) => (
                  <li key={t.label} className="flex justify-between gap-3">
                    <span className="text-slate-500">{t.label}</span>
                    <span>{formatDateTime(t.at!, timeZone)}</span>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
          {notifications && (
            <Card>
              <CardHeader title="Patient notifications" description="Queued in PostgreSQL, delivered by the background worker (mock email/SMS)" />
              {notifications.length === 0 ? (
                <p className="px-5 py-4 text-sm text-slate-500">No notifications.</p>
              ) : (
                <ul className="divide-y divide-slate-100" data-testid="notifications">
                  {notifications.map((n) => (
                    <li key={n.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="text-slate-800">
                          {NOTIFICATION_LABEL[n.type]} · {n.channel === "EMAIL" ? "Email" : "SMS"}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {n.recipient} · {n.status === "SENT" && n.sentAt ? `sent ${formatDateTime(n.sentAt, timeZone)}` : `due ${formatDateTime(n.runAt, timeZone)}`}
                          {n.lastError ? ` · ${n.lastError}` : ""}
                        </p>
                      </div>
                      <Badge tone={NOTIFICATION_TONE[n.status] ?? "slate"}>{n.status.toLowerCase()}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {history && (
            <Card>
              <CardHeader title="Activity" />
              <ol className="divide-y divide-slate-100">
                {history.map((h) => (
                  <li key={h.id} className="px-5 py-3">
                    <p className="text-sm text-slate-800">{h.summary}</p>
                    <p className="text-xs text-slate-500">
                      {h.actor?.name ?? "System"} · {formatDateTime(h.createdAt, timeZone)}
                    </p>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
