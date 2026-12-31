import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-5 pb-8">
      <div className="min-w-0">
        <h1 className="text-title break-words">{title}</h1>
        <p className="pt-2 text-lg text-balance text-muted-foreground">{description}</p>
      </div>
      {children}
    </div>
  );
}
