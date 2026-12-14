import {
  AlignmentType,
  Document,
  ExternalHyperlink,
  ImageRun,
  Packer,
  Paragraph,
  TextRun,
  type IRunOptions,
  type ParagraphChild,
} from "docx";
import type { AlbumItem } from "../types";
import { createVideoPoster, fitWithinBox, prepareImageForDocument, type PreparedImage } from "./imageConversion";
import { sanitizeMediaFilename, uniqueFilename } from "./filenames";
import { senderColor } from "./senderColor";
import { coverSubtitle, downloadDocument, itemText, textIsRtl, type DocumentExportOptions } from "./exportShared";

// A4 with 2 cm margins leaves ~17 x 25.7 cm; ImageRun sizes are in pixels at 96 dpi.
const PAGE = { width: 11906, height: 16838, margin: 1134 };
const IMAGE_BOX = { width: 640, height: 700 };
const FONT = { ascii: "Arial", hAnsi: "Arial", cs: "Arial", eastAsia: "Arial" };
const ACCENT = "008069";

function hex(color: string): string {
  return color.startsWith("#") ? color.slice(1) : "667781";
}

function imageRun(image: PreparedImage): ImageRun {
  const size = fitWithinBox(image.width, image.height, IMAGE_BOX);
  return new ImageRun({
    type: "jpg",
    data: image.data,
    transformation: { width: Math.round(size.width), height: Math.round(size.height) },
  });
}

async function buildItemParagraphs(
  item: AlbumItem,
  options: DocumentExportOptions,
  usedMediaFilenames: Set<string>,
  videoFiles: { filename: string; blob: Blob }[]
): Promise<Paragraph[]> {
  const { rtl, labels } = options;
  const paragraphs: Paragraph[] = [];
  const run = (text: string, extra: Omit<IRunOptions, "text"> = {}) =>
    new TextRun({ text, font: FONT, rightToLeft: textIsRtl(text, rtl), ...extra });

  if (item.media.type === "video") {
    const filename = uniqueFilename(sanitizeMediaFilename(item.media.filename), usedMediaFilenames);
    videoFiles.push({ filename, blob: item.media.blob });
    const link = `media/${filename}`;

    let posterChildren: ParagraphChild[];
    try {
      posterChildren = [new ExternalHyperlink({ link, children: [imageRun(await createVideoPoster(item.media.blob))] })];
    } catch {
      posterChildren = [];
    }
    paragraphs.push(
      new Paragraph({ alignment: AlignmentType.CENTER, pageBreakBefore: true, bidirectional: rtl, children: posterChildren }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        bidirectional: rtl,
        spacing: { before: 120 },
        children: [
          new ExternalHyperlink({
            link,
            children: [run(`${labels.openVideo} (${item.media.filename})`, { size: 22, color: "1155CC", underline: {} })],
          }),
        ],
      })
    );
  } else {
    let imageChildren: ParagraphChild[];
    try {
      imageChildren = [imageRun(await prepareImageForDocument(item.media.blob))];
    } catch {
      imageChildren = [run(item.media.filename, { color: "999999", italics: true })];
    }
    paragraphs.push(
      new Paragraph({ alignment: AlignmentType.CENTER, pageBreakBefore: true, bidirectional: rtl, children: imageChildren })
    );
  }

  // Text paragraphs carry no explicit alignment: a bidirectional paragraph
  // then starts at the right edge and a regular one at the left, in both
  // Word and LibreOffice ("left"/"right" are mirrored for RTL paragraphs).
  const text = itemText(item, options.visibleFields, options.formatDate, options.formatTime);
  if (text.sender) {
    paragraphs.push(
      new Paragraph({
        bidirectional: textIsRtl(text.sender, rtl),
        spacing: { before: 280 },
        children: [run(text.sender, { bold: true, size: 28, color: hex(senderColor(item.sender)) })],
      })
    );
  }
  if (text.dateTime) {
    paragraphs.push(
      new Paragraph({
        bidirectional: rtl,
        spacing: { before: text.sender ? 40 : 280 },
        children: [run(text.dateTime, { size: 21, color: "667781" })],
      })
    );
  }
  if (text.caption) {
    paragraphs.push(
      new Paragraph({
        bidirectional: textIsRtl(text.caption, rtl),
        spacing: { before: 160, line: 320 },
        children: text.caption
          .split("\n")
          .map((line, index) => run(line, { size: 26, color: "111B21", break: index > 0 ? 1 : 0 })),
      })
    );
  }

  return paragraphs;
}

export async function exportAlbumAsWord(albumItems: AlbumItem[], options: DocumentExportOptions): Promise<void> {
  const { rtl, labels } = options;
  const usedMediaFilenames = new Set<string>();
  const videoFiles: { filename: string; blob: Blob }[] = [];

  const cover: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      bidirectional: rtl,
      spacing: { before: 4200 },
      children: [new TextRun({ text: options.title, font: FONT, rightToLeft: textIsRtl(options.title, rtl), bold: true, size: 64, color: ACCENT })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      bidirectional: rtl,
      spacing: { before: 240 },
      children: [
        new TextRun({ text: coverSubtitle(albumItems, labels), font: FONT, rightToLeft: rtl, size: 28, color: "667781" }),
      ],
    }),
  ];
  if (albumItems.some((item) => item.media.type === "video")) {
    cover.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        bidirectional: rtl,
        spacing: { before: 600 },
        children: [new TextRun({ text: labels.videoFolderNote, font: FONT, rightToLeft: rtl, size: 22, color: "667781" })],
      })
    );
  }

  // Sequential on purpose: decoding hundreds of photos at once can exhaust
  // memory on a phone.
  const body: Paragraph[] = [];
  for (const item of albumItems) {
    body.push(...(await buildItemParagraphs(item, options, usedMediaFilenames, videoFiles)));
  }

  const doc = new Document({
    title: options.title,
    styles: {
      default: {
        document: {
          run: { font: FONT, size: 24, rightToLeft: rtl },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE.width, height: PAGE.height },
            margin: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin },
          },
        },
        children: [...cover, ...body],
      },
    ],
  });

  await downloadDocument(await Packer.toBlob(doc), options.title, "docx", "Word", videoFiles);
}
