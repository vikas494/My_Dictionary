export function WordCardSkeleton({ word }: { word?: string }) {
  return (
    <div
      role="status"
      aria-label="Looking up word definition"
      className="surface-card rounded-2xl p-6 sm:p-8 animate-fade-up"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="skeleton-line h-6 w-24 rounded-full" />
        <div className="skeleton-line h-6 w-28 rounded-full" />
      </div>

      <div className="mt-5">
        {word ? (
          <p className="font-editorial text-4xl font-medium tracking-tight text-ink sm:text-5xl">
            {word}
          </p>
        ) : (
          <div className="skeleton-line h-11 w-48 rounded-lg" />
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div className="skeleton-line h-5 w-32 rounded-md" />
          <div className="skeleton-line h-5 w-24 rounded-md" />
          <div className="skeleton-line h-9 w-24 rounded-full" />
        </div>
      </div>

      <div className="my-6 border-t border-hairline" />

      <div className="space-y-2.5">
        <div className="skeleton-line h-3.5 w-28 rounded" />
        <div className="skeleton-line h-5 w-full rounded" />
        <div className="skeleton-line h-5 w-5/6 rounded" />
      </div>

      <div className="mt-7 grid gap-4 sm:grid-cols-2">
        <div className="skeleton-line h-20 w-full rounded-xl" />
        <div className="skeleton-line h-20 w-full rounded-xl" />
      </div>

      <div className="mt-7 flex flex-wrap gap-2">
        <div className="skeleton-line h-9 w-20 rounded-full" />
        <div className="skeleton-line h-9 w-24 rounded-full" />
        <div className="skeleton-line h-9 w-16 rounded-full" />
        <div className="skeleton-line h-9 w-28 rounded-full" />
      </div>

      <p className="mt-6 text-xs text-ink-muted">
        Consulting Gemini dictionary &amp; saving locally for instant future lookups...
      </p>
    </div>
  );
}
