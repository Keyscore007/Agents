// Free-model router (serverless). Keys live ONLY in Vercel env vars.
// Order: Gemini -> Groq -> OpenRouter. Falls back on error/quota.
// POST { task, prompt } -> { ok, provider, model, json, errors[] }
const PROVIDERS = [
  {
    name: "gemini",
    keyEnv: "GEMINI_API_KEY",
    model: () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    async call(key, model, prompt) {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        }
      );
      if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const d = await r.json();
      const text = (d.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
      if (!text) throw new Error("Gemini returned empty response");
      return text;
    },
  },
  {
    name: "groq",
    keyEnv: "GROQ_API_KEY",
    model: () => process.env.GROQ_MODEL || "openai/gpt-oss-120b",
    url: "https://api.groq.com/openai/v1/chat/completions",
  },
  {
    name: "openrouter",
    keyEnv: "OPENROUTER_API_KEY",
    model: () => process.env.OPENROUTER_MODEL || "openrouter/free",
    url: "https://openrouter.ai/api/v1/chat/completions",
  },
];

async function callOpenAiStyle(p, key, model, prompt) {
  const r = await fetch(p.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
    }),
  });
  if (!r.ok) throw new Error(`${p.name} ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const d = await r.json();
  const text = d.choices?.[0]?.message?.content || "";
  if (!text) throw new Error(`${p.name} returned empty response`);
  return text;
}

function parseJson(text) {
  const cleaned = String(text).replace(/```json|```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model did not return JSON");
  return JSON.parse(cleaned.slice(start, end + 1));
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const prompt = String(body.prompt || "").slice(0, 30000);
  if (!prompt) return res.status(400).json({ ok: false, error: "Missing prompt" });
  const jsonPrompt = `${prompt}\n\nReply with ONLY a valid JSON object. No markdown, no code fence, no extra text.`;
  const errors = [];
  let anyKey = false;
  for (const p of PROVIDERS) {
    const key = process.env[p.keyEnv];
    if (!key) continue;
    anyKey = true;
    try {
      const model = p.model();
      const text = p.call ? await p.call(key, model, jsonPrompt) : await callOpenAiStyle(p, key, model, jsonPrompt);
      return res.status(200).json({ ok: true, provider: p.name, model, json: parseJson(text), errors });
    } catch (e) {
      errors.push(`${p.name}: ${e.message.slice(0, 200)}`);
    }
  }
  if (!anyKey) {
    return res.status(200).json({
      ok: false,
      error: "No free AI key configured yet. Add GEMINI_API_KEY (free) in Vercel -> Settings -> Environment Variables, then Redeploy. Dashboard, brains, tasks, clips and queue all work without it.",
      errors,
    });
  }
  return res.status(200).json({ ok: false, error: `All free models failed: ${errors.join(" | ")}`, errors });
};
