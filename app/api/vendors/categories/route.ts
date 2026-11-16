import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { DEFAULT_VENDOR_CATEGORIES } from "@/lib/vendor-types";

function categoriesWithDefaults(saved: string[]) {
  const categories = new Map<string, string>();
  [...DEFAULT_VENDOR_CATEGORIES, ...saved]
    .map((category) => category.trim())
    .filter(Boolean)
    .forEach((category) => {
      const key = category.toLocaleLowerCase();
      if (!categories.has(key)) categories.set(key, category);
    });
  return [...categories.values()].sort((first, second) => first.localeCompare(second));
}

export async function GET() {
  try {
    const categories = categoriesWithDefaults(readRecords<string>("vendor-categories.json"));
    return NextResponse.json(categories, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Vendor categories GET error:", error);
    return NextResponse.json({ error: "Vendor categories could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json() as { name?: unknown };
    const name = typeof data.name === "string" ? data.name.trim() : "";
    if (!name) return NextResponse.json({ error: "Enter a category name." }, { status: 400 });
    if (name.length > 80) return NextResponse.json({ error: "Category names cannot exceed 80 characters." }, { status: 400 });

    const savedCategories = readRecords<string>("vendor-categories.json");
    const categories = categoriesWithDefaults(savedCategories);
    const existing = categories.find((category) => category.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (!existing) {
      savedCategories.push(name);
      writeRecords("vendor-categories.json", savedCategories);
    }

    return NextResponse.json(categoriesWithDefaults([...savedCategories, name]));
  } catch (error) {
    console.error("Vendor categories POST error:", error);
    return NextResponse.json({ error: "Vendor category could not be saved." }, { status: 500 });
  }
}
