// Shared state storage via Upstash Redis REST (free tier, no npm deps).
// Without UPSTASH_REDIS_REST_URL/TOKEN this returns mode:"local" and the
// dashboard honestly falls back to browser localStorage.
const KEY = "clips-mega-tool:state:v2";

function authed(req) {
  const pw = process.env.APP_PASSWORD;
  if (!pw) return true;
  return req.headers["x-app-password"] === pw;
}

async function redis(command) {
  const url = process.env.UPSTASH_REDIS_REST_URL.replace(/\/$/, "");
  const r = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
  });
  if (!r.ok) throw new Error(`Upstash ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

module.exports = async (req, res) => {
  const configured = Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
  if (!configured) {
    return res.status(200).json({ mode: "local", state: null, message: "No shared DB configured. Dashboard uses browser localStorage." });
  }
  if (!authed(req)) return res.status(401).json({ mode: "shared", error: "Wrong or missing app password." });
  try {
    if (req.method === "GET") {
      const out = await redis(["GET", KEY]);
      return res.status(200).json({ mode: "shared", state: out.result ? JSON.parse(out.result) : null });
    }
    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      if (!body.state || typeof body.state !== "object") return res.status(400).json({ error: "Missing state object." });
      const json = JSON.stringify(body.state);
      if (json.length > 900000) return res.status(413).json({ error: "State too large for free Redis value." });
      await redis(["SET", KEY, json]);
      return res.status(200).json({ mode: "shared", ok: true, savedAt: new Date().toISOString() });
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch (e) {
    return res.status(500).json({ mode: "shared", error: e.message });
  }
};
