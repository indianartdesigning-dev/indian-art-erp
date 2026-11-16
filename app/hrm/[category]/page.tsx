import { notFound } from "next/navigation";
import HrmWorkspace from "../hrm-workspace";
import { HRM_CATEGORIES } from "@/lib/hrm-types";

export default async function HrmCategoryPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const { category } = await params;
  const selectedCategory = HRM_CATEGORIES.find((entry) => entry === category);
  if (!selectedCategory) notFound();
  return <HrmWorkspace category={selectedCategory} />;
}
