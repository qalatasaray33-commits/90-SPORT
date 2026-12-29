import fs from "node:fs/promises";

const FEEDS = [
  ["TRT Spor", "https://www.trthaber.com/spor_articles.rss"],
  ["NTV Spor", "https://www.ntvspor.net/rss/kategori/futbol"]
];
const OUT = "www/data/news.json";

const clean = (s = "") => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, "")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();
const tag = (block, name) => clean(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(block)?.[1]);

let items = [];
for (const [source, url] of FEEDS) {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "90PlusSport/1.0" }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const xml = await res.text();
    const found = (xml.match(/<(item|entry)[\s>][\s\S]*?<\/(item|entry)>/g) || []).map((b) => ({
      source, title: tag(b, "title"),
      url: tag(b, "link") || /<link[^>]*href="([^"]+)"/.exec(b)?.[1] || "",
      date: new Date(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || Date.now()).toJSON()
    })).filter((n) => n.title && n.url.startsWith("http"));
    console.log(source, found.length, "haber");
    items.push(...found);
  } catch (e) {
    console.warn(source, "alınamadı:", e.message);
  }
}
if (!items.length) throw new Error("Hiç haber alınamadı");

try { items.push(...JSON.parse(await fs.readFile(OUT, "utf8")).items); } catch {}
const seen = new Set();
items = items.filter((n) => !seen.has(n.url) && seen.add(n.url))
  .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 300);
await fs.writeFile(OUT, JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 1) + "\n");
