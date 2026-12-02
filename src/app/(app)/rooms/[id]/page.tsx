import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Badge, Card, CardBody, CardHeader, DescriptionList, EmptyState, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { requirePermission } from "@/lib/auth/session";
import { handlePageError } from "@/lib/page-errors";
import { can } from "@/lib/permissions";
import { addDays, formatDateLong, isValidDateString, todayDateString, toTimeString } from "@/lib/time";
import { param } from "@/lib/utils";
import { clinicService } from "@/services/clinic.service";
import { roomService } from "@/services/room.service";

export const metadata = { title: "Room" };

export default async function RoomDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requirePermission("room:read");
  const { id } = await params;
  const timeZone = await clinicService.getTimezone(actor.clinicId);
  const requested = param((await searchParams).date);
  const date = requested && isValidDateString(requested) ? requested : todayDateString(timeZone);
  const { room, bookings } = await roomService.daySchedule(actor, id, date).catch(handlePageError);

  return (
    <>
      <PageHeader
        title={room.name}
        breadcrumb={<Link href="/rooms" className="hover:underline">Rooms</Link>}
        actions={can(actor.role, "room:write") && <ButtonLink href={`/rooms/${id}/edit`}>Edit</ButtonLink>}
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Details" action={room.isActive ? <Badge tone="green">Available</Badge> : <Badge>Inactive</Badge>} />
          <CardBody>
            <DescriptionList
              items={[
                { label: "Floor / location", value: room.floor },
                { label: "Description", value: room.description },
              ]}
            />
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader
            title="Availability"
            description={`${formatDateLong(date)} · ${bookings.length} reservation(s)`}
            action={
              <div className="flex items-center gap-2">
                <ButtonLink href={`/rooms/${id}?date=${addDays(date, -1)}`} variant="secondary" size="sm" aria-label="Previous day">
                  ←
                </ButtonLink>
                <form action={`/rooms/${id}`} method="get" className="flex items-center gap-2">
                  <label htmlFor="date" className="sr-only">
                    Date
                  </label>
                  <input id="date" name="date" type="date" defaultValue={date} className="h-8 rounded-lg border border-slate-300 px-2 text-sm" />
                  <button type="submit" className="h-8 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50">
                    Go
                  </button>
                </form>
                <ButtonLink href={`/rooms/${id}?date=${addDays(date, 1)}`} variant="secondary" size="sm" aria-label="Next day">
                  →
                </ButtonLink>
              </div>
            }
          />
          {bookings.length === 0 ? (
            <EmptyState title="The room is free all day" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {bookings.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-4 px-5 py-3">
                  <span className="w-28 text-sm font-medium">
                    {toTimeString(b.startsAt, timeZone)}–{toTimeString(b.endsAt, timeZone)}
                  </span>
                  <span className="flex-1 text-sm text-slate-700">
                    {b.visible ? (
                      <Link href={`/appointments/${b.id}`} className="hover:text-brand-700 hover:underline">
                        {b.patientName} · {b.professionalName}
                      </Link>
                    ) : (
                      <span className="text-slate-500">Reserved · {b.professionalName}</span>
                    )}
                  </span>
                  <StatusBadge status={b.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
