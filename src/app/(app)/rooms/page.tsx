import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { Pagination } from "@/components/ui/pagination";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { SearchForm } from "@/components/ui/search-form";
import { Table, TBody, TD, TH, THead } from "@/components/ui/table";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/permissions";
import { param, parsePage } from "@/lib/utils";
import { roomService } from "@/services/room.service";

export const metadata = { title: "Rooms" };

export default async function RoomsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePermission("room:read");
  const sp = await searchParams;
  const q = param(sp.q);
  const result = await roomService.list(actor, { q, page: parsePage(sp.page), pageSize: 10 });
  const canWrite = can(actor.role, "room:write");

  return (
    <>
      <PageHeader
        title="Rooms"
        description="Consultation and procedure rooms. Open a room to see its daily availability."
        actions={
          canWrite && (
            <ButtonLink href="/rooms/new">
              <Icon name="plus" className="h-4 w-4" />
              New room
            </ButtonLink>
          )
        }
      />
      <Card>
        <SearchForm action="/rooms" query={q} placeholder="Search by name or floor" />
        {result.items.length === 0 ? (
          <EmptyState title="No rooms found" />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Name</TH>
                  <TH>Floor / location</TH>
                  <TH>Description</TH>
                  <TH>Status</TH>
                </tr>
              </THead>
              <TBody>
                {result.items.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <TD>
                      <Link href={`/rooms/${r.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {r.name}
                      </Link>
                    </TD>
                    <TD>{r.floor ?? <span className="text-slate-400">—</span>}</TD>
                    <TD className="max-w-sm truncate">{r.description ?? <span className="text-slate-400">—</span>}</TD>
                    <TD>{r.isActive ? <Badge tone="green">Available</Badge> : <Badge>Inactive</Badge>}</TD>
                  </tr>
                ))}
              </TBody>
            </Table>
            <Pagination page={result.page} pageCount={result.pageCount} total={result.total} basePath="/rooms" searchParams={{ q }} />
          </>
        )}
      </Card>
    </>
  );
}
