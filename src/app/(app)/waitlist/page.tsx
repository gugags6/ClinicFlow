import { buttonClasses } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form";
import { Alert, Badge, Card, CardBody, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead } from "@/components/ui/table";
import { CancelWaitlistButton, WaitlistForm } from "@/features/scheduling/waitlist-form";
import { requirePermission } from "@/lib/auth/session";
import { addDays, formatDateOnly, minutesToTime, todayDateString } from "@/lib/time";
import { clinicService } from "@/services/clinic.service";
import { professionalService, specialtyService } from "@/services/professional.service";
import { waitlistService } from "@/services/waitlist.service";

export const metadata = { title: "Waiting list" };

const PRIORITY: Record<number, { label: string; tone: "slate" | "amber" | "red" }> = {
  1: { label: "Routine", tone: "slate" },
  2: { label: "Soon", tone: "amber" },
  3: { label: "Urgent", tone: "red" },
};

export default async function WaitlistPage({ searchParams }: { searchParams: Promise<{ booked?: string }> }) {
  const actor = await requirePermission("waitlist:manage");
  const booked = Number((await searchParams).booked);
  const [entries, professionals, specialties, timeZone] = await Promise.all([
    waitlistService.list(actor),
    professionalService.listActive(actor),
    specialtyService.list(actor),
    clinicService.getTimezone(actor.clinicId),
  ]);
  const today = todayDateString(timeZone);

  return (
    <>
      <PageHeader
        title="Waiting list"
        description="Patients waiting for an appointment. The allocation engine places them into free time with a constraint solver."
      />
      {booked > 0 && (
        <div className="mb-6">
          <Alert tone="success" title={`${booked} appointment(s) booked from the waiting list.`}>
            Patients are notified by the background worker.
          </Alert>
        </div>
      )}

      <Card className="mb-6">
        <CardHeader
          title="Plan allocation"
          description="Computes an optimal placement (maximum total priority) without booking anything; you review it before booking."
        />
        <CardBody>
          <form action="/waitlist/plan" method="get" className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="from">From</Label>
              <Input id="from" name="from" type="date" defaultValue={today} className="w-44" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="to">To</Label>
              <Input id="to" name="to" type="date" defaultValue={addDays(today, 13)} className="w-44" />
            </div>
            <button type="submit" className={buttonClasses("primary")} disabled={entries.length === 0}>
              Plan allocation
            </button>
          </form>
        </CardBody>
      </Card>

      <Card className="mb-6">
        <CardHeader title={`Waiting (${entries.length})`} />
        {entries.length === 0 ? (
          <EmptyState title="Nobody is waiting" description="Add patients below when no suitable slot is available yet." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Patient</TH>
                <TH>Priority</TH>
                <TH>Wants</TH>
                <TH>Between</TH>
                <TH>Preferred time</TH>
                <TH className="text-right">Actions</TH>
              </tr>
            </THead>
            <TBody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <TD className="font-medium text-slate-900">{e.patient.fullName}</TD>
                  <TD>
                    <Badge tone={PRIORITY[e.priority]?.tone ?? "slate"}>{PRIORITY[e.priority]?.label ?? e.priority}</Badge>
                  </TD>
                  <TD>
                    {e.durationMinutes} min · {e.professional?.user.name ?? e.specialty?.name ?? "any professional"}
                    {e.requiresRoom ? " · room" : ""}
                  </TD>
                  <TD className="whitespace-nowrap">
                    {formatDateOnly(e.earliestDate)} – {formatDateOnly(e.latestDate)}
                  </TD>
                  <TD>
                    {e.preferredStartMinute !== null && e.preferredEndMinute !== null
                      ? `${minutesToTime(e.preferredStartMinute)}–${minutesToTime(e.preferredEndMinute)}`
                      : <span className="text-slate-400">Any</span>}
                  </TD>
                  <TD className="text-right">
                    <CancelWaitlistButton id={e.id} />
                  </TD>
                </tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader title="Add to waiting list" />
        <CardBody>
          <WaitlistForm
            today={today}
            professionals={professionals.map((p) => ({ id: p.id, name: p.user.name }))}
            specialties={specialties.map((s) => ({ id: s.id, name: s.name }))}
          />
        </CardBody>
      </Card>
    </>
  );
}
