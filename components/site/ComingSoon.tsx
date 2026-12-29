import Link from "next/link";
import styles from "./ComingSoon.module.css";

/**
 * The public front page, shown on the company's own domain to anybody who
 * is not signed in.
 *
 * A server component with no state, no client code and no database: it is
 * the one screen a stranger sees, so it must not be able to say "needs a
 * database update" or wait on a query. Its styles are a CSS module rather
 * than more of globals.css so that nothing here can restyle the app, and
 * nothing in the app's themes can restyle this.
 *
 * The name is set in type. There is no logo yet; when there is one it
 * replaces the wordmark and nothing else moves.
 */
export function ComingSoon() {
  return (
    <div className={styles.sky}>
      <div className={styles.sun} aria-hidden="true" />
      <div className={styles.ground} aria-hidden="true" />

      <header className={styles.top}>
        <Link className={styles.signin} href="/login">
          Sign in
        </Link>
      </header>

      <main className={styles.main}>
        <p className={styles.soon}>Coming soon</p>
        <h1 className={styles.name}>
          Dawn <span>POS</span>
        </h1>
        <p className={styles.line}>The register and the back office for convenience stores and gas stations.</p>
        <p className={styles.parts}>Register · Lottery · Daily close-out · Fuel · Invoices · Reports</p>
      </main>

      <footer className={styles.foot}>© {new Date().getFullYear()} Dawn POS</footer>
    </div>
  );
}
