"use client";

import { useEffect, useState, useCallback } from "react";
import { Eye, EyeOff, CheckCircle2, XCircle, Loader2, Save } from "lucide-react";
import { copy } from "@/lib/copy";

type SettingMeta = {
  key: string;
  is_secret: boolean;
  is_set: boolean;
  is_set_via_env: boolean;
  masked_value: string;
  plain_value: string;
  updated_at: number | null;
};

type TestStatus = "idle" | "loading" | "ok" | "error";

const LABELS: Record<string, { label: string; hint: string; link?: string }> = {
  APIFY_API_TOKEN: {
    label: "Apify API Token",
    hint: "נדרש לסנכרון טוויטר ורדיט. חינם עד 5$ בחודש.",
    link: "https://console.apify.com/account/integrations",
  },
  FIRECRAWL_API_KEY: {
    label: "Firecrawl API Key",
    hint: "אופציונלי - לשליפת תוכן מלא מכתבות RSS.",
    link: "https://www.firecrawl.dev/app",
  },
  CLAUDE_DAILY_CAP: {
    label: "מגבלת קריאות יומית לקלוד",
    hint: "מספר מקסימלי של קריאות CLI לקלוד ביום. ברירת מחדל: 500.",
  },
  SYNC_RATE_GATE_SECONDS: {
    label: "זמן בין סנכרונים (שניות)",
    hint: "כמה שניות מינימום בין לחיצות סנכרן עכשיו. ברירת מחדל: 300.",
  },
};

