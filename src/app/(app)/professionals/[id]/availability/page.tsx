import Link from "next/link";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { AvailabilityEditor } from "@/features/professionals/availability-editor";
import { requirePermission } from "@/lib/auth/session";
import { handlePageError } from "@/lib/page-errors";
import { minutesToTime } from "@/lib/time";
import { clinicService } from "@/services/clinic.service";
import { professionalService } from "@/services/professional.service";

export const metadata = { title: "Working hours" };

export default async function AvailabilityPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("availability:write");
  const { id } = await params;
  const [professional, timeZone] = await Promise.all([
    professionalService.get(actor, id).catch(handlePageError),
    clinicService.getTimezone(actor.clinicId),
  ]);

  return (
    <>
      <PageHeader
        title="Working hours"
        description={`Weekly availability of ${professional.user.name}. Times are in the clinic timezone (${timeZone}). Changes apply to new and rescheduled appointments.`}
        breadcrumb={
          <>
            <Link href="/professionals" className="hover:underline">Professionals</Link> /{" "}
            <Link href={`/professionals/${id}`} className="hover:underline">{professional.user.name}</Link>
          </>
        }
      />
      <Card className="max-w-4xl">
        <CardBody>
          <AvailabilityEditor
            professionalId={id}
            initial={professional.availability.map((a) => ({
              weekday: a.weekday,
              startTime: minutesToTime(a.startMinute),
              endTime: a.endMinute === 1440 ? "24:00" : minutesToTime(a.endMinute),
            }))}
          />
        </CardBody>
      </Card>
    </>
  );
}
