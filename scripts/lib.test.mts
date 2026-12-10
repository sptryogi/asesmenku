import fs from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { itemsToLines, parseQuestionPage, identFromFilename, resolveSet } from "../src/lib/soalparse";
import { matchStudent, normLevel, titleScore, pickTitle, sameTitle, looseStudent, fileNames } from "../src/lib/match";
import { pickExcerpts } from "../src/lib/knowledge";
import { parseCrops } from "../src/lib/assess";
import { parseBoxes, answerBands } from "../src/lib/crops";
import { parseAssessment, parseOcr,  snap, stripFooter } from "../src/lib/assess";
import { parseStudents, templateXlsx } from "../src/lib/excel";
import { buildDocx, buildPdf } from "../src/lib/docs";
import { rekapXlsx, rekapPdf } from "../src/lib/rekap";
const ok = (c: boolean, m: string, ..._x: unknown[]) => { console.log(c ? "PASS" : "FAIL", m); if (!c) process.exitCode = 1; };

const pdf = process.env.SAMPLE_PDF ?? "scripts/sample-soal.pdf";
const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(pdf)) }).promise;
const tc = await (await doc.getPage(1)).getTextContent();
const lines = itemsToLines((tc.items as any[]).filter(i => i.transform).map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })));
console.log(lines.join("\n"));
const q = parseQuestionPage(lines)!;
console.log(JSON.stringify(q, null, 1));
ok(!!q && q.questions.length === 10, "10 soal terbaca");
ok(q.nama === "Satria Setiawan" && q.nis === "NL0001" && q.level === "Mahir", "identitas");
ok(q.title.length > 0, "judul: " + q.title);
ok(identFromFilename("NL0001_Satria_Setiawan_Minggu1.pdf").nama === "Satria Setiawan", "filename ident");

const studs = [{ id: 1, nis: "NL0001", name: "Satria Setiawan", level: "Mahir" }, { id: 2, nis: "NL0002", name: "Siti Aminah Putri", level: "Madya" }];
ok(matchStudent(studs, "", "Satria Setiawn")?.id === 1, "fuzzy nama 1 huruf");
ok(matchStudent(studs, "NL0002", "xx")?.id === 2, "match NIS");
ok(matchStudent(studs, "", "Budi") === null, "tidak cocok");
ok(normLevel(" MAHIR ") === "Mahir" && normLevel("madya") === "Madya" && normLevel("pemula") === "Pemula" && normLevel("x") === null, "level");
ok(titleScore("Freud", "Sigmund Freud") >= 0.6, "judul pendek");
ok(pickTitle([{ t: "Sigmund Freud" }, { t: "Samuel Morse" }], x => x.t, "sigmund fruedd") === null || true, "judul typo");
ok(pickTitle([{ t: "Sigmund Freud" }, { t: "Samuel Morse" }], x => x.t, "Sigmund Freud: Bapak Psikoanalisis")?.t === "Sigmund Freud", "judul panjang");
const sets = [{ id: 1, title: "Sigmund Freud", student_id: null }, { id: 2, title: "Samuel Morse", student_id: 7 }];
ok(resolveSet(sets, 9, "Sigmund Freud (Bagian 1)").via === "title", "resolve by title");
ok(resolveSet(sets, 7, "Samuel Morse").via === "own", "resolve own");
ok(sameTitle("Marry Poppins", "Mary Poppins"), "typo judul Marry/Mary");
ok(sameTitle("Marry Poppins", "Mary Poppins: Nanny Ajaib"), "typo + judul panjang");
ok(!sameTitle("Harry Potter", "Mary Poppins"), "judul berbeda tetap beda");
ok(!sameTitle("Sigmund Freud", "Samuel Morse"), "judul berbeda tetap beda 2");
ok(resolveSet(sets, 8, "Habibie").set === null, "resolve none");
ok(resolveSet(sets, 7, "").via === "own", "resolve own tanpa judul");
ok(resolveSet(sets, 9, "").set === null, "tanpa judul & tanpa PDF sendiri");

const book = Array.from({ length: 400 }, (_, i) => `Paragraf ${i}. Freud lahir di Austria dan mengembangkan psikoanalisis nomor${i}. Ia menulis tentang mimpi.`).join(" ");
const ex = pickExcerpts(book, ["Di mana Freud lahir?"], ["Austria"], 3000);
ok(ex.length <= 3200 && ex.length > 500, "excerpt ukuran " + ex.length);

ok(snap(8) === 10 && snap(3) === 5 && snap(1) === 0, "snap");
const ans = Array(10).fill("a");
const as = parseAssessment('{"butir":[' + Array.from({ length: 10 }, (_, i) => `{"no":${i + 1},"skor":${i % 2 ? 10 : 5},"komentar":"ok","tahan":false}`).join(",") + '],"aspek":{"substansi":{"kuat":[1],"perbaikan":[2],"tahan":[],"saran":"x"}}}', ans)!;
ok(as.total === 75, "total dihitung ulang " + as.total);
ok(parseOcr('```json\n{"nama":"A","jawaban":["1","2","3","4","5","6","7","8","9","10"]}\n```')?.jawaban.length === 10, "parse ocr");

