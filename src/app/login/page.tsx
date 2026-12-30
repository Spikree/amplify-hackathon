import type { Metadata } from "next";
import { LoginScreen } from "@/components/auth/screens";

export const metadata: Metadata = { title: "Log in | Covered" };

export default function Page() {
  return <LoginScreen />;
}
