import { NextResponse } from "next/server";
import { readRecords } from "@/lib/accounting-store";

type FilingReceipt = {
  id: number;
  receiptName: string;
  receiptType: string;
  receiptData: string;
};

export async function GET(request: Request) {
  try {
    const id = Number(new URL(request.url).searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "A valid receipt ID is required." }, { status: 400 });
    }
    const record = readRecords<FilingReceipt>("gst-return-filings.json").find((entry) => entry.id === id);
    if (!record?.receiptData || !["application/pdf", "image/jpeg", "image/png"].includes(record.receiptType)) {
      return NextResponse.json({ error: "Receipt was not found." }, { status: 404 });
    }
    const fileName = record.receiptName.replace(/["\\\r\n]/g, "_");
    return new Response(new Uint8Array(Buffer.from(record.receiptData, "base64")), {
      headers: {
        "Content-Type": record.receiptType,
        "Content-Disposition": `inline; filename="${fileName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("GST filing receipt GET error:", error);
    return NextResponse.json({ error: "GST receipt could not be loaded." }, { status: 500 });
  }
}
