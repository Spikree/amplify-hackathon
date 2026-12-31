import { CircleCheck } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LoginScreen } from "@/components/auth/screens";
import { getManager } from "@/server/auth";

export const metadata: Metadata = { title: "Log in | Covered" };

export default function Page({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <Suspense>
        <SkipIfLoggedIn />
      </Suspense>
      <LoginScreen
        notice={
          <Suspense>
            <EmailConfirmed searchParams={searchParams} />
          </Suspense>
        }
      />
    </>
  );
}

async function SkipIfLoggedIn() {
  // If the login can't be checked, the form is still the right thing to show.
  if (await getManager().catch(() => null)) redirect("/app");
  return null;
}

async function EmailConfirmed({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  if (!(await searchParams).confirmed) return null;
  return (
    <p
      role="status"
      className="mt-6 flex items-center justify-center gap-3 rounded-2xl bg-muted px-4 py-3 leading-snug"
    >
      <CircleCheck className="size-5 shrink-0 text-shift-yellow" />
      <span>
        <strong className="font-semibold">Email confirmed.</strong> Log in to get started.
      </span>
    </p>
  );
}