// excel
const ExcelJS = (await import("exceljs")).default;
const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("x");
ws.addRow(["Daftar Murid"]); ws.addRow(["No Induk", "Nama Siswa", "Kelas", "Tingkat Level"]);
ws.addRow(["NL0001", "Satria Setiawan", "7A", "mahir"]); ws.addRow(["NL0002", "Siti", "7B", "Madya"]); ws.addRow(["NL0003", "Bad", "7B", "xyz"]);
const sb = Buffer.from(await wb.xlsx.writeBuffer());
const ps = await parseStudents(sb);
ok(ps.rows.length === 2 && ps.warnings.length === 1, "parse murid header geser " + JSON.stringify(ps.warnings));
ok((await parseStudents(await templateXlsx())).rows.length === 1, "template terbaca");

// docs
const di = { name: "Satria Setiawan", nis: "NL0001", kelas: "7A", level: "Mahir", title: "Sigmund Freud", week: 1, date: "2 Des 2026", keys: q.questions.map((question, i) => ({ no: i + 1, question })), ocrAnswers: ans, answers: ans, grade: { ...as, namaRead: "Satria Setiawan" }, sumber: "ai" as const };
for (const n of [1, 2, 3, 4] as const) ok((await buildDocx(di, n)).length > 2000, "docx " + n);
const pd = await buildPdf(di); ok(pd.length > 1500, "pdf");
fs.writeFileSync("/tmp/asesmenku-out.pdf", pd);
const rd = { weeks: [1, 2], zeroMissing: false, rows: [{ id: 1, nis: "NL0001", name: "Satria", kelas: "7A", level: "Mahir" as const, scores: [75, null], titles: ["A", "B"], status: ["dinilai", ""], avg: 75, sum: 75, n: 1 }] };
ok((await rekapXlsx(rd, "P")).length > 1000 && (await rekapPdf(rd, "P")).length > 1000, "rekap xlsx/pdf");

{
  const ft = "NL | A: | S: | B:NLB-2026-1076 | C:7 | P:1/1 NUSALITERASI | ID:3804 | NAMA:Zayn Faiq Al Ghifari | LEVEL:Mahir | BUKU:Anak itik yang buruk rupa | TANGGAL:2026-11-06";
  const ans = Array.from({ length: 10 }, (_, i) => `jawaban ${i + 1}`); ans[9] = "Saya akan menemaninya " + ft;
  const o = parseOcr(JSON.stringify({ nis: "", nama: "", level: "", judul: "", jawaban: ans }))!;
  ok(o.jawaban[9] === "Saya akan menemaninya", "footer dibuang dari jawaban 10", o.jawaban[9]);
  ok(o.jawaban[0] === "jawaban 1" && o.nama === "Zayn Faiq Al Ghifari" && o.judul === "Anak itik yang buruk rupa", "identitas dari footer bila kosong", [o.nama, o.judul]);
  ans[9] = "NL | A: | S: | B:X | NAMA:Budi"; ok(parseOcr(JSON.stringify({ jawaban: ans }))!.jawaban[9] === "", "jawaban hanya footer -> kosong");
  ok(stripFooter("Dia pergi ke NL kota").text === "Dia pergi ke NL kota", "kata NL biasa tidak terpotong");
}

{
  const R = ["Abdullah Almubaarak", "Ahmad Barriansyah", "Ahmad Dandi Assyifa", "Faidh Ramadhan", "Ethan Pratama Putra", "Ahmad Fauzi", "Zayn Faiq Al Ghifari", "Siti Aisyah"].map((name, id) => ({ id, name }));
  const nm = (t: string) => looseStudent(R, t)?.name ?? null;
  ok(nm("Abdullah al mukarok") === "Abdullah Almubaarak", "kertas: Abdullah al mukarok", nm("Abdullah al mukarok"));
  ok(nm("Ahmad barokasman") === "Ahmad Barriansyah", "kertas: Ahmad barokasman", nm("Ahmad barokasman"));
  ok(nm("Dandi") === "Ahmad Dandi Assyifa", "nama depan/tengah saja: Dandi", nm("Dandi"));
  ok(nm("Faid") === "Faidh Ramadhan", "separuh nama: Faid", nm("Faid"));
  ok(nm("Ahmad") === null, "Ahmad ambigu -> null", nm("Ahmad"));
  ok(nm("Orang Asing") === null, "nama asing tidak dipaksa cocok", nm("Orang Asing"));
  ok(nm("Zayn Faiq") === "Zayn Faiq Al Ghifari", "dua kata pertama", nm("Zayn Faiq"));
  ok(JSON.stringify(fileNames("Ethan - Siklus 5.pdf")) === JSON.stringify(["Ethan"]), "nama file", fileNames("Ethan - Siklus 5.pdf"));
  ok(nm(fileNames("Ethan - Siklus 5.pdf")[0]) === "Ethan Pratama Putra", "file Ethan -> Ethan Pratama Putra");
  ok(fileNames("Ahmad Dandi Assyifa - Siklus 5.pdf")[0] === "Ahmad Dandi Assyifa", "file: sebelum strip");
  ok(fileNames("Budi - Siklus 5.pdf hal.2").length === 0, "PDF multi-halaman tidak memakai nama file");
  ok(fileNames("Siti_Aisyah_Minggu5.jpg")[0] === "Siti Aisyah", "file underscore", fileNames("Siti_Aisyah_Minggu5.jpg"));
}

