import { TopBar } from "@/components/TopBar";
import { Dashboard } from "@/components/Dashboard";
import { requireUser } from "@/lib/session";

export default async function Home() {
  const user = await requireUser();
  return (
    <>
      <TopBar user={user} active="panel" />
      <Dashboard isAdmin={user.role === "admin"} />
    </>
  );
}
