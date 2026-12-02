import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { Pagination } from "@/components/ui/pagination";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { SearchForm } from "@/components/ui/search-form";
import { Table, TBody, TD, TH, THead } from "@/components/ui/table";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/permissions";
import { formatDateOnly } from "@/lib/time";
import { param, parsePage } from "@/lib/utils";
import { patientService } from "@/services/patient.service";

export const metadata = { title: "Patients" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function PatientsPage({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requirePermission("patient:read");
  const sp = await searchParams;
  const q = param(sp.q);
  const result = await patientService.list(actor, { q, page: parsePage(sp.page), pageSize: 10 });
  const canWrite = can(actor.role, "patient:write");

  return (
    <>
      <PageHeader
        title="Patients"
        description={actor.role === "PROFESSIONAL" ? "Patients with appointments in your schedule" : "Registered patients of the clinic"}
        actions={
          canWrite && (
            <ButtonLink href="/patients/new">
              <Icon name="plus" className="h-4 w-4" />
              New patient
            </ButtonLink>
          )
        }
      />
      <Card>
        <SearchForm action="/patients" query={q} placeholder="Search by name, email or phone" />
        {result.items.length === 0 ? (
          <EmptyState
            title={q ? "No patients match your search" : "No patients yet"}
            description={q ? "Try a different name, email or phone number." : undefined}
            action={canWrite && !q ? <ButtonLink href="/patients/new">Register the first patient</ButtonLink> : undefined}
          />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Name</TH>
                  <TH>Contact</TH>
                  <TH>Date of birth</TH>
                  <TH className="text-right">Appointments</TH>
                </tr>
              </THead>
              <TBody>
                {result.items.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <TD>
                      <Link href={`/patients/${p.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {p.fullName}
                      </Link>
                    </TD>
                    <TD>
                      <div>{p.phone}</div>
                      {p.email && <div className="text-xs text-slate-500">{p.email}</div>}
                    </TD>
                    <TD>{formatDateOnly(p.dateOfBirth)}</TD>
                    <TD className="text-right">{p._count.appointments}</TD>
                  </tr>
                ))}
              </TBody>
            </Table>
            <Pagination page={result.page} pageCount={result.pageCount} total={result.total} basePath="/patients" searchParams={{ q }} />
          </>
        )}
      </Card>
    </>
  );
}
