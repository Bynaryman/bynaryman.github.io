import { emptySearch } from "./discogs";

export function clues(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/[|©®℗]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter(Boolean);
  const number = lines.map((l) => l.replace(/[\s-]/g, "")).find((l) => /^(?:\d{8}|\d{12,14})$/.test(l));
  const year = text.match(/\b(?:19[2-9]\d|20[0-2]\d)\b/)?.[0] || "";
  const catalog =
    lines
      .map((line) => line.match(/\b(?!RPM\b|SIDE\b|STEREO\b|YEAR\b|TRACK\b|BPM\b)([A-Z]{2,6}[-./ ]?\d{2,6}[A-Z]?)\b/)?.[1])
      .find((v) => v && !v.endsWith(year || "----")) || "";
  const words = lines
    .filter((l) => /\p{L}{3}/u.test(l) && !/^(?:side\s|stereo|33 |45 |all rights|made in|manufactured|produced by|written by|www\.)/i.test(l))
    .map((l) =>
      l
        .replace(catalog, "")
        .replace(year, "")
        .replace(/[^\p{L}\d&'-]+/gu, " ")
        .trim()
    )
    .filter(Boolean);
  return {
    ...emptySearch,
    q: words.slice(0, 3).join(" ").split(/\s+/).slice(0, 8).join(" "),
    barcode: number || "",
    year,
    catalog,
  };
}

async function barcode(canvas: HTMLCanvasElement) {
  if ("BarcodeDetector" in window) {
    try {
      const detector = new (window.BarcodeDetector as new () => {
        detect(canvas: HTMLCanvasElement): Promise<{ rawValue: string }[]>;
      })();
      const codes = await detector.detect(canvas);
      const digits = codes.find((c) => /^\d{8,14}$/.test(c.rawValue));
      if (digits) return digits.rawValue;
    } catch {
      /* Use the portable reader below. */
    }
  }
  const { MultiFormatReader, BarcodeFormat, DecodeHintType, BinaryBitmap, HybridBinarizer, RGBLuminanceSource } = await import("@zxing/library");
  const reader = new MultiFormatReader();
  reader.setHints(
    new Map<import("@zxing/library").DecodeHintType, unknown>([
      [DecodeHintType.TRY_HARDER, true],
      [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]],
    ])
  );
  const { width: w, height: h } = canvas;
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, w, h).data;
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = (pixels[4 * i] + 2 * pixels[4 * i + 1] + pixels[4 * i + 2]) >> 2;
  for (const rotate of [false, true]) {
    const data = rotate ? new Uint8ClampedArray(w * h) : gray;
    if (rotate) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[x * h + h - y - 1] = gray[y * w + x];
    const source = new RGBLuminanceSource(data, rotate ? h : w, rotate ? w : h);
    try {
      return reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(source))).getText();
    } catch {
      reader.reset();
    }
  }
  return "";
}

export async function scan(file: File, progress: (msg: string) => void) {
  progress("Checking for a barcode…");
  const image = new Image(),
    url = URL.createObjectURL(file);
  image.src = url;
  try {
    await image.decode();
  } catch {
    throw new Error("Couldn’t open this photo. Try a JPEG or PNG.");
  } finally {
    URL.revokeObjectURL(url);
  }
  const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const code = await barcode(canvas);
  if (code) return { fields: { ...emptySearch, barcode: code }, text: code };

  progress("Loading text recognition…");
  const { createWorker, OEM, PSM } = (await import("tesseract.js")).default;
  const root = new URL("./scan", document.baseURI).href;
  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    workerPath: root + "/worker.min.js",
    workerBlobURL: false,
    corePath: root,
    langPath: root,
    logger: (m) => {
      if (m.status === "recognizing text") progress("Reading label · " + Math.round(m.progress * 100) + "%");
    },
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const {
      data: { text },
    } = await worker.recognize(canvas);
    return { fields: clues(text), text: text.trim().slice(0, 1000) };
  } finally {
    await worker.terminate();
  }
}
