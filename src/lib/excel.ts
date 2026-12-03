// Baca Excel murid dengan header fleksibel (nama kolom tidak harus persis), dan tulis template/rekap.
import ExcelJS from "exceljs";
import { fold, normLevel } from "./match";
import type { Level } from "./types";

export type Field = "nis" | "nama" | "kelas" | "level" | "judul";

/** Kolom mana pun dikenali dari judulnya: sinonim persis dulu, lalu awalan. */
export function fieldOf(header: string): Field | null {
  const f = fold(header);
  if (!f) return null;
  const is = (...a: string[]) => a.includes(f);
  if (is("judul", "judul buku", "buku", "nama buku", "title", "judul bacaan", "bacaan") || f.startsWith("judul")) return "judul";
  if (is("nis", "nisn", "no induk", "nomor induk", "nomor induk siswa", "no induk siswa", "id siswa", "id murid") || /^(nis|nisn)\b/.test(f)) return "nis";
  if (is("nama", "nama murid", "nama siswa", "murid", "siswa", "nama lengkap", "name") || f.startsWith("nama")) return "nama";
  if (f.startsWith("kelas") || is("rombel", "class")) return "kelas";
  if (f.startsWith("level") || is("tingkat", "jenjang")) return "level";
  // header "gabungan" (mis. "Tingkat Level", "Kelas Murid", "No. NIS"): cari kata kuncinya
  const t = f.split(" ");
  if (t.includes("judul")) return "judul";
  if (t.includes("nis") || t.includes("nisn")) return "nis";
  if (t.includes("level")) return "level";
  if (t.includes("kelas")) return "kelas";
  if (t.includes("nama") && !t.includes("buku")) return "nama";
  return null;
}

async function readRows(buf: Buffer): Promise<{ rows: string[][]; error?: string }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as never);
  } catch {
    return { rows: [], error: "File tidak dapat dibaca. Gunakan file Excel (.xlsx)." };
  }
  const ws = wb.worksheets.find((w) => w.rowCount > 0) ?? wb.worksheets[0];
  if (!ws) return { rows: [], error: "File tidak berisi sheet." };
  const rows: string[][] = [];
  const maxRow = Math.min(ws.rowCount, 5000);
  const maxCol = Math.min(ws.columnCount, 40);
  for (let r = 1; r <= maxRow; r++) {
    const row = ws.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= maxCol; c++) cells.push(String(row.getCell(c).text ?? "").trim());
    rows.push(cells);
  }
  return { rows };
}

/** Cari baris header (dalam 15 baris pertama) yang paling banyak mengandung kolom dikenal. */
function findHeader(rows: string[][]): { at: number; col: Partial<Record<Field, number>> } | null {
  let best: { at: number; col: Partial<Record<Field, number>>; n: number } | null = null;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const col: Partial<Record<Field, number>> = {};
    rows[i].forEach((h, c) => {
      const f = fieldOf(h);
      if (f && col[f] === undefined) col[f] = c;
    });
    const n = Object.keys(col).length;
    if (n >= 2 && (!best || n > best.n)) best = { at: i, col, n };
  }
  return best;
}

export type StudentRow = { row: number; nis: string; name: string; kelas: string; level: Level | null; levelRaw: string };

export async function parseStudents(buf: Buffer): Promise<{ rows: StudentRow[]; warnings: string[]; error?: string }> {
  const { rows, error } = await readRows(buf);
  if (error) return { rows: [], warnings: [], error };
  const h = findHeader(rows);
  const missing = h ? (["nis", "nama", "level"] as Field[]).filter((f) => h.col[f] === undefined) : ["nis", "nama", "level"];
  if (!h || missing.length) return { rows: [], warnings: [], error: `Kolom wajib: NIS, Nama Murid, Kelas, Level. Tidak ditemukan: ${missing.join(", ")}. Terbaca di baris judul: ${h ? rows[h.at].filter(Boolean).join(" | ") : "(tidak ada baris judul)"}` };
  const warnings: string[] = [];
  if (h.col.kelas === undefined) warnings.push("Kolom Kelas tidak ditemukan; kelas dikosongkan.");
  const out: StudentRow[] = [];
  for (let i = h.at + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r.some(Boolean)) continue;
    const get = (f: Field) => (h.col[f] === undefined ? "" : r[h.col[f]!] ?? "");
    const nis = get("nis");
    const name = get("nama");
    const levelRaw = get("level");
    const level = normLevel(levelRaw);
    if (!nis || !name) {
      warnings.push(`Baris ${i + 1} dilewati: ${!nis ? "NIS" : "Nama"} kosong.`);
      continue;
    }
    if (!level) {
      warnings.push(`Baris ${i + 1} (${name}) dilewati: level "${levelRaw}" tidak dikenali (harus Pemula, Madya, atau Mahir).`);
      continue;
    }
    out.push({ row: i + 1, nis, name, kelas: get("kelas"), level, levelRaw });
  }
  return { rows: out, warnings };
}

export async function templateXlsx(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Data Murid");
  const head = ["NIS", "Nama Murid", "Kelas", "Level"];
  ws.addRow(head);
  ws.addRow(["NL0001", "Satria Setiawan", "7A", "Mahir"]);
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4F46E5" } };
  ws.columns = head.map((h) => ({ width: h === "Nama Murid" ? 32 : 14 }));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
