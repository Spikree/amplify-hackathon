import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Demo, DemoLoading } from "@/components/demo/Demo";
import { pages, titleOf, type PageName } from "@/demo/pages";

type Props = Pick<PageProps<"/demo/[[...page]]">, "params">;

/** They start the same for everyone, so they're all made when the app is built. */
export const generateStaticParams = () => Object.keys(pages).map((page) => ({ page: page ? [page] : [] }));

async function nameIn(params: Props["params"]) {
  const { page: [name, ...more] = [""] } = await params;
  if (more.length || !Object.hasOwn(pages, name)) notFound();
  return name as PageName;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return {
    title: titleOf(await nameIn(params)),
    description: "Try all of Covered with a made-up cafe. No login needed.",
  };
}

export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<DemoLoading />}>
      <KnownPage params={params} />
    </Suspense>
  );
}

async function KnownPage({ params }: Props) {
  await nameIn(params);
  return <Demo />;
}
