// Süper Lig maçları (ESPN, resmi olmayan anahtarsız servis) -> matches.json içine TSL olarak eklenir
import fs from "node:fs/promises";

const OUT = "www/data/matches.json";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; 90SportBot/1.0)",
  "Accept": "application/json"
};

const day = (offset) =>
  new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10).replaceAll("-", "");

const key = (s = "") =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/(spor|sk|fk)$/, "");

let teams = [];
try {
  const standings = JSON.parse(await fs.readFile("www/data/standings.json", "utf8"));
  teams = standings?.leagues?.TSL?.table || [];
} catch {
  console.warn("standings.json okunamadı, eşleştirme ham isimle devam edecek.");
}

function team(c) {
  const name = c?.team?.displayName || "Bilinmeyen";
  const k = key(name);
  const hit = teams.find((t) => k.includes(key(t.teamName)) || key(t.teamName).includes(k));
  if (!hit) console.warn("Eşleşmeyen takım:", name);
  return {
    id: hit?.teamId ?? "TSL-" + name,
    name: hit?.teamName ?? name,
    crest: c?.team?.logo || null
  };
}

function mapEvents(events = []) {
  return events.map((e) => {
    const comp = e.competitions?.[0] || {};
    const competitors = comp.competitors || [];
    const home = competitors.find((c) => c.homeAway === "home") || {};
    const away = competitors.find((c) => c.homeAway === "away") || {};
    const { state, completed, name } = e.status?.type || {};
    const status = completed
      ? "FINISHED"
      : state === "in"
        ? "IN_PLAY"
        : name === "STATUS_POSTPONED"
          ? "POSTPONED"
          : "SCHEDULED";
    const goals = (c) => (status === "FINISHED" || status === "IN_PLAY" ? Number(c?.score ?? 0) : null);

    return {
      id: "espn-" + e.id,
      utcDate: e.date,
      status,
      matchday: e.week?.number ?? null,
      stage: null,
      homeTeam: team(home),
      awayTeam: team(away),
      score: {
        home: goals(home),
        away: goals(away),
        halfTimeHome: null,
        halfTimeAway: null
      }
    };
  });
}

async function fetchRange(startOffset, endOffset) {
  const range = `${day(startOffset)}-${day(endOffset)}`;
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/tur.1/scoreboard?dates=${range}`;
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) {
    console.warn(`ESPN ${range} HTTP ${res.status}`);
    return [];
  }
  const json = await res.json();
  return mapEvents(json?.events || []);
}

const byId = new Map();

// Önce parametresiz güncel pencereyi dene
try {
  const res = await fetch("https://site.api.espn.com/apis/site/v2/sports/soccer/tur.1/scoreboard", {
    headers: HEADERS
  });
  if (res.ok) {
    const json = await res.json();
    for (const m of mapEvents(json?.events || [])) byId.set(m.id, m);
  }
} catch (err) {
  console.warn("Varsayılan scoreboard hatası:", err?.message || err);
}

// -28 ile +42 arasını 7 günlük bloklarla çek
for (let start = -28; start <= 35; start += 7) {
  const chunk = await fetchRange(start, start + 6);
  for (const m of chunk) byId.set(m.id, m);
}

const matches = [...byId.values()].sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
if (!matches.length) throw new Error("ESPN maç döndürmedi (tüm pencereler boş/hatalı)");

let data = { updatedAt: new Date().toISOString(), leagues: {} };
try {
  data = JSON.parse(await fs.readFile(OUT, "utf8"));
} catch {
  console.warn("matches.json bulunamadı, sıfırdan oluşturuluyor.");
}

const currentLeagues = data.leagues && typeof data.leagues === "object" ? data.leagues : {};
const { TSL: _, ...others } = currentLeagues;
data.leagues = {
  TSL: { code: "TSL", name: "Süper Lig", emblem: null, matches },
  ...others
};
data.updatedAt = new Date().toISOString();

await fs.writeFile(OUT, JSON.stringify(data, null, 2) + "\n");
console.log("Süper Lig:", matches.length, "maç");
