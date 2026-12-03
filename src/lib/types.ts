export type Level = "Pemula" | "Madya" | "Mahir";
export const LEVELS: Level[] = ["Pemula", "Madya", "Mahir"];

export type Program = { id: number; name: string; week_from: number; week_to: number; students: number; weeks_done: number[] };
export type Student = { id: number; program_id: number; nis: string; name: string; kelas: string; level: Level };

export type Result = { ok: true; message: string; warnings?: string[] } | { ok: false; error: string; details?: string[] };

export type QuestionSetRow = { id: number; week: number; title: string; student_id: number | null; nis_read: string; name_read: string; level_read: string; questions: string[]; source: string };
