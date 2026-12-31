import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireManager } from "@/server/auth";

export const metadata: Metadata = { title: "Your rota | Covered" };

export default function Page() {
  return (
    <Suspense fallback={<p className="pt-10 text-xl">Opening your rota…</p>}>
      <Welcome />
    </Suspense>
  );
}

async function Welcome() {
  const { name } = await requireManager();
  return (
    <div className="max-w-[40rem] pt-10">
      <h1 className="break-words font-display text-[clamp(2rem,9vw,2.75rem)] leading-[1.05] tracking-[-0.01em]">
        You’re in, {name}
      </h1>
      <p className="pt-3 text-xl text-pretty">
        Your account is ready. Setting up your team and its rota comes next, and isn’t built yet.
      </p>
      <p className="pt-6">
        Until then, you can{" "}
        <Link href="/demo" className="font-bold underline underline-offset-4 hover:decoration-2">
          try the made-up cafe
        </Link>
        .
      </p>
    </div>
  );
}
