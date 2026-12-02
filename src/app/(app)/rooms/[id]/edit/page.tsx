import Link from "next/link";
import { Card, CardBody, PageHeader } from "@/components/ui/primitives";
import { RoomForm } from "@/features/rooms/room-form";
import { requirePermission } from "@/lib/auth/session";
import { handlePageError } from "@/lib/page-errors";
import { roomService } from "@/services/room.service";

export const metadata = { title: "Edit room" };

export default async function EditRoomPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("room:write");
  const { id } = await params;
  const room = await roomService.get(actor, id).catch(handlePageError);
  return (
    <>
      <PageHeader
        title={`Edit ${room.name}`}
        breadcrumb={
          <>
            <Link href="/rooms" className="hover:underline">Rooms</Link> /{" "}
            <Link href={`/rooms/${id}`} className="hover:underline">{room.name}</Link>
          </>
        }
      />
      <Card className="max-w-3xl">
        <CardBody>
          <RoomForm
            roomId={id}
            defaultValues={{ name: room.name, floor: room.floor ?? "", description: room.description ?? "", isActive: room.isActive }}
          />
        </CardBody>
      </Card>
    </>
  );
}
