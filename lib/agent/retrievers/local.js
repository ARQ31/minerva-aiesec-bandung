// Offline retriever: keyword search over the structured brand data that ships
// with the app. Used when no vector database is configured, in tests, and as
// the backup when the vector database fails. Not as good as vector search, but
// every result comes from verified data.
import {
  BRAND_COLORS,
  AIDN_INITIATIVE_COLORS,
  BANDUNG_LOCAL_COLORS,
  PRODUCT_TERMS,
  LOGO_GUIDELINES,
  APPROVAL_WORKFLOW_STEPS,
  ESCALATION_CONTACTS,
} from "../../brand-data";
import { LOGO_RULES } from "../../logo-rules";

const BRAND_DATA_SOURCE = "AIESEC in Bandung Brand Data (Minerva)";

function buildDocuments() {
  const docs = [];

  for (const c of BRAND_COLORS) {
    docs.push({
      title: `Warna ${c.name}`,
      text: `${c.name} ${c.hex} (RGB ${c.rgb}). Kategori: ${c.tag}. ${c.description} Kontras: ${c.contrastNotes}`,
      source: BRAND_DATA_SOURCE,
      keywords: "warna color palet palette hex rgb kontras",
    });
  }

  for (const b of BANDUNG_LOCAL_COLORS) {
    const isLnp = /loud\s*&\s*proud/i.test(b.name);
    docs.push({
      title: `Warna Lokal AIESEC in Bandung: ${b.name}${isLnp ? " (LnP / L&P)" : ""}`,
      text: `${b.name}: Primary ${b.primary}, Secondary ${b.secondary}. ${b.note}`,
      source: "Parahyangan Essence v24.1 (p. 23)",
      keywords: isLnp
        ? "warna color palet palette hex bandung parahyangan essence loud proud lnp ob national submission"
        : "warna color palet palette hex bandung parahyangan essence organizational branding ob",
    });
  }

  for (const a of AIDN_INITIATIVE_COLORS) {
    docs.push({
      title: `Warna Inisiatif AIDN: ${a.name}`,
      text: `${a.name} (${a.category}): gradient ${a.from} ke ${a.to}.`,
      source: "AIDN Brand Guidelines 2025 (slide 7)",
      keywords: "warna color palet palette gradient hex ewa aidn initiative inisiatif",
    });
  }

  for (const p of PRODUCT_TERMS) {
    docs.push({
      title: `Produk ${p.officialNaming}`,
      text: `${p.officialNaming}: ${p.definition} Aturan penulisan: ${p.rule} Kesalahan umum: ${p.commonMistakes.join(", ")}. Boilerplate: ${p.boilerplate}`,
      source: BRAND_DATA_SOURCE,
      keywords: "produk product nama singkatan penulisan glossary",
    });
  }

  docs.push({
    title: "Aturan logo AIESEC (Do's)",
    text: `Clearspace: ${LOGO_GUIDELINES.clearspaceRatio}. ${LOGO_GUIDELINES.dos.join(" ")}`,
    source: BRAND_DATA_SOURCE,
    keywords: "logo clearspace margin proporsi resize",
  });
  for (const d of LOGO_GUIDELINES.donts) {
    docs.push({
      title: `Larangan logo: ${d.title}`,
      text: d.description,
      source: BRAND_DATA_SOURCE,
      keywords: "logo larangan dont dilarang",
    });
  }

  for (const r of LOGO_RULES) {
    docs.push({
      title: `${r.type === "do" ? "Do" : "Don't"}: ${r.title}`,
      text: r.description,
      source: `AIESEC BlueBook 2022 (${r.source})`,
      keywords: "logo human bluebook aturan",
    });
  }

  for (const s of APPROVAL_WORKFLOW_STEPS) {
    docs.push({
      title: `Approval step ${s.step}: ${s.title}`,
      text: `${s.description} PIC: ${s.role}. Checklist: ${s.checklist.join("; ")}.`,
      source: BRAND_DATA_SOURCE,
      keywords: "approval sop alur konten review publish pic",
    });
  }

  for (const c of ESCALATION_CONTACTS) {
    docs.push({
      title: `Kontak: ${c.role}`,
      text: `${c.role} (${c.entity}): ${c.responsibility}`,
      source: BRAND_DATA_SOURCE,
      keywords: "kontak pic eskalasi escalation",
    });
  }

  return docs;
}

const STOPWORDS = new Set([
  "yang", "dan", "di", "ke", "dari", "untuk", "apa", "aja", "saja", "bisa",
  "gimana", "bagaimana", "itu", "ini", "the", "a", "an", "of", "to", "is",
  "kalau", "kalo", "dengan", "pada", "ada", "nya", "dong", "ya", "yg",
]);

export function tokenize(text) {
  return (text || "")
    .toLowerCase()
    .replace(/\bl\s*&\s*p\b/g, "lnp")
    .split(/[^a-z0-9#]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

let cachedDocs = null;

export function createLocalRetriever() {
  return {
    name: "local",
    async search(query, { limit = 5 } = {}) {
      cachedDocs ??= buildDocuments().map((d) => ({
        ...d,
        tokens: new Set(tokenize(`${d.title} ${d.text} ${d.keywords}`)),
      }));
      const terms = tokenize(query);
      if (terms.length === 0) return [];

      return cachedDocs
        .map((d) => ({
          d,
          score: terms.filter((t) => d.tokens.has(t)).length / terms.length,
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map(({ d, score }) => ({
          text: `${d.title}. ${d.text}`,
          source: d.source,
          score: Number(score.toFixed(2)),
        }));
    },
  };
}
