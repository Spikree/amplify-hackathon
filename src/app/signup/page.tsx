import type { Metadata } from "next";
import { SignupScreen } from "@/components/auth/screens";

export const metadata: Metadata = { title: "Sign up | Sam’s Out" };

export default function Page() {
  return <SignupScreen />;
}
