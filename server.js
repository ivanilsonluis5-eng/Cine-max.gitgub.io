
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 10000;
const API_BASE = "https://imdb.iamidiotareyoutoo.com";

app.disable("x-powered-by");
app.use(express.static(__dirname));

const cache = new Map();
const CACHE_TTL = 5 * 60 * 1000;
const requestCounts = new Map();

function rateLimit(req, res, next) {
  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim()
    || req.socket.remoteAddress || "unknown";

  const now = Date.now();
  const entry = requestCounts.get(ip) || {
    count: 0,
    reset: now + 60000
  };

  if (now > entry.reset) {
    entry.count = 0;
    entry.reset = now + 60000;
  }

  entry.count++;
  requestCounts.set(ip, entry);

  if (entry.count > 90) {
    return res.status(429).json({
      Response: "False",
      Error: "Muitas pesquisas. Aguarda um minuto."
    });
  }

  next();
}

async function fmdb(params) {
  const url = new URL("/search", API_BASE);

  Object.entries(params).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    throw new Error("A FM-DB não respondeu corretamente.");
  }

  return response.json();
}

async function cached(key, work) {
  const item = cache.get(key);

  if (item && item.expires > Date.now()) {
    return item.value;
  }

  const value = await work();

  cache.set(key, {
    value,
    expires: Date.now() + CACHE_TTL
  });

  return value;
}

function getList(data) {
  if (Array.isArray(data)) return data;

  if (Array.isArray(data?.description)) return data.description;
  if (Array.isArray(data?.results)) return data.results;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.Search)) return data.Search;

  if (data?.description && typeof data.description === "object") {
    return [data.description];
  }

  return [];
}

function getValue(item, keys, fallback = "N/A") {
  for (const key of keys) {
    const value = item?.[key];

    if (value !== undefined && value !== null && value !== "") {
      return value;
    }
  }

  return fallback;
}

function normalizeMovie(item) {
  const id = getValue(item, [
    "#IMDB_ID", "imdbID", "id", "imdb_id"
  ], "");

  return {
    Title: getValue(item, [
      "#TITLE", "title", "Title", "name"
    ]),
    Year: getValue(item, [
      "#YEAR", "year", "Year"
    ]),
    imdbID: id,
    Type: getValue(item, [
      "#TYPE", "type", "Type"
    ], "movie"),
    Poster: id
      ? `${API_BASE}/photo/${encodeURIComponent(id)}`
      : getValue(item, [
          "#IMG_POSTER", "poster", "Poster", "image"
        ], "N/A"),
    Actors: getValue(item, [
      "#ACTORS", "actors", "Actors"
    ]),
    imdbRating: getValue(item, [
      "#RATING", "rating", "imdbRating"
    ]),
    Plot: getValue(item, [
      "#PLOT", "plot", "Plot", "description"
    ]),
    Director: getValue(item, [
      "#DIRECTOR", "director", "Director"
    ]),
    Genre: getValue(item, [
      "#GENRE", "genre", "Genre"
    ]),
    Runtime: getValue(item, [
      "#RUNTIME", "runtime", "Runtime"
    ])
  };
}

// Pesquisar filmes e séries
app.get("/api/search", rateLimit, async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 100);

  if (q.length < 2) {
    return res.status(400).json({
      Response: "False",
      Error: "Escreve pelo menos 2 caracteres."
    });
  }

  try {
    const data = await cached(
      `search:${q.toLowerCase()}`,
      () => fmdb({ q, v: "1" })
    );

    const movies = getList(data).map(normalizeMovie);

    res.json({
      Response: movies.length ? "True" : "False",
      Search: movies,
      totalResults: movies.length,
      Error: movies.length ? undefined : "Nenhum resultado encontrado."
    });

  } catch (error) {
    console.error("Erro FM-DB:", error.message);

    res.status(502).json({
      Response: "False",
      Error: "Não foi possível pesquisar. Tenta novamente."
    });
  }
});

// Detalhes de um filme ou série
app.get("/api/title", rateLimit, async (req, res) => {
  const id = String(req.query.id || "").trim();

  if (!/^tt\d{5,10}$/.test(id)) {
    return res.status(400).json({
      Response: "False",
      Error: "ID IMDb inválido."
    });
  }

  try {
    const data = await cached(
      `title:${id}`,
      () => fmdb({ tt: id, v: "1" })
    );

    const list = getList(data);
    const item = list[0] || data;

    res.json({
      Response: item ? "True" : "False",
      ...normalizeMovie(item),
      imdbID: id,
      Poster: `${API_BASE}/photo/${id}`,
      source: item
    });

  } catch (error) {
    console.error("Erro detalhes:", error.message);

    res.status(502).json({
      Response: "False",
      Error: "Não foi possível carregar os detalhes."
    });
  }
});

// Trailer
app.get("/api/trailer/:id", rateLimit, (req, res) => {
  const id = String(req.params.id || "");

  if (!/^tt\d{5,10}$/.test(id)) {
    return res.status(400).json({ error: "ID inválido." });
  }

  res.json({
    url: `${API_BASE}/media/${id}`
  });
});

// Streaming
app.get("/api/streaming", rateLimit, async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 100);

  if (q.length < 2) {
    return res.status(400).json({
      error: "Escreve pelo menos 2 caracteres."
    });
  }

  try {
    const url = new URL("/justwatch", API_BASE);
    url.searchParams.set("q", q);
    url.searchParams.set("L", "pt_PT");

    const response = await fetch(url, {
      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) throw new Error("Erro no streaming.");

    res.json(await response.json());

  } catch (error) {
    res.status(502).json({
      error: "Não foi possível pesquisar streaming."
    });
  }
});

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "CINE-MAX",
    api: "FM-DB",
    apiKeyRequired: false
  });
});

app.listen(PORT, () => {
  console.log(`CINE-MAX ativo na porta ${PORT}`);
});
      
