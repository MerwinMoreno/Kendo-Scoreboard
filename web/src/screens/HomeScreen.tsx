/** Landing page with links to every screen. The admin area arrives in Milestone 3. */
export function HomeScreen() {
  const courts = [1, 2, 3, 4];
  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="mb-6 text-3xl font-bold">Kendo Scoreboard</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {courts.map((n) => (
          <section key={n} className="rounded-xl border border-neutral-800 bg-neutral-900 p-4">
            <h2 className="mb-3 text-xl font-semibold">Court {n}</h2>
            <div className="flex gap-3">
              <a
                className="flex-1 rounded-lg bg-neutral-100 px-4 py-3 text-center font-semibold text-neutral-900"
                href={`/court/${n}/operator`}
              >
                Operator
              </a>
              <a
                className="flex-1 rounded-lg border border-neutral-600 px-4 py-3 text-center font-semibold"
                href={`/court/${n}/display`}
              >
                Display
              </a>
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
