import { templateXlsx } from "@/lib/excel";
import { fileResponse } from "@/lib/zip";

export const GET = async () => fileResponse(await templateXlsx(), "Template_Data_Murid.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
