import { RoomTypeForm } from "@/components/RoomTypeForm";
import { requireStaff } from "@/lib/admin";
import { listTypes } from "@/lib/booking";
import { getDict } from "@/lib/i18n";

export default async function Content({ params }: PageProps<"/[locale]/admin/rooms">) {
  const { locale } = await params;
  const staff = await requireStaff(locale);
  const t = getDict(locale).admin;
  return (
    <>
      <h1 className="subtitle">{t.content}</h1>
      <div className="mt-6 space-y-6">
        {(await listTypes()).map((x) => <RoomTypeForm key={x.id} type={x} canEdit={staff.role === "manager"} t={t} />)}
      </div>
    </>
  );
}
