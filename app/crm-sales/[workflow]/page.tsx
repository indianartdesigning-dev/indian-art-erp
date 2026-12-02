import Link from "next/link";
import { notFound } from "next/navigation";
import CrmSalesWorkspace from "@/app/crm-sales/crm-sales-workspace";
import { CRM_SALES_CATEGORIES } from "@/lib/crm-sales-types";

export function generateStaticParams() {
  return CRM_SALES_CATEGORIES.map((workflow) => ({ workflow }));
}

export default async function CrmSalesWorkflowPage({
  params,
}: {
  params: Promise<{ workflow: string }>;
}) {
  const { workflow } = await params;
  const category = CRM_SALES_CATEGORIES.find((candidate) => candidate === workflow);

  if (!category) notFound();

  return (
    <>
      <div className="border-b border-slate-200 bg-white px-5 py-3 md:px-8">
        <Link href="/crm-sales" className="inline-flex rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          ← Back to CRM &amp; Sales
        </Link>
      </div>
      <CrmSalesWorkspace workflow={category} />
    </>
  );
}
