const ALLOWED_EVENTS = new Set([
  "payment_advantage_view",
  "estimator_run",
  "corridor_change",
  "bitkit_cta_click",
  "assumptions_open",
  "provider_row_click",
  "calculator_run",
]);

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeProperties(properties) {
  if (!isPlainObject(properties)) return {};
  const cleaned = {};
  for (const [key, value] of Object.entries(properties).slice(0, 24)) {
    if (!/^[a-z0-9_]{1,40}$/i.test(key)) continue;
    if (typeof value === "string") {
      cleaned[key] = value.slice(0, 200);
      continue;
    }
    if (typeof value === "number") {
      cleaned[key] = Number.isFinite(value) ? value : null;
      continue;
    }
    if (typeof value === "boolean" || value == null) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function parseBody(req) {
  if (isPlainObject(req.body)) return req.body;
  if (typeof req.body === "string" && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const body = parseBody(req);
  if (!isPlainObject(body)) {
    return res.status(400).json({ error: "Invalid JSON payload" });
  }

  const name = String(body.name || "").trim();
  if (!ALLOWED_EVENTS.has(name)) {
    return res.status(400).json({ error: "Unknown event name" });
  }

  const event = {
    name,
    properties: sanitizeProperties(body.properties),
    sent_at: typeof body.sent_at === "string" ? body.sent_at : null,
    session_id: typeof body.session_id === "string" ? body.session_id.slice(0, 120) : null,
    page_path: typeof body.page_path === "string" ? body.page_path.slice(0, 300) : null,
    page_search: typeof body.page_search === "string" ? body.page_search.slice(0, 500) : null,
    received_at: new Date().toISOString(),
    user_agent: String(req.headers["user-agent"] || "").slice(0, 300),
  };

  try {
    const webhook = process.env.ANALYTICS_WEBHOOK_URL;
    if (webhook) {
      await fetch(webhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(event),
      });
    }
  } catch (error) {
    console.warn("[analytics] webhook forwarding failed:", String(error?.message || error));
  }

  console.info("[analytics]", JSON.stringify(event));
  return res.status(202).json({ ok: true });
}
