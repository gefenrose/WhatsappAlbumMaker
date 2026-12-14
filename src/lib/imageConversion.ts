export type PreparedImage = {
  /** JPEG data URL ("data:image/jpeg;base64,..."). */
  dataUrl: string;
  /** The same JPEG as raw bytes. */
  data: ArrayBuffer;
  width: number;
  height: number;
};

// Enough for a full-page print at good quality while keeping documents with
// hundreds of photos at a sane size.
const MAX_DIMENSION = 2000;
const JPEG_QUALITY = 0.86;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode image"));
    img.src = url;
  });
}

async function canvasToJpeg(canvas: HTMLCanvasElement): Promise<PreparedImage> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode image"))), "image/jpeg", JPEG_QUALITY)
  );
  const data = await blob.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(data);
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return {
    dataUrl: `data:image/jpeg;base64,${btoa(binary)}`,
    data,
    width: canvas.width,
    height: canvas.height,
  };
}

function scaledSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * Decodes any browser-displayable image (jpg/png/webp/gif/...) and re-encodes
 * it as a JPEG no larger than MAX_DIMENSION, since .docx/.pptx only reliably
 * support a narrow set of image types. Transparent areas become white.
 */
export async function prepareImageForDocument(blob: Blob): Promise<PreparedImage> {
  const url = URL.createObjectURL(blob);
  try {
    const image = await loadImage(url);
    const size = scaledSize(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(image, 0, 0, size.width, size.height);
    return await canvasToJpeg(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawPlayBadge(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const radius = Math.min(width, height) * 0.13;
  const cx = width / 2;
  const cy = height / 2;
  ctx.fillStyle = "rgba(11, 20, 26, 0.55)";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.32, cy - radius * 0.48);
  ctx.lineTo(cx + radius * 0.52, cy);
  ctx.lineTo(cx - radius * 0.32, cy + radius * 0.48);
  ctx.closePath();
  ctx.fill();
}

function grabVideoFrame(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const timer = setTimeout(() => reject(new Error("Timed out reading video")), 8000);
    video.onloadeddata = () => {
      video.currentTime = Math.min(0.5, (video.duration || 1) / 3);
    };
    video.onseeked = () => {
      clearTimeout(timer);
      resolve(video);
    };
    video.onerror = () => {
      clearTimeout(timer);
      reject(new Error("Could not decode video"));
    };
    video.src = url;
  });
}

/**
 * Builds a still for a video (a frame from it when the browser can decode it,
 * otherwise a dark placeholder) with a play symbol on top, so a document shows
 * something recognizable that links to the video file.
 */
export async function createVideoPoster(blob: Blob): Promise<PreparedImage> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  const url = URL.createObjectURL(blob);
  try {
    const video = await grabVideoFrame(url);
    const size = scaledSize(video.videoWidth || 1280, video.videoHeight || 720);
    canvas.width = size.width;
    canvas.height = size.height;
    ctx.drawImage(video, 0, 0, size.width, size.height);
  } catch {
    canvas.width = 1280;
    canvas.height = 720;
    ctx.fillStyle = "#202c33";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }

  drawPlayBadge(ctx, canvas.width, canvas.height);
  return canvasToJpeg(canvas);
}

export function fitWithinBox(
  imageWidth: number,
  imageHeight: number,
  box: { width: number; height: number }
): { width: number; height: number } {
  const imageRatio = imageWidth / imageHeight;
  const boxRatio = box.width / box.height;

  if (imageRatio > boxRatio) {
    return { width: box.width, height: box.width / imageRatio };
  }
  return { height: box.height, width: box.height * imageRatio };
}
