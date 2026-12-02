import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { Icon } from "@/components/ui/icons";
import { Pagination } from "@/components/ui/pagination";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { SearchForm } from "@/components/ui/search-form";
import { Table, TBody, TD, TH, THead } from "@/components/ui/table";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/permissions";
import { param, parsePage } from "@/lib/utils";
import { professionalService, specialtyService } from "@/services/professional.service";

export const metadata = { title: "Professionals" };

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function ProfessionalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requirePermission("professional:read");
  const sp = await searchParams;
  const q = param(sp.q);
  const specialtyId = param(sp.specialtyId);
  const [result, specialties] = await Promise.all([
    professionalService.list(actor, { q, specialtyId, page: parsePage(sp.page), pageSize: 10 }),
    specialtyService.list(actor),
  ]);
  const canWrite = can(actor.role, "professional:write");

  return (
    <>
      <PageHeader
        title="Healthcare professionals"
        description="Practitioners, their specialties and working days"
        actions={
          canWrite && (
            <ButtonLink href="/professionals/new">
              <Icon name="plus" className="h-4 w-4" />
              New professional
            </ButtonLink>
          )
        }
      />
      <Card>
        <SearchForm action="/professionals" query={q} placeholder="Search by name, email, license or specialty">
          <label htmlFor="specialtyId" className="sr-only">
            Specialty
          </label>
          <Select id="specialtyId" name="specialtyId" defaultValue={specialtyId ?? ""} className="w-48">
            <option value="">All specialties</option>
            {specialties.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </SearchForm>
        {result.items.length === 0 ? (
          <EmptyState title="No professionals found" />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Name</TH>
                  <TH>Specialties</TH>
                  <TH>Working days</TH>
                  <TH>Status</TH>
                </tr>
              </THead>
              <TBody>
                {result.items.map((p) => {
                  const days = [...new Set(p.availability.map((a) => a.weekday))].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <TD>
                        <Link href={`/professionals/${p.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                          {p.user.name}
                        </Link>
                        <div className="text-xs text-slate-500">{p.user.email}</div>
                      </TD>
                      <TD>
                        <div className="flex flex-wrap gap-1">
                          {p.specialties.length === 0 && <span className="text-slate-400">—</span>}
                          {p.specialties.map((s) => (
                            <Badge key={s.id}>{s.name}</Badge>
                          ))}
                        </div>
                      </TD>
                      <TD>{days.length ? days.map((d) => SHORT_DAYS[d]).join(", ") : <span className="text-slate-400">Not set</span>}</TD>
                      <TD>{p.user.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</TD>
                    </tr>
                  );
                })}
              </TBody>
            </Table>
            <Pagination
              page={result.page}
              pageCount={result.pageCount}
              total={result.total}
              basePath="/professionals"
              searchParams={{ q, specialtyId }}
            />
          </>
        )}
      </Card>
    </>
  );
}
