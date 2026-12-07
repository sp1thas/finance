import { redirect } from "next/navigation";
import { isConfigured } from "@/lib/auth/store";
import { SetupForm } from "./form";

export const dynamic = "force-dynamic";

export default function SetupPage() {
  if (isConfigured()) redirect("/login");
  return <SetupForm />;
}
