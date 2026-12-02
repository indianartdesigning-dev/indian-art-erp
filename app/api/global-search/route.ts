import { NextResponse } from "next/server";
import { sessionFromRequest } from "@/lib/installation-auth";
import { searchGlobalRecords } from "@/lib/global-search";

export async function GET(request: Request): Promise<Response> {
  const session = sessionFromRequest(request);
  if (!session) return NextResponse.json({ error: "Sign in to search ERP records." }, { status: 401 });

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length > 120) {
    return NextResponse.json({ error: "Search terms must be 120 characters or fewer." }, { status: 400 });
  }

  try {
    return NextResponse.json(searchGlobalRecords(query, session), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Global search error:", error);
    return NextResponse.json({ error: "Global search could not read the current ERP records." }, { status: 500 });
  }
}
