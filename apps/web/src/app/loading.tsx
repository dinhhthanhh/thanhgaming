export default function Loading() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col justify-center px-4 py-16 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8">
        <div className="h-5 w-48 animate-pulse rounded bg-slate-800" />
        <div className="mt-4 h-10 w-3/4 animate-pulse rounded bg-slate-800" />
        <div className="mt-3 h-4 w-1/2 animate-pulse rounded bg-slate-800" />
      </div>
    </main>
  );
}
