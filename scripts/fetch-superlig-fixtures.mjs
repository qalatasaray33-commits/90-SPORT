import fs from "node:fs/promises";

// Kaynak: football-data.co.uk (ücretsiz CSV)
const URL_CSV = "https://football-data.co.uk/mmz4281/2627/T1.csv";
const OUT = "www/data/matches.json";

const res = await fetch(URL_CSV);
if (!res.ok) throw new Error("football-data.co.uk HTTP " + res.status);
const [head, ...lines] = (await res.text()).replace(/^\uFEFF/, "").trim().split(/\r?\n/);
const cols = head.split(",");

const standings = JSON.parse(await fs.readFile("www/data/standings.json", "utf8"));
const teams = (standings.leagues.TSL?.table || []).map((t) => t.teamName);
const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").toLowerCase();
const alias = { buyuksehyr: "basaksehir", goztep: "goztepe", ad: "alanyaspor" };
const fix = (name) => {
  const key = alias[plain(name)] || plain(name).split(" ")[0];
  const team = teams.find((t) => plain(t).startsWith(key.slice(0, 5)));
  if (!team) console.warn("Eşleşmeyen takım:", name);
  return { id: "TSL-" + (team || name), name: team || name, crest: null };
};

const matches = lines.map((line, i) => {
  const v = line.split(",");
  const get = (n) => v[cols.indexOf(n)];
  if (!get("Date") || !get("FTHG")) return null;
  const [d, m, y] = get("Date").split("/");
  const utc = new Date(`${y.length === 2 ? "20" + y : y}-${m}-${d}T${get("Time") || "12:00"}:00Z`);
  return {
    id: "TSL-" + i, utcDate: utc.toISOString(), status: "FINISHED", matchday: null,
    homeTeam: fix(get("HomeTeam")), awayTeam: fix(get("AwayTeam")),
    score: { home: Number(get("FTHG")), away: Number(get("FTAG")) }
  };
}).filter(Boolean);
if (!matches.length) throw new Error("CSV içinde maç bulunamadı");

// Yaklaşan maçlar (kaynak sadece birkaç gün önceden yayınlar)
const fx = await fetch("https://football-data.co.uk/fixtures.csv");
if (fx.ok) {
  const [h, ...rows] = (await fx.text()).replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const c = h.split(",");
  rows.map((r) => r.split(",")).forEach((v, i) => {
    const get = (n) => v[c.indexOf(n)];
    if (get("Div") !== "T1" || get("FTHG")) return;
    const [d, m, y] = get("Date").split("/");
    const utc = new Date(`${y.length === 2 ? "20" + y : y}-${m}-${d}T${get("Time") || "12:00"}:00Z`);
    if (utc < new Date()) return;
    matches.push({ id: "TSL-F" + i, utcDate: utc.toISOString(), status: "SCHEDULED", matchday: null,
      homeTeam: fix(get("HomeTeam")), awayTeam: fix(get("AwayTeam")), score: { home: null, away: null } });
  });
} else console.warn("Fikstür dosyası alınamadı: HTTP " + fx.status);

const data = JSON.parse(await fs.readFile(OUT, "utf8"));
const TSL = { code: "TSL", name: "Süper Lig", emblem: null, matches };
const { TSL: _, ...others } = data.leagues;
data.leagues = { TSL, ...others };
await fs.writeFile(OUT, JSON.stringify(data, null, 2) + "\n");
console.log("Süper Lig maç:", matches.length, matches.filter((m) => m.status === "SCHEDULED").length, "tanesi fikstür");
