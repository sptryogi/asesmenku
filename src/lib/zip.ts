// ZIP bertahap (streaming): tidak menampung semua scan di memori dan tidak terkena batas 4,5 MB respons fungsi Vercel.
import { Zip, ZipPassThrough } from "fflate";

export type ZipEntry = { name: string; data: Uint8Array };

export function zipResponse(filename: string, gen: () => AsyncGenerator<ZipEntry>): Response {
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const z = new Zip((err, chunk, final) => {
        if (err) ctrl.error(err);
        else {
          ctrl.enqueue(chunk);
          if (final) ctrl.close();
        }
      });
      try {
        for await (const f of gen()) {
          const e = new ZipPassThrough(f.name); // docx/jpg/pdf sudah terkompresi: simpan apa adanya
          z.add(e);
          e.push(f.data, true);
        }
        z.end();
      } catch (e) {
        ctrl.error(e);
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${filename}"`, "cache-control": "no-store" } });
}

export function fileResponse(data: Uint8Array | Buffer, filename: string, type: string): Response {
  return new Response(new Uint8Array(data), { headers: { "content-type": type, "content-disposition": `attachment; filename="${filename}"`, "cache-control": "no-store" } });
}
