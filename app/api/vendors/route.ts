import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import type { Vendor } from "@/lib/vendor-types";

type VendorInput = Partial<Vendor>;

function validateVendor(data: VendorInput) {
  if (!String(data.name ?? "").trim()) return "Vendor or company name is required.";
  if (!String(data.phone ?? "").trim()) return "A direct contact number is required.";
  if (!String(data.category ?? "").trim() || String(data.category).trim() === "Other") return "Select or save a vendor category.";

  const email = String(data.email ?? "").trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email address.";

  const creditDays = Number(data.creditDays ?? 0);
  if (!Number.isInteger(creditDays) || creditDays < 0 || creditDays > 365) return "Credit days must be a whole number between 0 and 365.";

  const creditLimitAmount = Number(data.creditLimitAmount ?? 0);
  if (!Number.isFinite(creditLimitAmount) || creditLimitAmount < 0) return "Credit limit amount must be a non-negative number.";

  const rating = Number(data.rating ?? 0);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return "Choose a rating from 1 to 5 stars.";

  return null;
}

function normalizeVendor(data: VendorInput, id: number, createdAt: string): Vendor {
  return {
    id,
    name: String(data.name ?? "").trim(),
    managerName: String(data.managerName ?? "").trim(),
    phone: String(data.phone ?? "").trim(),
    email: String(data.email ?? "").trim(),
    address: String(data.address ?? "").trim(),
    state: String(data.state ?? "").trim(),
    city: String(data.city ?? "").trim(),
    category: String(data.category ?? "").trim(),
    creditDays: Number(data.creditDays ?? 0),
    creditLimitAmount: Number(data.creditLimitAmount ?? 0),
    rating: Number(data.rating ?? 3),
    remarks: String(data.remarks ?? "").trim(),
    active: data.active !== false,
    createdAt,
    updatedAt: new Date().toISOString(),
  };
}

export async function GET() {
  try {
    return NextResponse.json(readRecords<Vendor>("vendors.json"), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Vendors GET error:", error);
    return NextResponse.json({ error: "Vendors could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as VendorInput;
    const error = validateVendor(data);
    if (error) return NextResponse.json({ error }, { status: 400 });

    const vendors = readRecords<Vendor>("vendors.json");
    const id = vendors.reduce((max, vendor) => Math.max(max, vendor.id), 0) + 1;
    const vendor = normalizeVendor(data, id, new Date().toISOString());
    vendors.unshift(vendor);
    writeRecords("vendors.json", vendors);
    return NextResponse.json(vendor, { status: 201 });
  } catch (error) {
    console.error("Vendors POST error:", error);
    return NextResponse.json({ error: "Vendor could not be saved." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const data = await request.json() as VendorInput;
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid vendor ID is required." }, { status: 400 });
    const error = validateVendor(data);
    if (error) return NextResponse.json({ error }, { status: 400 });

    const vendors = readRecords<Vendor>("vendors.json");
    const index = vendors.findIndex((vendor) => vendor.id === id);
    if (index < 0) return NextResponse.json({ error: "Vendor was not found." }, { status: 404 });

    vendors[index] = normalizeVendor(data, id, vendors[index].createdAt);
    writeRecords("vendors.json", vendors);
    return NextResponse.json(vendors[index]);
  } catch (error) {
    console.error("Vendors PUT error:", error);
    return NextResponse.json({ error: "Vendor could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const data = await request.json() as { id?: unknown };
    const id = Number(data.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "A valid vendor ID is required." }, { status: 400 });
    const vendors = readRecords<Vendor>("vendors.json");
    const index = vendors.findIndex((vendor) => vendor.id === id);
    if (index < 0) return NextResponse.json({ error: "Vendor was not found." }, { status: 404 });

    vendors.splice(index, 1);
    writeRecords("vendors.json", vendors);
    return NextResponse.json({ success: true, deleted: true });
  } catch (error) {
    console.error("Vendors DELETE error:", error);
    return NextResponse.json({ error: "Vendor could not be deleted." }, { status: 500 });
  }
}
