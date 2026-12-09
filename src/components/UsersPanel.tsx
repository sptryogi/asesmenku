"use client";

import { useCallback, useEffect, useState } from "react";
import { Empty, Notice, api, del, patch, toMsg, useApp, type Msg } from "./ui";

type U = { id: number; role: "admin" | "viewer"; username: string; name: string; program_name: string | null; status: "pending" | "approved" | "rejected"; created_at: string; decided_by: string | null };
const ST = { pending: "menunggu", approved: "disetujui", rejected: "ditolak" } as const;

export default function UsersPanel() {
  const { role } = useApp();
  const [rows, setRows] = useState<U[] | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const load = useCallback(async () => { const r = await api<{ users: U[] }>("/api/users"); if (r.ok) setRows(r.data.users); else setMsg(toMsg(r)); }, []);
  useEffect(() => { load(); }, [load]);
  const act = async (id: number, action: "approve" | "reject") => { setMsg(toMsg(await patch("/api/users", { id, action }), action === "approve" ? "Disetujui." : "Ditolak.")); await load(); };
  const rm = async (u: U) => { if (!confirm(`Hapus ${u.name}? Akses langsung dicabut.`)) return; setMsg(toMsg(await del(`/api/users?id=${u.id}`), "Dihapus.")); await load(); };
  if (!rows) return <p className="muted">Memuat…</p>;
  const pending = rows.filter((r) => r.status === "pending").length;
  return (
    <>
      <div className="page-title"><h1>Pengguna</h1><p>{role === "superadmin" ? "Setujui, tolak, atau hapus admin dan pelihat yang mendaftar. Admin Inti tidak tercantum di sini." : "Setujui, tolak, atau hapus pelihat yang mendaftar."} {pending > 0 && <b>{pending} menunggu keputusan.</b>}</p></div>
      <Notice m={msg} onClose={() => setMsg(null)} />
      {!rows.length ? <Empty>Belum ada yang mendaftar.</Empty> : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table className="tbl">
            <thead><tr><th>Nama</th><th>Jenis</th><th>User</th><th>Program</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td>{u.role === "admin" ? "Admin" : "Pelihat"}</td>
                  <td>{u.username}</td>
                  <td>{u.role === "viewer" ? u.program_name ?? "-" : "semua"}</td>
                  <td><span className={`pill ${u.status === "approved" ? "ok" : u.status === "pending" ? "warn" : ""}`}>{ST[u.status]}</span>{u.decided_by && <span className="small muted"> oleh {u.decided_by}</span>}</td>
                  <td className="act">
                    {u.status !== "approved" && <button className="btn sm primary" onClick={() => act(u.id, "approve")}>Setujui</button>}{" "}
                    {u.status === "pending" && <button className="btn sm" onClick={() => act(u.id, "reject")}>Tolak</button>}{" "}
                    <button className="btn sm danger" onClick={() => rm(u)}>Hapus</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
