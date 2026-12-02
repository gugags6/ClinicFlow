import Link from "next/link";
import type { AppointmentStatus } from "@prisma/client";
import { ButtonLink } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icons";
import { Card, CardBody, CardHeader, EmptyState, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { STATUS_LABEL } from "@/domain/appointment-status";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/permissions";
import { formatDateLong, formatDateTime, toTimeString } from "@/lib/time";
import { dashboardService } from "@/services/dashboard.service";

export const metadata = { title: "Dashboard" };

function StatCard({ label, value, hint, icon }: { label: string; value: number; hint?: string; icon: IconName }) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900" data-testid={`metric-${label}`}>
            {value}
          </p>
          {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
        </div>
        <span className="rounded-lg bg-brand-50 p-2 text-brand-700">
          <Icon name={icon} />
        </span>
      </div>
    </Card>
  );
}

const TODAY_STATUSES: AppointmentStatus[] = ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED", "CANCELLED", "NO_SHOW"];

export default async function DashboardPage() {
  const actor = await requirePermission("dashboard:view");
  const data = await dashboardService.getOverview(actor);
  const canSchedule = can(actor.role, "appointment:write");

  return (
    <>
      <PageHeader
        title={data.scoped ? `Welcome, ${actor.name}` : "Dashboard"}
        description={`${formatDateLong(data.today)} · ${data.scoped ? "Your schedule at a glance" : "Clinic operations overview"}`}
        actions={
          canSchedule && (
            <ButtonLink href="/appointments/new">
              <Icon name="plus" className="h-4 w-4" />
              New appointment
            </ButtonLink>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label={data.scoped ? "My patients" : "Patients"} value={data.totalPatients} icon="users" hint="Registered" />
        <StatCard label="Professionals" value={data.totalProfessionals} icon="stethoscope" hint="Active" />
        <StatCard label="Today" value={data.todayTotal} icon="calendar" hint="Appointments (excl. cancelled)" />
        <StatCard label="Completed" value={data.completedInWindow} icon="activity" hint={`Last ${data.metricWindowDays} days`} />
        <StatCard label="Cancelled" value={data.cancelledInWindow} icon="close" hint={`Last ${data.metricWindowDays} days`} />
      </div>

      <Card className="mt-6">
        <CardHeader title="Today by status" />
        <CardBody>
          <ul className="flex flex-wrap gap-3">
            {TODAY_STATUSES.map((status) => (
              <li key={status} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                <StatusBadge status={status} />
                <span className="text-sm font-semibold" aria-label={`${STATUS_LABEL[status]} today`}>
                  {data.todayByStatus[status] ?? 0}
                </span>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Upcoming appointments"
            action={
              <Link href="/appointments/calendar" className="text-sm font-medium text-brand-700 hover:underline">
                Open calendar
              </Link>
            }
          />
          {data.upcoming.length === 0 ? (
            <EmptyState title="No upcoming appointments" description="New appointments will appear here." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.upcoming.map((a) => (
                <li key={a.id}>
                  <Link href={`/appointments/${a.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-slate-50">
                    <div className="w-36 shrink-0 text-sm">
                      <p className="font-medium text-slate-900">{formatDateTime(a.startsAt, data.timeZone)}</p>
                      <p className="text-xs text-slate-500">until {toTimeString(a.endsAt, data.timeZone)}</p>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900">{a.patient.fullName}</p>
                      <p className="truncate text-xs text-slate-500">
                        {a.professional.user.name}
                        {a.room ? ` · ${a.room.name}` : ""}
                      </p>
                    </div>
                    <StatusBadge status={a.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {data.recentActivity && (
          <Card>
            <CardHeader title="Recent activity" />
            {data.recentActivity.length === 0 ? (
              <EmptyState title="No activity yet" />
            ) : (
              <ol className="divide-y divide-slate-100">
                {data.recentActivity.map((log) => (
                  <li key={log.id} className="px-5 py-3">
                    <p className="text-sm text-slate-800">{log.summary}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {log.actor?.name ?? "System"} · {formatDateTime(log.createdAt, data.timeZone)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
