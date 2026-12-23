export default function HomeLoading() {
  return (
    <div className="mx-auto max-w-2xl px-4 pt-10 pb-24 sm:px-6 animate-fade-up">
      <div className="mx-auto mb-4 skeleton-line h-6 w-44 rounded-full" />
      <div className="mx-auto mb-3 skeleton-line h-12 w-64 rounded-xl" />
      <div className="mx-auto mb-7 skeleton-line h-5 w-80 max-w-full rounded-lg" />
      <div className="skeleton-line h-16 w-full rounded-2xl" />
      <div className="mt-7 grid grid-cols-3 gap-3">
        <div className="skeleton-line h-24 rounded-2xl" />
        <div className="skeleton-line h-24 rounded-2xl" />
        <div className="skeleton-line h-24 rounded-2xl" />
      </div>
      <div className="mt-10 grid gap-3 sm:grid-cols-2">
        <div className="skeleton-line h-20 rounded-2xl" />
        <div className="skeleton-line h-20 rounded-2xl" />
      </div>
    </div>
  );
}
