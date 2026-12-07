import { redirect } from "next/navigation";
import { isConfigured } from "@/lib/auth/store";
import { LoginForm } from "./form";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!isConfigured()) redirect("/setup");
  const { next } = await searchParams;
  // Only same-site paths: never an absolute URL or a protocol-relative one.
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  return <LoginForm next={target} />;
}
