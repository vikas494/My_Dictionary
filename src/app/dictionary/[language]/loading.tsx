export default function DictionaryLoading() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 pb-20 sm:px-6 animate-fade-up">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2.5">
          <div className="skeleton-line h-6 w-28 rounded-full" />
          <div className="skeleton-line h-10 w-64 rounded-xl" />
          <div className="skeleton-line h-4 w-72 max-w-full rounded" />
        </div>
        <div className="flex gap-2">
          <div className="skeleton-line h-10 w-28 rounded-xl" />
          <div className="skeleton-line h-10 w-20 rounded-xl" />
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
        <div className="skeleton-line h-12 flex-1 rounded-xl" />
        <div className="skeleton-line h-12 w-44 rounded-xl" />
      </div>

      <div className="mt-7 space-y-3">
        <div className="skeleton-line h-5 w-8 rounded" />
        <div className="skeleton-line h-[74px] w-full rounded-2xl" />
        <div className="skeleton-line h-[74px] w-full rounded-2xl" />
        <div className="skeleton-line h-[74px] w-full rounded-2xl" />
      </div>
    </div>
  );
}
