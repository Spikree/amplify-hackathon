import type { ReactNode } from "react";

/** The app's one kind of box: a white window on a grey tray, like the rota on the home page. */
export function Tray({
  title,
  note,
  className = "",
  children,
}: {
  title?: string;
  note?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`min-w-0 rounded-3xl bg-muted p-2 ${className}`}>
      {title && (
        <div className="px-4 pt-3 pb-4">
          <h2 className="text-heading">{title}</h2>
          {note && <p className="pt-0.5 text-muted-foreground">{note}</p>}
        </div>
      )}
      {/* Clipped, not hidden, so something inside can still stick to the top of the screen. */}
      <div className="overflow-clip rounded-2xl bg-background">{children}</div>
    </section>
  );
}
