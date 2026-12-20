// The same pressing may have multiple physical copies, each with its own Discogs instance ID.
type Instance = {
  id: number;
  instance_id: number;
  folder_id: number;
  date_added: string;
  notes?: { field_id: number; value: string }[];
};
type Field = { id: number; name: string; type: string; options?: string[] };
export type GradeField = { id: number; options: string[] };
export type Grades = { media: string; sleeve: string };
export type Copy = Grades & { instance: number; folder: number; date: string };
export type Inventory = { copies: Copy[]; media?: GradeField; sleeve?: GradeField };
export type Change = { before: Inventory; instance: number | null; grades: Grades };
type Request = <T>(path: string, value?: string | null) => Promise<T>;
const valid = (n: number) => Number.isSafeInteger(n) && n > 0;
export const quantity = (n: number) => n + (n === 1 ? " copy" : " copies");
export function shortGrade(value: string) {
  return value.match(/\((NM|VG\+?|G\+?|M|P|F)(?: or M-)?\)$/)?.[1] || value;
}
function findField(fields: Field[], name: string) {
  const match = fields.find((f) => f.type === "dropdown" && f.name.toLowerCase() === name);
  if (match && valid(match.id) && match.options?.length) return { id: match.id, options: match.options };
}
export async function readCopies(request: Request, id: number, known?: Pick<Inventory, "media" | "sleeve">): Promise<Inventory> {
  if (!valid(id)) throw Error("Invalid Discogs pressing.");
  const data = await request<{ releases: Instance[]; pagination?: { items: number } }>("releases/" + id);
  if (!Array.isArray(data.releases) || (data.pagination && data.pagination.items !== data.releases.length))
    throw Error("Couldn’t load all copies. Check your Discogs collection.");
  const fields = known ? [] : (await request<{ fields: Field[] }>("fields")).fields;
  const media = known?.media ?? findField(fields, "media condition"),
    sleeve = known?.sleeve ?? findField(fields, "sleeve condition");
  const copies = data.releases
    .map((r) => {
      if (r.id !== id || !valid(r.instance_id) || !valid(r.folder_id)) throw Error("Discogs returned an incomplete copy.");
      const value = (field?: GradeField) => r.notes?.find((n) => n.field_id === field?.id)?.value || "";
      return { instance: r.instance_id, folder: r.folder_id, date: r.date_added.slice(0, 10), media: value(media), sleeve: value(sleeve) };
    })
    .sort((a, b) => a.instance - b.instance);
  return { copies, media, sleeve };
}

// Preflight the exact instance just before writing. Never guess which of two
// copies to update and never replay an uncertain POST.
export async function changeCopy(request: Request, id: number, change: Change) {
  const { instance, grades, before } = change;
  const fresh = await readCopies(request, id);
  if (JSON.stringify(fresh) !== JSON.stringify(before)) throw Error("Your Discogs copies changed. Review them again.");
  const previous = fresh.copies.find((c) => c.instance === instance);
  if (instance !== null && !previous) throw Error("That copy is missing. Refresh your collection.");
  const updates = [];
  for (const key of ["media", "sleeve"] as const) {
    const value = grades[key],
      field = fresh[key];
    if (!value || value === previous?.[key]) continue;
    if (!field?.options.includes(value)) throw Error("That grade is unavailable in your Discogs settings.");
    updates.push({ id: field.id, value });
  }
  let target = previous?.instance;
  const path = "folders/" + (previous?.folder ?? 1) + "/releases/" + id;
  if (!previous) {
    const created = await request<{ instance_id: number }>(path, null);
    target = created?.instance_id;
    if (!target || !valid(target) || fresh.copies.some((c) => c.instance === target)) throw Error("Check Discogs before adding another copy.");
  }
  for (const field of updates) {
    await request(path + "/instances/" + target + "/fields/" + field.id, field.value);
  }
  const after = await readCopies(request, id, fresh);
  const saved = after.copies.find((c) => c.instance === target);
  if (!saved || (grades.media && saved.media !== grades.media) || (grades.sleeve && saved.sleeve !== grades.sleeve))
    throw Error("Discogs hasn’t confirmed all changes yet. Refresh before trying again.");
  return after;
}
