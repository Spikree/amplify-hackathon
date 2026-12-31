import Link from "next/link";
import { at } from "./home/pictures";
import { Play } from "./home/Play";
import { Logo } from "./Mark";
import { github } from "./SiteHeader";

const groups = [
  {
    title: "Covered",
    links: [
      { href: "/#how", label: "How it works" },
      { href: "/#rules", label: "The rules" },
      { href: "/demo", label: "Demo" },
      { href: github, label: "GitHub" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/login", label: "Log in" },
      { href: "/signup", label: "Sign up" },
    ],
  },
];

/** The dark footer. It sits behind the page above it, which ends in rounded corners. */
export function SiteFooter({ prefetch }: { prefetch?: false }) {
  return (
    <footer className="on-ink overflow-clip">
      <div className="wrap pt-20 lg:pt-28">
        <div className="flex flex-wrap items-start justify-between gap-12">
          <Logo />
          <nav aria-label="Footer" className="flex gap-16 sm:gap-28">
            {groups.map(({ title, links }) => (
              <div key={title}>
                <h2 className="text-sm text-muted-foreground">{title}</h2>
                <ul className="pt-3">
                  {links.map(({ href, label }) => (
                    <li key={href}>
                      <Link
                        href={href}
                        prefetch={prefetch}
                        className="inline-block py-1.5 font-medium underline-offset-4 hover:underline"
                      >
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <p className="max-w-[46rem] pt-16 text-sm text-pretty text-muted-foreground lg:pt-24">
          The example cafe, its staff and their phone numbers are made up. The people pictured come
          from public domain (CC0) photos and have no connection with Covered. The companies shown
          don’t use or endorse Covered, and their logos belong to them.
        </p>
      </div>
      {/* The letters spring up from below the edge of the page. */}
      <Play
        everyVisit
        aria-hidden="true"
        className="-mb-[0.24em] pt-10 text-center text-[25.5vw] leading-none font-bold tracking-[-0.05em] whitespace-nowrap select-none"
      >
        {[..."Covered"].map((letter, index) => (
          <span key={index} className="play-rise inline-block" style={at(index * 0.07)}>
            {letter}
          </span>
        ))}
      </Play>
    </footer>
  );
}
