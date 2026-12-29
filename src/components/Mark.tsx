/** The logo: a gap in the rota, with someone's shift stepping in to cover it. */
export function Mark({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={`shrink-0 overflow-hidden rounded-[22%] ${className}`}
    >
      <path className="fill-apron" d="M0 0h32v32H0z" />
      <path className="fill-white" d="M4 0h4v32H4zM14 0h4v32h-4zM24 0h4v32h-4z" />
      <path className="fill-apron" d="M0 8h18a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H0z" />
      <path className="fill-board-yellow" d="M0 10h18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H0z" />
    </svg>
  );
}
