import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { UserProvider } from "@/components/providers/UserContext";
import { AppShell } from "@/components/layout/AppShell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();

  if (!user) {
    redirect("/login");
  }

  return (
    <UserProvider
      initialUser={{
        ...user,
        createdAt: user.createdAt.toISOString(),
      }}
    >
      <AppShell>{children}</AppShell>
    </UserProvider>
  );
}
