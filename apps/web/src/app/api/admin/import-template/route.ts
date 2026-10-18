import { NextResponse } from "next/server";
import { requireCapability } from "@/lib/auth";
import { IMPORT_COLUMNS, templateCsv, type ImportEntity } from "@/server/services/import-admin";
import { parseCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

/** GET /api/admin/import-template?entity=students|faculty|courses[&format=xlsx] */
export async function GET(request: Request) {
  await requireCapability("users.manage");
  const url = new URL(request.url);
  const entity = (url.searchParams.get("entity") ?? "students") as ImportEntity;
  const format = url.searchParams.get("format") ?? "csv";
  if (!Object.hasOwn(IMPORT_COLUMNS, entity)) {
    return NextResponse.json({ error: "unknown_entity" }, { status: 400 });
  }

  if (format === "xlsx") {
    const XLSX = await import("xlsx");
    const rows = parseCsv(templateCsv(entity));
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = IMPORT_COLUMNS[entity].map((c) => ({ wch: Math.max(12, Math.min(28, c.length + 8)) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, entity.slice(0, 30));
    const buffer = XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="unisphere-import-${entity}.xlsx"`,
        "cache-control": "no-store",
      },
    });
  }

  return new NextResponse(templateCsv(entity), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="unisphere-import-${entity}.csv"`,
      "cache-control": "no-store",
    },
  });
}
