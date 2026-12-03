// Membaca halaman PDF daftar pertanyaan "ASESMEN MEMBACA" (judul, identitas murid, soal 1-10). Murni: dipakai di browser dan di tes.
import { pickTitle, sameTitle } from "./match";

export type TextItem = { str: string; x: number; y: number; w: number };

/** Susun item teks PDF menjadi baris (dikelompokkan per koordinat y, diurut x, atas ke bawah). */
export function itemsToLines(items: TextItem[]): string[] {
  const rows: { y: number; its: TextItem[] }[] = [];
  for (const it of items) {
    if (!it.str) continue;
    const row = rows.find((r) => Math.abs(r.y - it.y) <= 3);
    if (row) row.its.push(it);
    else rows.push({ y: it.y, its: [it] });
  }
  rows.sort((a, b) => b.y - a.y);
  const lines: string[] = [];
  for (const r of rows) {
    r.its.sort((a, b) => a.x - b.x);
    let s = "";
    let end = -1e9;
    for (const it of r.its) {
      const gap = it.x - end;
      if (s && gap > 1.5 && !/\s$/.test(s) && !/^\s/.test(it.str)) s += " ";
      s += it.str;
      end = it.x + it.w;
    }
    s = s.replace(/\s+/g, " ").trim();
    if (s) lines.push(s);
  }
  return lines;
}

export type QuestionPage = {
  title: string;
  nama: string;
  nis: string;
  kelas: string;
  level: string;
  tanggal: string;
  code: string;
  questions: string[];
  warnings: string[];
};

const FOOT = /^(?:[A-Z0-9]{2,}(?:-[A-Z0-9]+)+\s+)?\d+\s*\/\s*\d+$/;
const CODE = /^[A-Z0-9]{2,}(?:-[A-Z0-9]+)+/;
const LABELS = /(Nama|NIS|Kelas|Level|Tanggal)\s*:/gi;

/** Satu halaman -> judul + identitas + daftar soal. null bila halaman bukan lembar asesmen (tidak ada "Nama:" / soal bernomor). */
export function parseQuestionPage(lines: string[]): QuestionPage | null {
  const iNama = lines.findIndex((l) => /^Nama\s*:/i.test(l));
  if (iNama < 0) return null;
  const iHead = lines.findIndex((l) => /asesmen/i.test(l));
  const titleLines = lines.slice(iHead >= 0 && iHead < iNama ? iHead + 1 : 0, iNama);
  const title = titleLines.join(" ").replace(/\s+/g, " ").trim();

  const iQ = lines.findIndex((l, i) => i > iNama && /^1\s*[.)]\s*\S/.test(l));
  if (iQ < 0) return null;
  const ident = lines.slice(iNama, iQ).join(" ");
  const f: Record<string, string> = {};
  const marks = [...ident.matchAll(LABELS)];
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].index! : ident.length;
    f[m[1].toLowerCase()] = ident.slice(m.index! + m[0].length, end).trim();
  });

  const qs: string[] = [];
  let code = "";
  let expect = 1;
  for (const l of lines.slice(iQ)) {
    if (FOOT.test(l)) {
      code = l.match(CODE)?.[0] ?? "";
      break;
    }
    const m = /^(\d{1,2})\s*[.)]\s*(.*)$/.exec(l);
    if (m && Number(m[1]) === expect) {
      qs.push(m[2].trim());
      expect++;
    } else if (qs.length) qs[qs.length - 1] = `${qs[qs.length - 1]} ${l}`.trim();
  }
  const warnings: string[] = [];
  if (!title) warnings.push("judul tidak terbaca");
  if (qs.length !== 10) warnings.push(`terbaca ${qs.length} soal (seharusnya 10)`);
  return { title, nama: f.nama ?? "", nis: f.nis ?? "", kelas: f.kelas ?? "", level: f.level ?? "", tanggal: f.tanggal ?? "", code, questions: qs, warnings };
}

/** Isi identitas dari nama berkas bila kosong di halaman, mis. "NL0001_Satria_Setiawan_Minggu1.pdf". */
export function identFromFilename(name: string): { nis: string; nama: string } {
  const base = name.replace(/\.[a-z0-9]+$/i, "");
  const parts = base.split(/[_\s]+/).filter(Boolean);
  const nis = parts.length && /\d/.test(parts[0]) && /^[A-Za-z]*\d+$/.test(parts[0]) ? parts[0] : "";
  const rest = parts.slice(nis ? 1 : 0).filter((p) => !/^(minggu|week|m)\d*$/i.test(p) && !/^\d+$/.test(p));
  return { nis, nama: rest.join(" ") };
}

export type SetLite = { id: number; title: string; student_id: number | null };

/**
 * Soal untuk satu lembar scan (tanpa alokasi): (1) PDF atas nama murid itu (bila ada beberapa, dipilih yang judulnya cocok dengan judul di kertas),
 * (2) soal generik / milik murid lain yang judulnya mirip dengan judul yang tertulis di kertas.
 */
export function resolveSet<T extends SetLite>(sets: T[], studentId: number, judul: string): { set: T; via: "own" | "title" } | { set: null; via: null; warn: string } {
  const own = sets.filter((s) => s.student_id === studentId);
  if (own.length === 1) return { set: own[0], via: "own" };
  if (own.length > 1) {
    const m = judul ? own.find((s) => sameTitle(s.title, judul)) : null;
    if (m) return { set: m, via: "own" };
  }
  if (judul) {
    const pool = sets.filter((s) => s.student_id !== studentId);
    const generic = pool.filter((s) => s.student_id === null);
    const hit = pickTitle(generic, (s) => s.title, judul) ?? pickTitle(pool, (s) => s.title, judul);
    if (hit) return { set: hit, via: "title" };
    return { set: null, via: null, warn: `Judul di kertas "${judul}" tidak cocok dengan daftar soal yang diunggah minggu ini.` };
  }
  return { set: null, via: null, warn: "Judul buku di kertas tidak terbaca dan murid ini tidak punya PDF soal sendiri." };
}
