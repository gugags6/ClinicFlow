import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Card, CardBody, CardHeader, DescriptionList, EmptyState, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { requirePermission } from "@/lib/auth/session";
import { handlePageError } from "@/lib/page-errors";
import { can } from "@/lib/permissions";
import { formatDateTime, minutesToTime, todayDateString, toTimeString, WEEKDAY_NAMES } from "@/lib/time";
import { appointmentService } from "@/services/appointment.service";
import { clinicService } from "@/services/clinic.service";
import { professionalService } from "@/services/professional.service";

export const metadata = { title: "Professional" };

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export default async function ProfessionalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("professional:read");
  const { id } = await params;
  const [professional, timeZone] = await Promise.all([
    professionalService.get(actor, id).catch(handlePageError),
    clinicService.getTimezone(actor.clinicId),
  ]);

  // Upcoming schedule is visible to staff and to the professional themself.
  const showSchedule = can(actor.role, "appointment:write") || actor.professionalId === id;
  const upcoming = showSchedule
    ? await appointmentService.list(actor, { professionalId: id, from: todayDateString(timeZone), pageSize: 8 })
    : null;

  return (
    <>
      <PageHeader
        title={professional.user.name}
        breadcrumb={<Link href="/professionals" className="hover:underline">Professionals</Link>}
        actions={
          <>
            {can(actor.role, "availability:write") && (
              <ButtonLink href={`/professionals/${id}/availability`} variant="secondary">
                Working hours
              </ButtonLink>
            )}
            {can(actor.role, "professional:write") && <ButtonLink href={`/professionals/${id}/edit`}>Edit</ButtonLink>}
          </>
        }
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Profile" action={professional.user.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>} />
          <CardBody className="space-y-5">
            <DescriptionList
              items={[
                { label: "Email", value: professional.user.email },
                { label: "Phone", value: professional.phone },
                { label: "License number", value: professional.licenseNumber },
                { label: "Default duration", value: `${professional.defaultDurationMinutes} minutes` },
                {
                  label: "Specialties",
                  value: professional.specialties.length ? (
                    <span className="flex flex-wrap gap-1">
                      {professional.specialties.map((s) => (
                        <Badge key={s.id}>{s.name}</Badge>
                      ))}
                    </span>
                  ) : null,
                },
              ]}
            />
            {professional.bio && <p className="whitespace-pre-wrap text-sm text-slate-700">{professional.bio}</p>}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Working hours" description={timeZone} />
          <CardBody>
            <ul className="space-y-2 text-sm" data-testid="working-hours">
              {DAY_ORDER.map((d) => {
                const windows = professional.availability.filter((a) => a.weekday === d);
                return (
                  <li key={d} className="flex justify-between gap-4">
                    <span className="font-medium text-slate-700">{WEEKDAY_NAMES[d]}</span>
                    <span className={windows.length ? "text-slate-900" : "text-slate-400"}>
                      {windows.length
                        ? windows.map((w) => `${minutesToTime(w.startMinute)}–${w.endMinute === 1440 ? "24:00" : minutesToTime(w.endMinute)}`).join(", ")
                        : "Off"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardBody>
        </Card>

        {upcoming && (
          <Card className="xl:col-span-3">
            <CardHeader title="Schedule from today" description={`${upcoming.total} appointment(s)`} />
            {upcoming.items.length === 0 ? (
              <EmptyState title="No appointments scheduled" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {upcoming.items.map((a) => (
                  <li key={a.id}>
                    <Link href={`/appointments/${a.id}`} className="flex flex-wrap items-center gap-4 px-5 py-3 hover:bg-slate-50">
                      <span className="w-48 text-sm font-medium">
                        {formatDateTime(a.startsAt, timeZone)}–{toTimeString(a.endsAt, timeZone)}
                      </span>
                      <span className="flex-1 text-sm text-slate-700">{a.patient.fullName}</span>
                      <StatusBadge status={a.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
