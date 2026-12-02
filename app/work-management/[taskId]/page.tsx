import WorkTaskDetails from "@/components/work-management/task-details";

export default async function WorkTaskPage({ params }: { params: Promise<{ taskId: string }> }) {
  const { taskId } = await params;
  return <WorkTaskDetails taskId={taskId} />;
}
