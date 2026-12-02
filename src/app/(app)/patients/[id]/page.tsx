import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { Card, CardBody, CardHeader, DescriptionList, EmptyState, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead } from "@/components/ui/table";
import { requirePermission } from "@/lib/auth/session";
import { handlePageError } from "@/lib/page-errors";
import { can } from "@/lib/permissions";
import { ageFromDateOfBirth, formatDateOnly, formatDateTime, todayDateString, toTimeString } from "@/lib/time";
import { parsePage } from "@/lib/utils";
import { APPOINTMENT_TYPE_LABEL } from "@/schemas/appointment";
import { clinicService } from "@/services/clinic.service";
import { patientService } from "@/services/patient.service";

export const metadata = { title: "Patient" };

export default async function PatientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const actor = await requirePermission("patient:read");
  const { id } = await params;
  const page = parsePage((await searchParams).page);
  const patient = await patientService.get(actor, id).catch(handlePageError);
  const [history, timeZone] = await Promise.all([
    patientService.appointmentHistory(actor, id, page, 10),
    clinicService.getTimezone(actor.clinicId),
  ]);

  return (
    <>
      <PageHeader
        title={patient.fullName}
        breadcrumb={<Link href="/patients" className="hover:underline">Patients</Link>}
        actions={
          <>
            {can(actor.role, "patient:write") && (
              <ButtonLink href={`/patients/${id}/edit`} variant="secondary">
                Edit
              </ButtonLink>
            )}
            {can(actor.role, "appointment:write") && (
              <ButtonLink href={`/appointments/new?patientId=${id}`}>Schedule appointment</ButtonLink>
            )}
          </>
        }
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Profile" />
          <CardBody>
            <DescriptionList
              items={[
                { label: "Phone", value: patient.phone },
                { label: "Email", value: patient.email },
                {
                  label: "Date of birth",
                  value: `${formatDateOnly(patient.dateOfBirth)} (${ageFromDateOfBirth(patient.dateOfBirth, todayDateString(timeZone))} years)`,
                },
                { label: "Registered", value: formatDateTime(patient.createdAt, timeZone) },
              ]}
            />
            <div className="mt-5">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Administrative notes</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">
                {patient.notes ?? <span className="text-slate-400">—</span>}
              </p>
            </div>
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Appointment history" description={`${history.total} appointment(s)`} />
          {history.items.length === 0 ? (
            <EmptyState title="No appointments yet" />
          ) : (
            <>
              <Table>
                <THead>
                  <tr>
                    <TH>Date</TH>
                    <TH>Professional</TH>
                    <TH>Type</TH>
                    <TH>Status</TH>
                  </tr>
                </THead>
                <TBody>
                  {history.items.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <TD>
                        <Link href={`/appointments/${a.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                          {formatDateTime(a.startsAt, timeZone)}
                        </Link>
                        <span className="text-xs text-slate-500"> – {toTimeString(a.endsAt, timeZone)}</span>
                      </TD>
                      <TD>{a.professional.user.name}</TD>
                      <TD>{APPOINTMENT_TYPE_LABEL[a.type]}</TD>
                      <TD>
                        <StatusBadge status={a.status} />
                      </TD>
                    </tr>
                  ))}
                </TBody>
              </Table>
              <Pagination page={history.page} pageCount={history.pageCount} total={history.total} basePath={`/patients/${id}`} searchParams={{}} />
            </>
          )}
        </Card>
      </div>
    </>
  );
}
