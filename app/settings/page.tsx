import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { getCoachingSettings } from "@/lib/coaching/settings";
import { CoachingSettingsForm } from "@/components/settings/coaching-settings-form";
import { ApiKeysForm } from "@/components/settings/api-keys-form";
import { SimplePage } from "@/components/ui/simple-page";
import styles from "@/components/ui/simple-page.module.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "Settings | Chess Coach" };
export default async function SettingsPage() {
  const user = await requireUser();
  let settings;
  try { settings = await getCoachingSettings(getDb(), user.id); } catch { /* Render actionable, sanitized failure. */ }
  return <SimplePage narrow title="Settings" description="Choose how Chess Coach helps you learn from your games.">
    <div className={styles.settings}>
      <section className={styles.card} aria-labelledby="coaching-settings-heading">
        <h2 id="coaching-settings-heading" className={styles.cardTitle}>AI coaching</h2>
        <p className={`${styles.hint} mt-2`}>Choose the provider, model, and coaching style for your reviews and weekly plans, or turn AI coaching off to review with Stockfish alone.</p>
        {settings ? <CoachingSettingsForm settings={settings} /> : <p role="alert" className={`${styles.error} mt-6`}>Could not load settings. Start local PostgreSQL, apply migrations, then <a href="/settings" className={styles.link}>try again</a>.</p>}
      </section>
      {settings?.enabled && <section className={styles.card} aria-labelledby="api-keys-heading">
        <h2 id="api-keys-heading" className={styles.cardTitle}>API keys</h2>
        <p className={`${styles.hint} mt-2`}>A key you add here is used for your own reviews and weekly plans instead of the shared server key. It is stored encrypted and is never shown again.</p>
        <ApiKeysForm settings={settings} />
      </section>}
    </div>
  </SimplePage>;
}
