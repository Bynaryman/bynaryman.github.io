import { releaseId } from "./discogs";

type Detection = {
  pagesWithMatchingImages?: { url?: string; pageTitle?: string }[];
  bestGuessLabels?: { label?: string }[];
  webEntities?: { description?: string }[];
};

// Prefer names on visually matching release pages. A matching sleeve may also
// be on a CD or reissue, so look up the album's vinyl editions, not just the URL.
function clean(value = "") {
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/gi, "&")
    .replace(/(&#39;|&#x27;|&apos;)/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s*[|–-]\s*Discogs.*$/i, "")
    .replace(/\s*[,|(]\s*(?:\d{4}\b|Vinyl\b|CD\b|LP\b|Album\b|Releases\b|Cassette\b).*$/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}
function specific(value: string) {
  return (
    value.length > 2 &&
    !/^(?:vinyl(?: record)?|record|lp record|album(?: cover| art)?|cover art|discogs|music|phonograph record|compact disc|record label|sleeve|gramophone record|artwork|logo|art|lp|cd)$/i.test(
      value
    )
  );
}
export function identify(detection: Detection) {
  const hints: string[] = [];
  const ids = new Set<number>();
  for (const page of detection.pagesWithMatchingImages || []) {
    if (!/^https:\/\/(?:www\.)?discogs\.com\/(?:[a-z]{2}\/)?(?:release|master)\/\d+/i.test(page.url || "")) continue;
    const id = releaseId(page.url!);
    if (id) ids.add(id);
    const slug = page.url!.match(/\/\d+-([^/?#]+)/)?.[1]?.replaceAll("-", " ");
    const name = clean(page.pageTitle || slug).replace(/\s+[–—-]\s+/g, " ");
    if (specific(name)) hints.push(name);
  }
  for (const guess of detection.bestGuessLabels || []) {
    const name = clean(guess.label).replace(/\s+(?:album cover|cover art|vinyl record|vinyl|discogs)$/i, "");
    if (specific(name)) hints.push(name);
  }
  const names = (detection.webEntities || []).map((e) => clean(e.description)).filter(specific);
  if (names.length) hints.push(names.slice(0, 2).join(" "));
  return { queries: [...new Set(hints)].slice(0, 4), ids: [...ids] };
}

// Rank vinyl candidates that appeared on matching image pages first. A shared
// sleeve alone cannot establish the pressing, so the user always confirms.
export function rankPressings<T extends { id: number | null }>(results: T[], ids: number[]) {
  const ranks = new Map(ids.map((id, i) => [id, i]));
  const rank = (v: T) => ranks.get(v.id || 0) ?? ids.length;
  return [...results].sort((a, b) => rank(a) - rank(b));
}

async function jpeg(file: File) {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Re-encode just the visible pixels without the original GPS/EXIF data.
    return canvas.toDataURL("image/jpeg", 0.88).split(",")[1];
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

export async function matchArtwork(file: File, key: string, signal: AbortSignal) {
  if (!key.trim()) throw new Error("Enter a Cloud Vision key first.");
  const content = await jpeg(file);
  if (!content) throw new Error("Try another photo.");
  const response = await fetch("https://vision.googleapis.com/v1/images:annotate", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key.trim() },
    body: JSON.stringify({ requests: [{ image: { content }, features: [{ type: "WEB_DETECTION", maxResults: 12 }] }] }),
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "strict-origin",
    signal,
  });
  if (response.status === 429) throw new Error("Cloud Vision quota reached.");
  if (!response.ok) throw new Error("Cloud Vision unavailable. Check your API key and project settings.");
  const result = (await response.json()).responses?.[0];
  if (!result || result.error) throw new Error("Cloud Vision couldn’t analyze this photo.");
  return identify(result.webDetection || {});
}
