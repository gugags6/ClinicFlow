import { ROLE_LABEL } from "@/components/layout/nav";
import { Badge, Card, CardBody, CardHeader, PageHeader } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead } from "@/components/ui/table";
import { CreateUserForm, ToggleUserActive } from "@/features/users/user-management";
import { requirePermission } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/time";
import { clinicService } from "@/services/clinic.service";
import { userService } from "@/services/user.service";

export const metadata = { title: "Users" };

export default async function UsersPage() {
  const actor = await requirePermission("user:manage");
  const [users, timeZone] = await Promise.all([userService.list(actor), clinicService.getTimezone(actor.clinicId)]);

  return (
    <>
      <PageHeader title="Users" description="Staff accounts and access roles" />
      <Card className="mb-6">
        <CardHeader title="Create staff account" />
        <CardBody>
          <CreateUserForm />
        </CardBody>
      </Card>
      <Card>
        <Table>
          <THead>
            <tr>
              <TH>Name</TH>
              <TH>Role</TH>
              <TH>Last sign-in</TH>
              <TH>Status</TH>
              <TH className="text-right">Actions</TH>
            </tr>
          </THead>
          <TBody>
            {users.map((u) => (
              <tr key={u.id}>
                <TD>
                  <div className="font-medium text-slate-900">{u.name}</div>
                  <div className="text-xs text-slate-500">{u.email}</div>
                </TD>
                <TD>{ROLE_LABEL[u.role]}</TD>
                <TD>{u.lastLoginAt ? formatDateTime(u.lastLoginAt, timeZone) : <span className="text-slate-400">Never</span>}</TD>
                <TD>{u.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</TD>
                <TD>
                  <ToggleUserActive userId={u.id} isActive={u.isActive} disabled={u.id === actor.userId} />
                </TD>
              </tr>
            ))}
          </TBody>
        </Table>
      </Card>
    </>
  );
}
