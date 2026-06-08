import { NextRequest, NextResponse } from "next/server";
import {
  getAllSettings,
  upsertSetting,
  maskSecret,
  initSettingsSchema,
  type SettingKey,
} from "@/lib/settings";

const ALLOWED_KEYS: SettingKey[] = [
  "APIFY_API_TOKEN",
  "FIRECRAWL_API_KEY",
  "CLAUDE_DAILY_CAP",
  "SYNC_RATE_GATE_SECONDS",
];

const SECRET_KEYS = new Set<SettingKey>(["APIFY_API_TOKEN", "FIRECRAWL_API_KEY"]);

// GET /api/settings — returns all settings with secrets masked
export async function GET() {
  try {
    initSettingsSchema();
    const rows = getAllSettings();

    const merged = ALLOWED_KEYS.map((key) => {
      const dbRow = rows.find((r) => r.key === key);
      const envValue = process.env[key] ?? "";
      const dbValue = dbRow?.value ?? "";
      const effectiveValue = envValue || dbValue;
      const isSecret = SECRET_KEYS.has(key);
      const isSetViaEnv = !!envValue;
      return {
        key,
        is_secret: isSecret,
        is_set: !!effectiveValue,
        is_set_via_env: isSetViaEnv,
        masked_value: isSecret && effectiveValue ? maskSecret(effectiveValue) : "",
        plain_value: !isSecret ? effectiveValue : "",
        updated_at: dbRow?.updated_at ?? null,
      };
    });

    return NextResponse.json({ settings: merged });
  } catch (err) {
    console.error("[api/settings GET]", err);
    return NextResponse.json({ error: "שגיאה בטעינת ההגדרות" }, { status: 500 });
  }
}

// POST /api/settings — upsert one setting
export async function POST(req: NextRequest) {
  try {
    initSettingsSchema();
    const body = await req.json();
    const { key, value } = body as { key: SettingKey; value: string };

    if (!ALLOWED_KEYS.includes(key)) {
      return NextResponse.json({ error: "מפתח לא תקני" }, { status: 400 });
    }
    if (typeof value !== "string") {
      return NextResponse.json({ error: "ערך לא תקני" }, { status: 400 });
    }

    upsertSetting(key, value.trim());
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[api/settings POST]", err);
    return NextResponse.json({ error: "שגיאה בשמירת ההגדרה" }, { status: 500 });
  }
}
