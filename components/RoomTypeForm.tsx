"use client";
import { saveRoomType } from "@/app/[locale]/admin/actions";
import { useKeptForm } from "./keep-form";
import type { RoomType } from "@/lib/booking";
import type { Dict } from "@/lib/i18n";

export function RoomTypeForm({ type, canEdit, t }: { type: RoomType; canEdit: boolean; t: Dict["admin"] }) {
  const { state, action, submit, pending } = useKeptForm(saveRoomType, { offline: true });
  return (
    <form action={action} onSubmit={submit} className="bg-white p-5 sm:p-6" data-testid={`edit-${type.slug}`}>
      <fieldset disabled={!canEdit || pending} className="grid gap-4 md:grid-cols-2">
        <input type="hidden" name="slug" value={type.slug} />
        <label><span className="label">{t.nameVi}</span><input className="field" name="name_vi" required defaultValue={type.name_vi} /></label>
        <label><span className="label">{t.nameEn}</span><input className="field" name="name_en" required defaultValue={type.name_en} /></label>
        <label><span className="label">{t.descriptionVi}</span><textarea className="field" name="description_vi" rows={4} required maxLength={1000} defaultValue={type.description_vi} /></label>
        <label><span className="label">{t.descriptionEn}</span><textarea className="field" name="description_en" rows={4} required maxLength={1000} defaultValue={type.description_en} /></label>
        <label><span className="label">{t.price}</span><input className="field" name="price" type="number" min={10000} max={100000000} step={1} required defaultValue={type.price_vnd} /></label>
        {canEdit && <button className="btn self-end justify-self-start">{pending ? t.saving : t.save}</button>}
      </fieldset>
      <p role="status" className="font-semibold not-empty:mt-4">{!pending && (state.saved ? t.saved : state.offline ? t.saveOffline : state.failed ? t.saveFailed : "")}</p>
    </form>
  );
}
