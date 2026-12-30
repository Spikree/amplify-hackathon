import type { Metadata } from "next";
import { ForgotPasswordScreen } from "@/components/auth/screens";

export const metadata: Metadata = { title: "Forgot your password? | Covered" };

export default function Page() {
  return <ForgotPasswordScreen />;
}
