import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import HomeDashboard from "@/app/home-dashboard";
import { INSTALLATION_SESSION_COOKIE, verifySessionToken } from "@/lib/installation-auth";

async function HomePageContent() {
  await connection();
  const cookieStore = await cookies();
  const session = verifySessionToken(cookieStore.get(INSTALLATION_SESSION_COOKIE)?.value);

  if (!session) redirect("/login");

  if (session.role === "worker") redirect("/worker");
  if (session.role === "gsb_worker") redirect("/gsb-amc");
  if (session.role === "field_technician") redirect("/installations");

  return <HomeDashboard />;
}

export default function HomePage() {
  return (
    <Suspense fallback={null}>
      <HomePageContent />
    </Suspense>
  );
}
