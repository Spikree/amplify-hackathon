import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LoginScreen } from "@/components/auth/screens";
import { getManager } from "@/server/auth";

export const metadata: Metadata = { title: "Log in | Covered" };

export default function Page() {
  return (
    <>
      <Suspense>
        <SkipIfLoggedIn />
      </Suspense>
      <LoginScreen />
    </>
  );
}

async function SkipIfLoggedIn() {
  // If the login can't be checked, the form is still the right thing to show.
  if (await getManager().catch(() => null)) redirect("/app");
  return null;
}
