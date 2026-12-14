import pptxgen from "pptxgenjs";
import type { AlbumItem } from "../types";
import { createVideoPoster, fitWithinBox, prepareImageForDocument, type PreparedImage } from "./imageConversion";
import { sanitizeMediaFilename, uniqueFilename } from "./filenames";
import { senderColor } from "./senderColor";
import { coverSubtitle, downloadDocument, itemText, textIsRtl, type DocumentExportOptions } from "./exportShared";

// LAYOUT_WIDE is 13.33 x 7.5 in. Each slide puts the photo on one side and a
// text panel on the reading-start side (right in Hebrew, left in English).
const SLIDE = { w: 13.33, h: 7.5 };
const MARGIN = 0.5;
const GAP = 0.35;
const PANEL_W = 3.4;
const FONT = "Arial";
const ACCENT = "008069";

function hex(color: string): string {
  return color.startsWith("#") ? color.slice(1) : "667781";
}

function captionFontSize(caption: string): number {
  if (caption.length > 320) return 13;
  if (caption.length > 180) return 15;
  if (caption.length > 80) return 17;
  return 20;
}

function addFittedImage(
  slide: pptxgen.Slide,
  image: PreparedImage,
  area: { x: number; y: number; w: number; h: number },
  hyperlink?: string
): void {
  const size = fitWithinBox(image.width, image.height, { width: area.w, height: area.h });
  slide.addImage({
    data: image.dataUrl,
    x: area.x + (area.w - size.width) / 2,
    y: area.y + (area.h - size.height) / 2,
    w: size.width,
    h: size.height,
    ...(hyperlink ? { hyperlink: { url: hyperlink } } : {}),
  });
}

export async function exportAlbumAsPowerPoint(albumItems: AlbumItem[], options: DocumentExportOptions): Promise<void> {
  const { rtl, labels, visibleFields } = options;
  // The panel sits on the album's reading side; each text inside it follows
  // its own direction.
  const textDirection = (value: string) => {
    const valueRtl = textIsRtl(value, rtl);
    return { align: (valueRtl ? "right" : "left") as "right" | "left", rtlMode: valueRtl };
  };

  const pptx = new pptxgen();
  pptx.layout = "LAYOUT_WIDE";
  pptx.rtlMode = rtl;
  pptx.title = options.title;

  const usedMediaFilenames = new Set<string>();
  const videoFiles: { filename: string; blob: Blob }[] = [];
  const hasVideos = albumItems.some((item) => item.media.type === "video");

  // Cover slide
  const cover = pptx.addSlide();
  cover.background = { color: "FFFFFF" };
  cover.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: SLIDE.w, h: 0.18, fill: { color: ACCENT }, line: { type: "none" } });
  cover.addText(options.title, {
    x: 1,
    y: 2.4,
    w: SLIDE.w - 2,
    h: 1.4,
    align: "center",
    valign: "middle",
    fontFace: FONT,
    fontSize: 44,
    bold: true,
    color: ACCENT,
    rtlMode: textIsRtl(options.title, rtl),
    fit: "shrink",
  });
  cover.addText(coverSubtitle(albumItems, labels), {
    x: 1,
    y: 3.9,
    w: SLIDE.w - 2,
    h: 0.6,
    align: "center",
    fontFace: FONT,
    fontSize: 20,
    color: "667781",
    rtlMode: rtl,
  });
  if (hasVideos) {
    cover.addText(labels.videoFolderNote, {
      x: 1.5,
      y: 6.2,
      w: SLIDE.w - 3,
      h: 0.6,
      align: "center",
      fontFace: FONT,
      fontSize: 13,
      color: "667781",
      rtlMode: rtl,
    });
  }

  // Sequential on purpose: decoding hundreds of photos at once can exhaust
  // memory on a phone.
  for (const item of albumItems) {
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };

    const text = itemText(item, visibleFields, options.formatDate, options.formatTime);
    const isVideo = item.media.type === "video";
    const hasPanel = Boolean(text.sender || text.dateTime || text.caption || isVideo);

    const imageArea = hasPanel
      ? {
          x: rtl ? MARGIN : MARGIN + PANEL_W + GAP,
          y: MARGIN,
          w: SLIDE.w - MARGIN * 2 - PANEL_W - GAP,
          h: SLIDE.h - MARGIN * 2,
        }
      : { x: MARGIN, y: MARGIN, w: SLIDE.w - MARGIN * 2, h: SLIDE.h - MARGIN * 2 };
    const panelX = rtl ? SLIDE.w - MARGIN - PANEL_W : MARGIN;

    let videoLink: string | undefined;
    if (isVideo) {
      const filename = uniqueFilename(sanitizeMediaFilename(item.media.filename), usedMediaFilenames);
      videoFiles.push({ filename, blob: item.media.blob });
      videoLink = `media/${filename}`;
      try {
        addFittedImage(slide, await createVideoPoster(item.media.blob), imageArea, videoLink);
      } catch {
        // The link in the text panel still leads to the video.
      }
    } else {
      try {
        addFittedImage(slide, await prepareImageForDocument(item.media.blob), imageArea);
      } catch {
        slide.addText(item.media.filename, {
          ...imageArea,
          align: "center",
          valign: "middle",
          fontFace: FONT,
          fontSize: 14,
          color: "999999",
        });
      }
    }

    if (!hasPanel) continue;

    let y = MARGIN + 0.1;
    if (text.sender) {
      slide.addText(text.sender, {
        x: panelX,
        y,
        w: PANEL_W,
        h: 0.55,
        ...textDirection(text.sender),
        valign: "top",
        fontFace: FONT,
        fontSize: 22,
        bold: true,
        color: hex(senderColor(item.sender)),
        fit: "shrink",
      });
      y += 0.6;
    }
    if (text.dateTime) {
      slide.addText(text.dateTime, {
        x: panelX,
        y,
        w: PANEL_W,
        h: 0.4,
        align: rtl ? "right" : "left",
        fontFace: FONT,
        fontSize: 13,
        color: "667781",
        rtlMode: rtl,
      });
      y += 0.55;
    }
    if (text.sender || text.dateTime) {
      slide.addShape(pptx.ShapeType.line, {
        x: panelX,
        y: y + 0.05,
        w: PANEL_W,
        h: 0,
        line: { color: "E9EDEF", width: 1 },
      });
      y += 0.25;
    }
    if (text.caption) {
      const captionHeight = SLIDE.h - MARGIN - y - (isVideo ? 0.8 : 0);
      slide.addText(text.caption, {
        x: panelX,
        y,
        w: PANEL_W,
        h: captionHeight,
        ...textDirection(text.caption),
        valign: "top",
        fontFace: FONT,
        fontSize: captionFontSize(text.caption),
        color: "111B21",
        lineSpacingMultiple: 1.15,
        fit: "shrink",
        wrap: true,
      });
    }
    if (videoLink) {
      slide.addText(`${labels.openVideo}`, {
        x: panelX,
        y: SLIDE.h - MARGIN - 0.6,
        w: PANEL_W,
        h: 0.5,
        align: rtl ? "right" : "left",
        valign: "bottom",
        fontFace: FONT,
        fontSize: 15,
        color: "1155CC",
        underline: { style: "sng" },
        hyperlink: { url: videoLink },
        rtlMode: rtl,
      });
    }
  }

  const pptxBlob = (await pptx.write({ outputType: "blob" })) as Blob;
  await downloadDocument(pptxBlob, options.title, "pptx", "PowerPoint", videoFiles);
}
