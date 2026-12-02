import Link from "next/link";
import { Alert, Badge, Card, CardBody, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead } from "@/components/ui/table";
import { ApplyPlanButton } from "@/features/scheduling/apply-plan-button";
import { requirePermission } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatDateLong } from "@/lib/time";
import { param } from "@/lib/utils";
import { waitlistService } from "@/services/waitlist.service";

export const metadata = { title: "Allocation plan" };

export default async function AllocationPlanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePermission("waitlist:manage");
  const sp = await searchParams;
  const breadcrumb = <Link href="/waitlist" className="hover:underline">Waiting list</Link>;

  let plan: Awaited<ReturnType<typeof waitlistService.plan>>;
  try {
    plan = await waitlistService.plan(actor, { from: param(sp.from) ?? "", to: param(sp.to) ?? "" });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return (
      <>
        <PageHeader title="Allocation plan" breadcrumb={breadcrumb} />
        <Alert>{error.message}</Alert>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Allocation plan"
        breadcrumb={breadcrumb}
        description={`${formatDateLong(plan.range.from)} – ${formatDateLong(plan.range.to)} · ${plan.timeZone}`}
      />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          ["Placed", `${plan.assignments.length} / ${plan.assignments.length + plan.unassigned.length}`],
          ["Priority covered", `${plan.objective} / ${plan.totalPriority}`],
          ["Solver", plan.optimal ? "Proven optimal" : "Best found (budget reached)"],
          ["Search", `${plan.nodesExplored.toLocaleString("en-US")} nodes · ${plan.elapsedMs} ms`],
        ].map(([label, value]) => (
          <Card key={label} className="p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
            <p className="mt-1 text-lg font-semibold text-slate-900" data-testid={`plan-${label}`}>
              {value}
            </p>
          </Card>
        ))}
      </div>

      <Card className="mb-6">
        <CardHeader title="Proposed appointments" description="Nothing is booked until you confirm. Booking is all-or-nothing." />
        {plan.assignments.length === 0 ? (
          <EmptyState title="No waiting-list entry fits into the free time of this period" />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Patient</TH>
                  <TH>When</TH>
                  <TH>Professional</TH>
                  <TH>Room</TH>
                  <TH>Priority</TH>
                </tr>
              </THead>
              <TBody>
                {plan.assignments.map((a) => (
                  <tr key={a.entryId}>
                    <TD className="font-medium text-slate-900">{a.patientName}</TD>
                    <TD className="whitespace-nowrap">
                      {formatDateLong(a.date)} · {a.startTime}–{a.endTime}
                    </TD>
                    <TD>{a.professionalName}</TD>
                    <TD>{a.roomName ?? <span className="text-slate-400">—</span>}</TD>
                    <TD>{a.priority}</TD>
                  </tr>
                ))}
              </TBody>
            </Table>
            <CardBody className="border-t border-slate-100">
              <ApplyPlanButton
                assignments={plan.assignments.map((a) => ({
                  entryId: a.entryId,
                  professionalId: a.professionalId,
                  roomId: a.roomId,
                  date: a.date,
                  startTime: a.startTime,
                  endTime: a.endTime,
                }))}
              />
            </CardBody>
          </>
        )}
      </Card>

      {plan.unassigned.length > 0 && (
        <Card>
          <CardHeader title="Stays on the waiting list" />
          <ul className="divide-y divide-slate-100">
            {plan.unassigned.map((u) => (
              <li key={u.entryId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                <span className="font-medium text-slate-900">{u.patientName}</span>
                <span className="flex items-center gap-2 text-slate-500">
                  {u.reason}
                  <Badge>priority {u.priority}</Badge>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
