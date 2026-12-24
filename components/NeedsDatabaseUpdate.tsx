/**
 * What a store sees when the app is newer than its database.
 *
 * A server component with no state and no client code: it must render when
 * nothing else can. It says what is wrong, that it is nobody at the store's
 * doing, and exactly what the person who deploys has to run — the same
 * sentence the API gives, so a screenshot of either is enough to act on.
 */
export function NeedsDatabaseUpdate({ message }: { message: string }) {
  return (
    <main className="needs-update">
      <div className="needs-update-card">
        <h1>Ticket Ledger needs a database update</h1>
        <p>
          A new version of the app has been published, but the update it needs on the database has not been
          run yet. Nothing at the store is wrong and nothing has been lost — the app is refusing to open until
          the two match, rather than showing figures it cannot trust.
        </p>
        <pre>{message}</pre>
        <p className="needs-update-note">Once it has been run, refresh this page.</p>
      </div>
    </main>
  );
}
