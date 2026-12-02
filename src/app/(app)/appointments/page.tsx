import Link from "next/link";
import { AppointmentStatus } from "@prisma/client";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form";
import { Icon } from "@/components/ui/icons";
import { Pagination } from "@/components/ui/pagination";
import { Card, EmptyState, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead } from "@/components/ui/table";
import { STATUS_LABEL } from "@/domain/appointment-status";
import { requirePermission } from "@/lib/auth/session";
import { can, isScopedToOwnSchedule } from "@/lib/permissions";
import { formatDateTime, isValidDateString, toTimeString } from "@/lib/time";
import { param, parsePage } from "@/lib/utils";
import { APPOINTMENT_TYPE_LABEL } from "@/schemas/appointment";
import { appointmentService } from "@/services/appointment.service";
import { professionalService } from "@/services/professional.service";

export const metadata = { title: "Appointments" };

export default async function AppointmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requirePermission("appointment:read");
  const sp = await searchParams;
  const from = param(sp.from);
  const to = param(sp.to);
  const statusParam = param(sp.status);
  const status = statusParam && statusParam in AppointmentStatus ? (statusParam as AppointmentStatus) : undefined;
  const professionalId = param(sp.professionalId);
  const scoped = isScopedToOwnSchedule(actor);

  const [result, professionals] = await Promise.all([
    appointmentService.list(actor, {
      from: from && isValidDateString(from) ? from : undefined,
      to: to && isValidDateString(to) ? to : undefined,
      status,
      professionalId,
      page: parsePage(sp.page),
      pageSize: 15,
    }),
    scoped ? Promise.resolve([]) : professionalService.listActive(actor),
  ]);

  return (
    <>
      <PageHeader
        title="Appointments"
        description={scoped ? "Your appointments" : "All clinic appointments"}
        actions={
          <>
            <ButtonLink href="/appointments/calendar" variant="secondary">
              <Icon name="calendar" className="h-4 w-4" />
              Calendar
            </ButtonLink>
            {can(actor.role, "appointment:write") && (
              <ButtonLink href="/appointments/new">
                <Icon name="plus" className="h-4 w-4" />
                New appointment
              </ButtonLink>
            )}
          </>
        }
      />
      <Card>
        <form method="get" action="/appointments" className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <div className="space-y-1">
            <Label htmlFor="from">From</Label>
            <Input id="from" name="from" type="date" defaultValue={from} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="to">To</Label>
            <Input id="to" name="to" type="date" defaultValue={to} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="status">Status</Label>
            <Select id="status" name="status" defaultValue={status ?? ""}>
              <option value="">Any status</option>
              {Object.values(AppointmentStatus).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </div>
          {!scoped && (
            <div className="space-y-1">
              <Label htmlFor="professionalId">Professional</Label>
              <Select id="professionalId" name="professionalId" defaultValue={professionalId ?? ""}>
                <option value="">All professionals</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.user.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="flex gap-2">
            <button type="submit" className={buttonClasses("secondary")}>
              Filter
            </button>
            <Link href="/appointments" className={buttonClasses("ghost")}>
              Reset
            </Link>
          </div>
        </form>

        {result.items.length === 0 ? (
          <EmptyState title="No appointments match these filters" />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>When</TH>
                  <TH>Patient</TH>
                  <TH>Professional</TH>
                  <TH>Type</TH>
                  <TH>Room</TH>
                  <TH>Status</TH>
                </tr>
              </THead>
              <TBody>
                {result.items.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <TD className="whitespace-nowrap">
                      <Link href={`/appointments/${a.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {formatDateTime(a.startsAt, result.timeZone)}
                      </Link>
                      <span className="text-xs text-slate-500"> – {toTimeString(a.endsAt, result.timeZone)}</span>
                    </TD>
                    <TD>{a.patient.fullName}</TD>
                    <TD>{a.professional.user.name}</TD>
                    <TD>{APPOINTMENT_TYPE_LABEL[a.type]}</TD>
                    <TD>{a.room?.name ?? <span className="text-slate-400">—</span>}</TD>
                    <TD>
                      <StatusBadge status={a.status} />
                    </TD>
                  </tr>
                ))}
              </TBody>
            </Table>
            <Pagination
              page={result.page}
              pageCount={result.pageCount}
              total={result.total}
              basePath="/appointments"
              searchParams={{ from, to, status, professionalId }}
            />
          </>
        )}
      </Card>
    </>
  );
}