export default function SettingsPage() {
  const [settings, setSettings] = useState<SettingMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [values, setValues] = useState<Record<string, string>>({});
  const [showSecret, setShowSecret] = useState<Record<string, boolean>>({});
  const [saveStatus, setSaveStatus] = useState<Record<string, "idle" | "saving" | "saved" | "error">>({});
  const [testStatus, setTestStatus] = useState<Record<string, TestStatus>>({});
  const [testMessage, setTestMessage] = useState<Record<string, string>>({});

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/settings");
      const data = await res.json();
      setSettings(data.settings ?? []);
      const initial: Record<string, string> = {};
      for (const s of data.settings ?? []) {
        initial[s.key] = s.is_secret ? "" : s.plain_value;
      }
      setValues(initial);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadSettings(); }, [loadSettings]);

  async function handleSave(key: string) {
    setSaveStatus((p) => ({ ...p, [key]: "saving" }));
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, value: values[key] ?? "" }),
      });
      if (res.ok) {
        setSaveStatus((p) => ({ ...p, [key]: "saved" }));
        setTimeout(() => setSaveStatus((p) => ({ ...p, [key]: "idle" })), 2000);
        loadSettings();
      } else {
        setSaveStatus((p) => ({ ...p, [key]: "error" }));
      }
    } catch {
      setSaveStatus((p) => ({ ...p, [key]: "error" }));
    }
  }

  async function handleTest(key: string) {
    setTestStatus((p) => ({ ...p, [key]: "loading" }));
    setTestMessage((p) => ({ ...p, [key]: "" }));
    try {
      const res = await fetch("/api/settings/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key }),
      });
      const data = await res.json();
      setTestStatus((p) => ({ ...p, [key]: data.ok ? "ok" : "error" }));
      setTestMessage((p) => ({ ...p, [key]: data.message ?? "" }));
    } catch {
      setTestStatus((p) => ({ ...p, [key]: "error" }));
      setTestMessage((p) => ({ ...p, [key]: "שגיאת רשת" }));
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-[#787B86] gap-2">
        <Loader2 size={18} className="animate-spin" />
        <span>{copy.loading}</span>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      <h1 className="text-[#D1D4DC] text-xl font-semibold mb-1">{copy.settingsTitle}</h1>
      <p className="text-[#787B86] text-sm mb-8">{copy.settingsSubtitle}</p>

      <div className="flex flex-col gap-6">
        {settings.map((s) => {
          const meta = LABELS[s.key];
          if (!meta) return null;
          const status = saveStatus[s.key] ?? "idle";
          const ts = testStatus[s.key] ?? "idle";
          const isSecret = s.is_secret;
          const isEnvSet = s.is_set_via_env;

          return (
            <div
              key={s.key}
              className="bg-[#1E222D] border border-[#2A2E39] rounded p-5"
            >
              <div className="flex items-start justify-between gap-2 mb-1">
                <label className="text-[#D1D4DC] text-sm font-medium" htmlFor={s.key}>
                  {meta.label}
                </label>
                {isEnvSet && (
                  <span className="text-xs bg-[#2A2E39] text-[#787B86] px-2 py-0.5 rounded">
                    {copy.settingsSetViaEnv}
                  </span>
                )}
                {!isEnvSet && s.is_set && (
                  <span className="text-xs bg-[#1E3A2E] text-[#4CAF7D] px-2 py-0.5 rounded">
                    {copy.settingsIsSet}
                  </span>
                )}
                {!isEnvSet && !s.is_set && (
                  <span className="text-xs bg-[#3A1E1E] text-[#F59E0B] px-2 py-0.5 rounded">
                    {copy.settingsNotSet}
                  </span>
                )}
              </div>

              <p className="text-[#787B86] text-xs mb-3">
                {meta.hint}{" "}
                {meta.link && (
                  <a
                    href={meta.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#2962FF] underline"
                  >
                    {copy.settingsGetKey}
                  </a>
                )}
              </p>

              {isEnvSet ? (
                <div className="text-[#787B86] text-xs bg-[#131722] border border-[#2A2E39] rounded px-3 py-2">
                  {copy.settingsEnvOverride}
                  <code className="ms-1 font-mono text-[#D1D4DC]">{s.masked_value || "••••••••"}</code>
                </div>
              ) : (
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      id={s.key}
                      type={isSecret && !showSecret[s.key] ? "password" : "text"}
                      value={values[s.key] ?? ""}
                      onChange={(e) =>
                        setValues((p) => ({ ...p, [s.key]: e.target.value }))
                      }
                      placeholder={
                        isSecret && s.is_set
                          ? s.masked_value
                          : copy.settingsInputPlaceholder
                      }
                      className="w-full bg-[#131722] border border-[#2A2E39] text-[#D1D4DC] text-sm rounded px-3 py-2 font-mono placeholder:text-[#787B86] focus:outline-none focus:border-[#2962FF]"
                    />
                    {isSecret && (
                      <button
                        type="button"
                        onClick={() =>
                          setShowSecret((p) => ({ ...p, [s.key]: !p[s.key] }))
                        }
                        className="absolute start-3 top-1/2 -translate-y-1/2 text-[#787B86] hover:text-[#D1D4DC]"
                        aria-label={showSecret[s.key] ? copy.settingsHideKey : copy.settingsShowKey}
                      >
                        {showSecret[s.key] ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    )}
                  </div>

                  <button
                    onClick={() => handleSave(s.key)}
                    disabled={status === "saving"}
                    className="flex items-center gap-1.5 px-3 py-2 bg-[#2962FF] text-white text-sm rounded hover:bg-[#1E4FD8] disabled:opacity-50"
                    aria-label={copy.settingsSave}
                  >
                    {status === "saving" ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : status === "saved" ? (
                      <CheckCircle2 size={14} />
                    ) : (
                      <Save size={14} />
                    )}
                    {status === "saved" ? copy.settingsSaved : copy.settingsSave}
                  </button>

                  {(s.key === "APIFY_API_TOKEN" || s.key === "FIRECRAWL_API_KEY") && (
                    <button
                      onClick={() => handleTest(s.key)}
                      disabled={ts === "loading"}
                      className="flex items-center gap-1.5 px-3 py-2 bg-[#2A2E39] text-[#D1D4DC] text-sm rounded hover:bg-[#363A45] disabled:opacity-50"
                      aria-label={copy.settingsTestConnection}
                    >
                      {ts === "loading" ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : ts === "ok" ? (
                        <CheckCircle2 size={14} className="text-[#4CAF7D]" />
                      ) : ts === "error" ? (
                        <XCircle size={14} className="text-[#F59E0B]" />
                      ) : null}
                      {copy.settingsTestConnection}
                    </button>
                  )}
                </div>
              )}

              {testMessage[s.key] && (
                <p
                  className={`mt-2 text-xs ${
                    testStatus[s.key] === "ok" ? "text-[#4CAF7D]" : "text-[#F59E0B]"
                  }`}
                >
                  {testMessage[s.key]}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <p className="mt-8 text-[#787B86] text-xs">{copy.settingsStorageNote}</p>
    </div>
  );
}
