import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/auth/redirect";
import { isConfigured } from "@/lib/auth/store";
import { LoginForm } from "./form";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!isConfigured()) redirect("/setup");
  const { next } = await searchParams;
  // Only paths on this app: never an absolute, protocol-relative or backslash URL.
  return <LoginForm next={safeNextPath(next)} />;
}
