const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 10000;
const API_KEY = process.env.OMDB_API_KEY;

app.disable("x-powered-by");
app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "index.html")));

const cache = new Map();
const CACHE_TTL = 5 * 60 * 1000;
const requestCounts = new Map();

function rateLimit(req, res, next) {
  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const entry = requestCounts.get(ip) || { count: 0, reset: now + 60_000 };
  if (now > entry.reset) { entry.count = 0; entry.reset = now + 60_000; }
  entry.count += 1;
  requestCounts.set(ip, entry);
  if (entry.count > 90) return res.status(429).json({ Response: "False", Error: "Muitas pesquisas. Aguarda um minuto e tenta novamente." });
  next();
}

async function omdb(params) {
  if (!API_KEY) throw new Error("O administrador ainda não configurou a chave OMDb no Render.");
  const url = new URL("https://www.omdbapi.com/");
  url.search = new URLSearchParams({ ...params, apikey: API_KEY }).toString();
  const response = await fetch(url);
  if (!response.ok) throw new Error("A OMDb não respondeu corretamente.");
  return response.json();
}

async function cached(key, work) {
  const item = cache.get(key);
  if (item && item.expires > Date.now()) return item.value;
  const value = await work();
  cache.set(key, { value, expires: Date.now() + CACHE_TTL });
  return value;
}

app.get("/api/search", rateLimit, async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 100);
  const type = String(req.query.type || "");
  const page = Math.max(1, Math.min(100, Number.parseInt(req.query.page || "1", 10) || 1));
  if (q.length < 2) return res.status(400).json({ Response: "False", Error: "Escreve pelo menos 2 caracteres." });
  if (type && !["movie", "series", "episode"].includes(type)) return res.status(400).json({ Response: "False", Error: "Tipo de pesquisa inválido." });
  try {
    const data = await cached(`search:${q.toLowerCase()}:${type}:${page}`, () => omdb({ s: q, page: String(page), ...(type ? { type } : {}) }));
    res.json(data);
  } catch (error) {
    res.status(500).json({ Response: "False", Error: error.message || "Erro ao pesquisar." });
  }
});

app.get("/api/title", rateLimit, async (req, res) => {
  const id = String(req.query.id || "").trim();
  if (!/^tt\d{5,10}$/.test(id)) return res.status(400).json({ Response: "False", Error: "ID IMDb inválido." });
  try {
    const data = await cached(`title:${id}`, () => omdb({ i: id, plot: "full" }));
    res.json(data);
  } catch (error) {
    res.status(500).json({ Response: "False", Error: error.message || "Erro ao carregar detalhes." });
  }
});

app.get("/health", (_req, res) => res.json({ ok: true, service: "CINEMA MAX" }));

app.listen(PORT, () => console.log(`CINEMA MAX ativo na porta ${PORT}`));
