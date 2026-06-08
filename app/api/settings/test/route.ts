// POST /api/settings/test — tests connectivity for a given key
import { NextRequest, NextResponse } from "next/server";
import { getSetting, initSettingsSchema, type SettingKey } from "@/lib/settings";

export async function POST(req: NextRequest) {
  try {
    initSettingsSchema();
    const { key } = (await req.json()) as { key: SettingKey };

    if (key === "APIFY_API_TOKEN") {
      const token = getSetting("APIFY_API_TOKEN");
      if (!token) {
        return NextResponse.json({ ok: false, message: "טוקן לא מוגדר" });
      }
      const res = await fetch("https://api.apify.com/v2/users/me", {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = await res.json();
        const username = data?.data?.username ?? "";
        return NextResponse.json({ ok: true, message: `החיבור תקין - ${username}` });
      }
      return NextResponse.json({ ok: false, message: `שגיאת Apify: ${res.status}` });
    }

    if (key === "FIRECRAWL_API_KEY") {
      const apiKey = getSetting("FIRECRAWL_API_KEY");
      if (!apiKey) {
        return NextResponse.json({ ok: false, message: "מפתח לא מוגדר" });
      }
      const valid = apiKey.startsWith("fc-") && apiKey.length > 10;
      return NextResponse.json({
        ok: valid,
        message: valid ? "פורמט המפתח תקין" : "פורמט המפתח לא תקין (צריך להתחיל עם fc-)",
      });
    }

    return NextResponse.json({ ok: true, message: "ערך נשמר" });
  } catch (err) {
    console.error("[api/settings/test]", err);
    return NextResponse.json({ ok: false, message: "שגיאת רשת בבדיקה" });
  }
}
