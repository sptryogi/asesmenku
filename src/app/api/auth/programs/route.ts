import { fail, guard, json } from "@/lib/http";
import { listPrograms } from "@/lib/store";

export const dynamic = "force-dynamic";
/** Publik: hanya id & nama program (untuk formulir daftar pelihat). */
export const GET = guard(async () => json({ ok: true, programs: (await listPrograms()).map((p) => ({ id: p.id, name: p.name })) }));
export const POST = () => fail("Tidak didukung.", 405);
