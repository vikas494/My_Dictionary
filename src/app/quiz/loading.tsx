export default function QuizLoading() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 pb-20 sm:px-6 animate-fade-up">
      <div className="skeleton-line h-6 w-48 rounded-full" />
      <div className="mt-3 skeleton-line h-10 w-56 rounded-xl" />
      <div className="mt-2 skeleton-line h-4 w-72 max-w-full rounded" />

      <div className="mt-6 skeleton-line h-56 w-full rounded-3xl" />
      <div className="mt-6 skeleton-line h-64 w-full rounded-3xl" />
    </div>
  );
}
