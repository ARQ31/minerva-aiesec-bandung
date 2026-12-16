// Astra DB retriever (Data API). The collection uses Astra "vectorize", so
// Astra embeds the query on its side and no embedding model is needed here.
// To be replaced by a Qdrant retriever; keep the same { name, search } shape.

export function createAstraRetriever({
  endpoint,
  token,
  keyspace = "default_keyspace",
  collection = "hr_document",
  timeoutMs = 15000,
} = {}) {
  const url = `${endpoint.replace(/\/+$/, "")}/api/json/v1/${keyspace}/${collection}`;

  return {
    name: "astra",
    async search(query, { limit = 5, signal } = {}) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onAbort = () => controller.abort();
      signal?.addEventListener("abort", onAbort);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Token: token },
          body: JSON.stringify({
            find: {
              sort: { $vectorize: query },
              projection: { $vectorize: 1, content: 1, metadata: 1 },
              options: { limit, includeSimilarity: true },
            },
          }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Astra DB HTTP ${res.status}`);
        const data = await res.json();
        if (data.errors?.length) throw new Error(`Astra DB: ${data.errors[0].message}`);

        return (data.data?.documents || [])
          .map((doc) => ({
            // Image-only PDF pages come out of the extractor as "<!-- image -->"
            // placeholders: strip them so empty chunks don't take result slots.
            text: String(doc.content || doc.$vectorize || "")
              .replace(/<!--\s*image\s*-->/gi, " ")
              .replace(/\s{2,}/g, " ")
              .trim(),
            // Langflow/Docling exports use metadata.name (document title) or
            // filename; older flows used file_path or source.
            source:
              String(
                doc.metadata?.name ||
                  doc.metadata?.filename?.replace(/\.pdf$/i, "") ||
                  doc.metadata?.file_path?.split(/[\\/]/).pop() ||
                  doc.metadata?.source ||
                  "AIESEC in Bandung Guidelines"
              ).slice(0, 120),
            score: typeof doc.$similarity === "number" ? Number(doc.$similarity.toFixed(3)) : null,
          }))
          .filter((d) => d.text.replace(/[^\p{L}\p{N}]/gu, "").length >= 20);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      }
    },
  };
}
