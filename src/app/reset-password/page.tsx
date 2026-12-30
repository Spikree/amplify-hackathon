import type { Metadata } from "next";
import { ResetPasswordScreen } from "@/components/auth/screens";

export const metadata: Metadata = { title: "Set a new password | Covered" };

export default function Page() {
  return <ResetPasswordScreen />;
}
