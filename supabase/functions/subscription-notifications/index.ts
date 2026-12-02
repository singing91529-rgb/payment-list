import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

function taipeiDateString() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}
function addDays(iso: string, days: number) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}
function dayDifference(from: string, to: string) {
  const parse = (s: string) => {
    const [y, m, d] = s.slice(0, 10).split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((parse(to) - parse(from)) / 86400000);
}
function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]!));
}
function constantTimeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function requireAdmin(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) throw new Error("請先登入管理帳號。");
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) throw new Error("管理者登入已逾期，請重新登入。");
  const { data: row, error: adminError } = await supabase
    .from("payment_admins").select("user_id").eq("user_id", user.id).maybeSingle();
  if (adminError || !row) throw new Error("此帳號沒有 Payment Hub 管理權限。");
  return user;
}
function setupWebPush() {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@example.com";
  if (!publicKey || !privateKey) throw new Error("尚未設定 VAPID 公私鑰。");
  webpush.setVapidDetails(subject, publicKey, privateKey);
}
async function sendEmail(to: string, subject: string, html: string) {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("RESEND_FROM_EMAIL") || "Payment Hub <onboarding@resend.dev>";
  if (!resendKey) throw new Error("缺少 RESEND_API_KEY，無法寄送 Email。");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html }),
  });
  if (!response.ok) throw new Error(`Resend ${response.status}: ${(await response.text()).slice(0, 500)}`);
  return await response.json();
}
async function sendPushToRows(rows: any[], payload: object) {
  setupWebPush();
  let sent = 0, failed = 0;
  for (const row of rows) {
    const subscription = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } };
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload), { TTL: 3600 });
      sent++;
      await supabase.from("subscription_push_subscriptions").update({ last_seen_at: new Date().toISOString() }).eq("id", row.id);
    } catch (error: any) {
      failed++;
      if (error?.statusCode === 404 || error?.statusCode === 410) {
        await supabase.from("subscription_push_subscriptions").delete().eq("id", row.id);
      }
      console.warn("Push delivery failed", error?.statusCode || error?.message || error);
    }
  }
  return { sent, failed };
}
async function getOwnerEmail(ownerId: string, preferred?: string | null) {
  if (preferred && preferred.includes("@")) return preferred;
  const configured = Deno.env.get("ADMIN_NOTIFICATION_EMAIL");
  if (configured && configured.includes("@")) return configured;
  const { data, error } = await supabase.auth.admin.getUserById(ownerId);
  if (error) throw error;
  return data.user?.email || "";
}
async function claimLog(input: { owner_id: string; item_id: string; charge_on: string; days_before: number; channel: string }) {
  const filters = supabase.from("subscription_notification_logs").select("id,status")
    .eq("item_id", input.item_id).eq("charge_on", input.charge_on)
    .eq("days_before", input.days_before).eq("channel", input.channel);
  const { data: existing, error: findError } = await filters.maybeSingle();
  if (findError) throw findError;
  if (existing?.status === "sent" || existing?.status === "pending") return null;
  if (existing) {
    const { error } = await supabase.from("subscription_notification_logs").update({ status: "pending", error_message: null, sent_at: null }).eq("id", existing.id);
    if (error) throw error;
    return existing.id;
  }
  const { data, error } = await supabase.from("subscription_notification_logs").insert({
    ...input, status: "pending",
  }).select("id").single();
  if (error) {
    if (error.code === "23505") return null;
    throw error;
  }
  return data.id;
}
async function finishLog(id: string, status: string, errorMessage?: string | null) {
  await supabase.from("subscription_notification_logs").update({
    status, error_message: errorMessage || null,
    sent_at: status === "sent" ? new Date().toISOString() : null,
  }).eq("id", id);
}
async function runScheduledReminders() {
  const today = taipeiDateString();
  const { data: prefs, error: prefError } = await supabase.from("subscription_notification_preferences").select("*");
  if (prefError) throw prefError;
  const totals = { owners: prefs?.length || 0, matched: 0, emailSent: 0, pushSent: 0, failed: 0, skipped: 0 };
  for (const pref of prefs || []) {
    const daysList = Array.isArray(pref.notify_days) ? pref.notify_days.map(Number) : [7, 3, 1];
    const maxDays = Math.max(0, ...daysList);
    const { data: items, error: itemError } = await supabase.from("subscription_items")
      .select("id,owner_id,service_name,plan_name,amount,currency,billing_cycle,next_charge_on,payment_method_type,card_name,payment_method_name,status")
      .eq("owner_id", pref.owner_id).eq("status", "active")
      .gte("next_charge_on", today).lte("next_charge_on", addDays(today, maxDays));
    if (itemError) { totals.failed++; console.error("Could not load subscription items", itemError); continue; }
    for (const item of items || []) {
      const days = dayDifference(today, item.next_charge_on);
      if (!daysList.includes(days)) continue;
      totals.matched++;
      const paymentSource = item.payment_method_type === "card" ? (item.card_name || "未指定信用卡") : (item.payment_method_name || "其他付款方式");
      const amount = `${item.currency || "TWD"} ${Number(item.amount).toLocaleString("zh-TW", { maximumFractionDigits: 2 })}`;
      const title = `Payment Hub｜${item.service_name} 扣款提醒`;
      const dayText = days === 0 ? "今天" : `還有 ${days} 天`;
      const siteUrl = "https://singing91529-rgb.github.io/payment-list/";
      const mailHtml = `<div style="font-family:Arial,'Noto Sans TC',sans-serif;line-height:1.8;color:#172033"><h2>Payment Hub 訂閱扣款提醒</h2><p><b>${escapeHtml(item.service_name)}</b> ${escapeHtml(item.plan_name || "")}</p><p>距離下次扣款：<b>${escapeHtml(dayText)}</b></p><p>扣款日期：${escapeHtml(item.next_charge_on)}</p><p>金額：${escapeHtml(amount)}</p><p>付款來源：${escapeHtml(paymentSource)}</p><p><a href="${siteUrl}">開啟 Payment Hub 管理訂閱</a></p></div>`;

      if (pref.email_enabled) {
        const logId = await claimLog({ owner_id: pref.owner_id, item_id: item.id, charge_on: item.next_charge_on, days_before: days, channel: "email" });
        if (logId) {
          try {
            const to = await getOwnerEmail(pref.owner_id, pref.notification_email);
            if (!to) throw new Error("沒有設定通知 Email，請到訂閱費用的通知設定填寫。");
            await sendEmail(to, title, mailHtml);
            await finishLog(logId, "sent"); totals.emailSent++;
          } catch (error: any) {
            await finishLog(logId, "failed", String(error?.message || error).slice(0, 500));
            totals.failed++;
          }
        }
      }
      if (pref.push_enabled) {
        const logId = await claimLog({ owner_id: pref.owner_id, item_id: item.id, charge_on: item.next_charge_on, days_before: days, channel: "push" });
        if (logId) {
          try {
            const { data: rows, error } = await supabase.from("subscription_push_subscriptions")
              .select("id,endpoint,p256dh,auth").eq("owner_id", pref.owner_id);
            if (error) throw error;
            if (!rows?.length) {
              await finishLog(logId, "skipped", "尚未註冊任何瀏覽器推播裝置。"); totals.skipped++;
            } else {
              const result = await sendPushToRows(rows, {
                title, body: `${dayText}扣款｜${amount}｜${paymentSource}`,
                url: siteUrl, tag: `payment-hub-sub-${item.id}-${item.next_charge_on}-${days}`,
              });
              if (result.sent > 0) { await finishLog(logId, "sent"); totals.pushSent += result.sent; }
              else { await finishLog(logId, "failed", "所有已註冊裝置均無法接收推播。"); totals.failed++; }
            }
          } catch (error: any) {
            await finishLog(logId, "failed", String(error?.message || error).slice(0, 500));
            totals.failed++;
          }
        }
      }
    }
  }
  return { ok: true, date_taipei: today, ...totals };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    let body: any = {};
    try { body = await req.json(); } catch { return json({ error: "請求內容不是有效 JSON。" }, 400); }
    const action = String(body.action || "");

    if (action === "run") {
      const expected = Deno.env.get("SUBSCRIPTION_CRON_SECRET") || "";
      const supplied = req.headers.get("x-cron-secret") || "";
      if (!constantTimeEqual(expected, supplied)) return json({ error: "Unauthorized" }, 401);
      return json(await runScheduledReminders());
    }

    const user = await requireAdmin(req);
    if (action === "test_push") {
      const { data: rows, error } = await supabase.from("subscription_push_subscriptions")
        .select("id,endpoint,p256dh,auth").eq("owner_id", user.id);
      if (error) throw error;
      if (!rows?.length) return json({ error: "尚未啟用此瀏覽器的推播，請先按「啟用瀏覽器推播」。" }, 400);
      const result = await sendPushToRows(rows, {
        title: "Payment Hub 推播測試成功",
        body: "你的訂閱扣款推播通知已經設定完成。",
        url: "https://singing91529-rgb.github.io/payment-list/",
        tag: "payment-hub-push-test",
      });
      return json({ ok: result.sent > 0, ...result });
    }
    if (action === "test_email") {
      const { data: pref, error } = await supabase.from("subscription_notification_preferences")
        .select("notification_email").eq("owner_id", user.id).maybeSingle();
      if (error) throw error;
      const to = await getOwnerEmail(user.id, pref?.notification_email || user.email);
      if (!to) return json({ error: "請先填寫通知 Email。" }, 400);
      await sendEmail(to, "Payment Hub｜訂閱 Email 通知測試", "<h2>測試成功</h2><p>Payment Hub 訂閱扣款 Email 通知已設定完成。</p>");
      return json({ ok: true, sent_to: to });
    }
    return json({ error: "不支援的 action。" }, 400);
  } catch (error: any) {
    console.error(error);
    const message = String(error?.message || error || "系統錯誤");
    const status = message.includes("登入") || message.includes("權限") ? 401 : 500;
    return json({ error: message }, status);
  }
});
