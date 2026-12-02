import Link from "next/link";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { RoomForm } from "@/features/rooms/room-form";
import { requirePermission } from "@/lib/auth/session";

export const metadata = { title: "New room" };

export default async function NewRoomPage() {
  await requirePermission("room:write");
  return (
    <>
      <PageHeader title="Register room" breadcrumb={<Link href="/rooms" className="hover:underline">Rooms</Link>} />
      <Card className="max-w-3xl">
        <CardBody>
          <RoomForm />
        </CardBody>
      </Card>
    </>
  );
}
