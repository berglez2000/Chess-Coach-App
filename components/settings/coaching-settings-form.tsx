"use client";
import styles from "@/components/ui/simple-page.module.css";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { COACHING_MODELS, PROVIDERS, type CoachingProvider, type CoachingSettings } from "@/lib/coaching/providers";
import { COACHING_PERSONAS, type CoachingPersona } from "@/lib/coaching/personas";

export function CoachingSettingsForm({ settings }: { settings: CoachingSettings }) {
  const router = useRouter();
  const [saved, setSaved] = useState(settings);
  const [enabled, setEnabled] = useState(settings.enabled);
  const [provider, setProvider] = useState(settings.provider);
  const [model, setModel] = useState(settings.model);
  const [persona, setPersona] = useState(settings.persona);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true); setMessage("");
    try {
      const response = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, model, persona, enabled }) });
      const body = await response.json();
      if (!response.ok) { setMessage(body.error?.message ?? "Could not save settings."); return; }
      setSaved(body); setMessage("Coaching settings saved.");
      // The API keys card on this page follows the saved switch.
      if (body.enabled !== saved.enabled) router.refresh();
    } catch { setMessage("Connection lost. Reload settings to check the saved selection."); }
    finally { setPending(false); }
  }
  return <form onSubmit={save} className={styles.form}>
    <p className={styles.saved}>Saved default: <strong>{saved.enabled ? `${PROVIDERS[saved.provider].label} · ${COACHING_MODELS[saved.provider].find(option => option.id === saved.model)?.label ?? saved.model} · ${COACHING_PERSONAS[saved.persona].label}` : "AI coaching off · Stockfish only"}</strong></p>
    <label className="mb-5 flex items-center gap-2 text-[13px] font-medium text-[var(--fg-2)]"><input type="checkbox" checked={enabled} disabled={pending} onChange={event => setEnabled(event.target.checked)} /> Use AI coaching</label>
    {enabled ? <>
    <label className={styles.label} htmlFor="coaching-provider">Coaching provider</label>
    <select id="coaching-provider" value={provider} disabled={pending} onChange={event => {
      const next = event.target.value as CoachingProvider;
      setProvider(next); setModel(PROVIDERS[next].model);
    }} className={styles.input}>
      {Object.entries(PROVIDERS).map(([value, config]) => <option key={value} value={value}>{config.label}</option>)}
    </select>
    <label className={styles.label} htmlFor="coaching-model">AI model</label>
    <select id="coaching-model" value={model} disabled={pending} onChange={event => setModel(event.target.value)} className={styles.input}>
      {COACHING_MODELS[provider].map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
    </select>
    <label className={styles.label} htmlFor="coaching-persona">Coaching style</label>
    <select id="coaching-persona" value={persona} disabled={pending} onChange={event => setPersona(event.target.value as CoachingPersona)} className={styles.input} aria-describedby="coaching-persona-description">
      {Object.entries(COACHING_PERSONAS).map(([value, config]) => <option key={value} value={value}>{config.label}</option>)}
    </select>
    <p id="coaching-persona-description" className={styles.hint}>{COACHING_PERSONAS[persona].description}</p>
    <p className={`${styles.hint} mt-4 mb-5`}>Your selected model is used for new coaching reviews and weekly plans; the coaching style shapes the voice of game reviews. Models from the same provider share its API key. To update an existing review, use Regenerate coaching on that review.</p>
    </> : <p className={`${styles.hint} mb-5`}>Reviews use Stockfish alone: nothing is sent to an AI provider, and weekly plans cannot be generated. Coaching already saved on your games stays visible, and your provider, model, and style are kept for when you turn this back on.</p>}
    <button disabled={pending} className={styles.primary}>{pending ? "Saving…" : "Save settings"}</button>
    {message && <p role="status" className={`${styles.notice} mt-4`}>{message}</p>}
  </form>;
}
