import { notFound } from "next/navigation";
import ServiceManagementPage from "../service-management-client";
import { SERVICE_VIEW_IDS } from "../service-management-views";

export default async function ServiceWorkflowPage({
  params,
}: {
  params: Promise<{ workflow: string }>;
}) {
  const { workflow } = await params;
  const view = SERVICE_VIEW_IDS.find((viewId) => viewId === workflow);
  if (!view) notFound();
  return <ServiceManagementPage view={view} />;
}
