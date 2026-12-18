// GET /api/health — tells the dashboard what is configured (never leaks keys).
module.exports = (req, res) => {
  res.status(200).json({
    ok: true,
    app: "clips-mega-tool",
    providers: {
      gemini: Boolean(process.env.GEMINI_API_KEY),
      groq: Boolean(process.env.GROQ_API_KEY),
      openrouter: Boolean(process.env.OPENROUTER_API_KEY),
    },
    sharedDb: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
    passwordProtected: Boolean(process.env.APP_PASSWORD),
  });
};
