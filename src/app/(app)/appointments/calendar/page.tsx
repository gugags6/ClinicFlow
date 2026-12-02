import Link from "next/link";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { Label, Select } from "@/components/ui/form";
import { Card, PageHeader, STATUS_TONE } from "@/components/ui/primitives";
import { STATUS_LABEL } from "@/domain/appointment-status";
import { requirePermission } from "@/lib/auth/session";
import { can, isScopedToOwnSchedule } from "@/lib/permissions";
import {
  addDays,
  formatDateLong,
  getZonedParts,
  isValidDateString,
  minutesToTime,
  startOfWeek,
  toDateString,
  todayDateString,
  weekdayOf,
} from "@/lib/time";
import { cn, param } from "@/lib/utils";
import { appointmentService } from "@/services/appointment.service";
import { clinicService } from "@/services/clinic.service";
import { professionalService } from "@/services/professional.service";

export const metadata = { title: "Calendar" };

const HOUR_HEIGHT = 56; // px
const DEFAULT_START_HOUR = 7;
const DEFAULT_END_HOUR = 20;

const TONE_CLASSES: Record<string, string> = {
  blue: "border-blue-300 bg-blue-50 text-blue-900",
  indigo: "border-indigo-300 bg-indigo-50 text-indigo-900",
  amber: "border-amber-300 bg-amber-50 text-amber-900",
  violet: "border-violet-300 bg-violet-50 text-violet-900",
  green: "border-emerald-300 bg-emerald-50 text-emerald-900",
  red: "border-red-300 bg-red-50 text-red-900",
  orange: "border-orange-300 bg-orange-50 text-orange-900 opacity-70",
};

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requirePermission("appointment:read");
  const sp = await searchParams;
  const timeZone = await clinicService.getTimezone(actor.clinicId);
  const today = todayDateString(timeZone);
  const requested = param(sp.week);
  const weekStart = startOfWeek(requested && isValidDateString(requested) ? requested : today);
  const scoped = isScopedToOwnSchedule(actor);
  const professionalId = scoped ? (actor.professionalId ?? undefined) : param(sp.professionalId);

  const [{ items }, professionals] = await Promise.all([
    appointmentService.calendar(actor, weekStart, professionalId),
    professionalService.listActive(actor),
  ]);
  const selectedProfessional = professionals.find((p) => p.id === professionalId);
  const canSchedule = can(actor.role, "appointment:write");

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const positioned = items.map((a) => {
    const s = getZonedParts(a.startsAt, timeZone);
    const e = getZonedParts(a.endsAt, timeZone);
    const startMinute = s.hour * 60 + s.minute;
    const endDate = toDateString(a.endsAt, timeZone);
    const date = toDateString(a.startsAt, timeZone);
    const endMinute = endDate === date ? e.hour * 60 + e.minute : 1440;
    return { appointment: a, date, startMinute, endMinute };
  });

  const startHour = Math.min(DEFAULT_START_HOUR, ...positioned.map((p) => Math.floor(p.startMinute / 60)));
  const endHour = Math.max(DEFAULT_END_HOUR, ...positioned.map((p) => Math.ceil(p.endMinute / 60)));
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const top = (minute: number) => ((minute - startHour * 60) / 60) * HOUR_HEIGHT;

  const link = (week: string) => {
    const params = new URLSearchParams({ week });
    if (professionalId && !scoped) params.set("professionalId", professionalId);
    return `/appointments/calendar?${params}`;
  };

  return (
    <>
      <PageHeader
        title="Calendar"
        description={`Week of ${formatDateLong(weekStart)} · ${timeZone}`}
        actions={
          <>
            <ButtonLink href={link(addDays(weekStart, -7))} variant="secondary" aria-label="Previous week">
              ← Prev
            </ButtonLink>
            <ButtonLink href={link(today)} variant="secondary">
              Today
            </ButtonLink>
            <ButtonLink href={link(addDays(weekStart, 7))} variant="secondary" aria-label="Next week">
              Next →
            </ButtonLink>
          </>
        }
      />

      {!scoped && (
        <form method="get" action="/appointments/calendar" className="mb-4 flex flex-wrap items-end gap-3">
          <input type="hidden" name="week" value={weekStart} />
          <div className="space-y-1">
            <Label htmlFor="professionalId">Professional</Label>
            <Select id="professionalId" name="professionalId" defaultValue={professionalId ?? ""} className="w-64">
              <option value="">All professionals</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.user.name}
                </option>
              ))}
            </Select>
          </div>
          <button type="submit" className={buttonClasses("secondary")}>
            Apply
          </button>
          {selectedProfessional && (
            <p className="pb-2 text-xs text-slate-500">Shaded areas are outside {selectedProfessional.user.name}&apos;s working hours.</p>
          )}
        </form>
      )}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <div className="min-w-[56rem]">
            {/* Day headers */}
            <div className="grid grid-cols-[4rem_repeat(7,1fr)] border-b border-slate-200 bg-slate-50">
              <div />
              {days.map((d) => (
                <div key={d} className={cn("px-2 py-2 text-center text-sm", d === today ? "font-semibold text-brand-700" : "text-slate-700")}>
                  {formatDateLong(d).split(",")[0]} {Number(d.slice(8))}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-[4rem_repeat(7,1fr)]">
              {/* Hour labels */}
              <div className="relative border-r border-slate-200">
                {hours.map((h) => (
                  <div key={h} style={{ height: HOUR_HEIGHT }} className="pr-2 text-right text-xs text-slate-400">
                    <span className="relative -top-2">{minutesToTime(h * 60)}</span>
                  </div>
                ))}
              </div>

              {days.map((d) => {
                const dayItems = positioned.filter((p) => p.date === d);
                const windows = selectedProfessional?.availability.filter((w) => w.weekday === weekdayOf(d)) ?? [];
                const isPastDay = d < today;
                return (
                  <div key={d} className="relative border-r border-slate-100 last:border-r-0" data-testid={`calendar-day-${d}`}>
                    {/* Hour grid & quick-create slots */}
                    {hours.map((h) => {
                      const slotStart = h * 60;
                      const outside = selectedProfessional && !windows.some((w) => w.startMinute <= slotStart && slotStart < w.endMinute);
                      const href = `/appointments/new?date=${d}&start=${minutesToTime(slotStart)}${professionalId ? `&professionalId=${professionalId}` : ""}`;
                      return (
                        <div
                          key={h}
                          style={{ height: HOUR_HEIGHT }}
                          className={cn("border-b border-slate-100", outside && "bg-slate-100/70")}
                        >
                          {canSchedule && !isPastDay && !outside && (
                            <Link
                              href={href}
                              className="block h-full w-full opacity-0 hover:bg-brand-50/60 hover:opacity-100 focus:opacity-100"
                              aria-label={`Schedule on ${d} at ${minutesToTime(slotStart)}`}
                            >
                              <span className="p-1 text-xs text-brand-700">+ {minutesToTime(slotStart)}</span>
                            </Link>
                          )}
                        </div>
                      );
                    })}

                    {/* Appointments */}
                    {dayItems.map(({ appointment: a, startMinute, endMinute }) => (
                      <Link
                        key={a.id}
                        href={`/appointments/${a.id}`}
                        style={{ top: top(startMinute), height: Math.max(22, top(endMinute) - top(startMinute) - 2) }}
                        className={cn(
                          "absolute inset-x-1 overflow-hidden rounded-md border px-1.5 py-1 text-xs shadow-sm hover:z-10 hover:shadow-md",
                          TONE_CLASSES[STATUS_TONE[a.status]],
                        )}
                        title={`${a.patient.fullName} · ${a.professional.user.name} · ${STATUS_LABEL[a.status]}`}
                      >
                        <p className="truncate font-semibold">
                          {minutesToTime(startMinute)} {a.patient.fullName}
                        </p>
                        <p className="truncate">
                          {a.professional.user.name}
                          {a.room ? ` · ${a.room.name}` : ""}
                        </p>
                      </Link>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Card>

      <ul className="mt-4 flex flex-wrap gap-3 text-xs text-slate-600" aria-label="Legend">
        {(["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED", "NO_SHOW"] as const).map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className={cn("h-3 w-3 rounded border", TONE_CLASSES[STATUS_TONE[s]])} />
            {STATUS_LABEL[s]}
          </li>
        ))}
        <li className="text-slate-400">Cancelled appointments are hidden.</li>
      </ul>
    </>
  );
}