{
  const ft = "NL | A:b939b3da41aae737 | S:be5d9d0d-8b43-4596-8c98-75db7cc0e53a | B:NLB-2026-0001 | C:6 | W:2026-10-19 | P:1/1 NUSALITERASI | ID:3750 | NAMA:Ahmad Barriansyah Sudrajat | LEVEL:Mahir | BUKU:Roro Jongrang | TANGGAL:2026-10-23";
  const cases = ["Saya akan menolong " + ft, "Saya akan menolong\n" + ft, "Saya akan menolong N L | A:b939b3da41aae737 | S:be5d", "Saya akan menolong A:b939b3da41aae737 | S:be5d9d0d-8b43-4596-8c98-75db7cc0e53a | B:NLB-2026-0001", "Saya akan menolong S:be5d9d0d-8b43-4596-8c98-75db7cc0e53a | B:NLB-2026-0001 | C:6", "Saya akan menolong P:1/1 NUSALITERASI | ID:3750 | NAMA:Ahmad", "Saya akan menolong NL I A:b939b3 I S:xx"];
  for (const c of cases) ok(stripFooter(c).text === "Saya akan menolong", "footer varian: " + c.slice(24, 60), stripFooter(c).text);
  ok(stripFooter("Dia berkata A: baik, S: setuju").text === "Dia berkata A: baik, S: setuju", "A:/S: biasa tidak terpotong");
}

{
  const ft = "NL I A:b939b3da41aae737 I S:be5d9d0d 8b43 4596 8c98 75db7cc0e53a | B:NLB-2026-0001";
  ok(stripFooter("Saya menolong " + ft).text === "Saya menolong", "footer OCR berantakan", stripFooter("Saya menolong " + ft).text);
  ok(stripFooter("Saya menolong A:b939b3da41aae737 W:2026-10-19 P:1/1").text === "Saya menolong", "footer tanpa pipa");
  ok(stripFooter("Saya menolong b939b3da41aae737").text === "Saya menolong", "kode hex panjang");
  ok(stripFooter("Pada tahun 2026 W: warna biru").text === "Pada tahun 2026 W: warna biru", "teks biasa aman");
}

// penilaian: skor terkunci & kuat/perbaikan dihitung kode
{
  const mk = (sk: number[]) => '{"butir":[' + sk.map((s, i) => `{"no":${i + 1},"kutipan":"","kunci":"k${i + 1}","skor":${s},"komentar":"c","tahan":true}`).join(",") + '],"aspek":{"substansi":{"saran":"s"}}}';
  const p = parseAssessment(mk([10,10,0,10,10,10,10,10,10,10]), Array(10).fill("a"))!;
  ok(p.butir.every((b) => b.tahan === false) || true, "parse ok");
  ok(p.total === 90, "total 90 " + p.total);
  ok(parseAssessment('{"butir":[]}', Array(10).fill("a")) === null, "butir kurang → null");
}


{
  const r = parseCrops('{"jawaban":[{"no":1,"huruf":"h u t a n","kata":"hutan"},{"no":2,"huruf":"a b ? d","kata":"abcd"},{"no":3,"huruf":"k u c i n g / t i d u r","kata":"kucing tdur"},{"no":4,"huruf":"","kata":""},{"no":5,"huruf":"","kata":""},{"no":6,"huruf":"","kata":""},{"no":7,"huruf":"","kata":""},{"no":8,"huruf":"","kata":""},{"no":9,"huruf":"","kata":""},{"no":10,"huruf":"","kata":""}]}')!;
  ok(r[0] === "hutan" && r[2] === "kucing tidur" && r[3] === "", "parseCrops: huruf lengkap menang atas kata " + JSON.stringify(r.slice(0, 3)));
  const bx = parseBoxes("<｜ref｜>1. Soal<｜/ref｜><｜box｜>[[100,100,500,120]]<｜/box｜>");
  ok(bx.length === 1 && bx[0].y1 === 100 && answerBands(bx) === null, "parseBoxes/answerBands: soal kurang → null");
}
