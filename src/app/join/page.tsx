import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { Join } from "@/components/team/Join";

export const metadata: Metadata = { title: "Join a team | Covered", robots: { index: false } };

/** Where an invite for a manager opens: /join#secret. Like a staff link, see /me for why. */
export default function Page() {
  return (
    <>
      <SiteHeader links={false} />
      <main className="wrap">
        <Join />
      </main>
    </>
  );
}
