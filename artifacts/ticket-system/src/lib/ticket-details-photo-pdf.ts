import { jsPDF } from "jspdf";
import { getApiUrl } from "@/lib/api";
import { createBrandedPdf, saveBrandedPdf } from "@/lib/branded-report-pdf";

export type TicketPhoto = {
  name: string;
  contentType: string;
  objectPath: string;
  previewObjectPath?: string;
  source: string;
};

export type TicketDetailPhotoRow = {
  ticketId: number;
  subject: string;
  createdAt: string;
  organizationName: string;
  client: string | null;
  fleetNum: string | null;
  reg: string | null;
  vin: string | null;
  engine: string | null;
  make: string | null;
  model: string | null;
  colour: string | null;
  odo: string | null;
  deviceId: string | null;
  deviceCellNo: string | null;
  trackingType: string | null;
  trackingImei: string | null;
  trackingCellNum: string | null;
  cameraType: string | null;
  vesaNum: string | null;
  hours: string | null;
  channel: string;
  photos: TicketPhoto[];
};

const columns: Array<{ key: keyof TicketDetailPhotoRow; label: string; width: number }> = [
  { key: "ticketId", label: "Ticket", width: 22 },
  { key: "createdAt", label: "Created", width: 29 },
  { key: "organizationName", label: "Organisation", width: 34 },
  { key: "client", label: "Client", width: 25 },
  { key: "fleetNum", label: "Fleet", width: 21 },
  { key: "reg", label: "Registration", width: 26 },
  { key: "vin", label: "VIN", width: 32 },
  { key: "engine", label: "Engine", width: 23 },
  { key: "make", label: "Make", width: 21 },
  { key: "model", label: "Model", width: 23 },
  { key: "colour", label: "Colour", width: 22 },
  { key: "odo", label: "Odometer", width: 23 },
  { key: "vesaNum", label: "VESA", width: 22 },
  { key: "hours", label: "Hours", width: 19 },
  { key: "trackingType", label: "Track type", width: 29 },
  { key: "trackingImei", label: "Track IMEI", width: 29 },
  { key: "trackingCellNum", label: "Track cell", width: 29 },
  { key: "cameraType", label: "Camera type", width: 28 },
  { key: "deviceId", label: "Camera ID", width: 24 },
  { key: "deviceCellNo", label: "Camera cell", width: 29 },
  { key: "channel", label: "Channel", width: 21 },
  { key: "subject", label: "Subject", width: 34 },
];

const leftMargin = 20;
const printableWidth = 595.28 - leftMargin * 2;
const widthScale = printableWidth / columns.reduce((sum, column) => sum + column.width, 0);
const scaledWidths = columns.map((column) => column.width * widthScale);
const reportTitle = "Ticket Details with Photos";

function addPageHeading(doc: jsPDF) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(20, 37, 63);
  doc.text(reportTitle, leftMargin, 34);
  doc.setDrawColor(37, 99, 235);
  doc.line(leftMargin, 43, 575.28, 43);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(80, 90, 105);
  doc.text(`Generated ${new Date().toLocaleString()}`, leftMargin, 55);
}

function clippedText(doc: jsPDF, value: string, maxWidth: number) {
  if (doc.getTextWidth(value) <= maxWidth) return value;
  let text = value;
  while (text.length > 1 && doc.getTextWidth(`${text}...`) > maxWidth) {
    text = text.slice(0, -1);
  }
  return `${text}...`;
}

function formatCell(row: TicketDetailPhotoRow, key: keyof TicketDetailPhotoRow) {
  if (key === "ticketId") return `#${row.ticketId}`;
  if (key === "createdAt") return new Date(row.createdAt).toLocaleDateString();
  const value = row[key];
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function drawTicketTable(doc: jsPDF, rows: TicketDetailPhotoRow[]) {
  const pageBottom = doc.internal.pageSize.getHeight() - 34;
  let y = 96;

  const drawRow = (row: TicketDetailPhotoRow | null) => {
    const header = row === null;
    const height = header ? 30 : 19;
    let x = leftMargin;
    doc.setFillColor(header ? 20 : 247, header ? 37 : 249, header ? 63 : 251);
    doc.setTextColor(header ? 255 : 35, header ? 255 : 45, header ? 255 : 55);
    doc.rect(leftMargin, y, printableWidth, height, "F");
    doc.setDrawColor(210, 215, 222);
    columns.forEach((column, index) => {
      const width = scaledWidths[index];
      doc.rect(x, y, width, height);
      doc.setFont("helvetica", header ? "bold" : "normal");
      doc.setFontSize(header ? 4.7 : 4.8);
      const text = row === null ? column.label : formatCell(row, column.key);
      const fittedText = clippedText(doc, text, Math.max(2, width - 3));
      doc.text(fittedText, x + 1.5, y + (header ? 18 : 12));
      x += width;
    });
    y += height;
  };

  drawRow(null);
  for (const row of rows) {
    if (y + 19 > pageBottom) {
      doc.addPage();
      addPageHeading(doc);
      y = 72;
      drawRow(null);
    }
    drawRow(row);
  }
}

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem("userToken") || localStorage.getItem("auth_token") || localStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function loadCompressedPhoto(photo: TicketPhoto, ticketId: number): Promise<string> {
  const objectPath = photo.previewObjectPath ?? photo.objectPath;
  const relativePath = objectPath.replace(/^\/objects\//, "");
  const response = await fetch(getApiUrl(`/api/storage/objects/${relativePath}?inline=true&report=true`), {
    credentials: "include",
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    throw new Error(`Unable to load photo "${photo.name}" for ticket #${ticketId} (HTTP ${response.status}).`);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error(`Photo "${photo.name}" for ticket #${ticketId} is not a supported image.`));
      element.src = objectUrl;
    });
    const scale = Math.min(1, 1400 / image.naturalWidth, 1400 / image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to prepare ticket photos for the PDF.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function drawPhotos(doc: jsPDF, rows: TicketDetailPhotoRow[]) {
  const photos = rows.flatMap((row) => row.photos.map((photo) => ({ row, photo })));
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = leftMargin;
  const gapX = 12;
  const gapY = 10;
  const columnsPerPage = 2;
  const rowsPerPage = 3;
  const cellWidth = (pageWidth - margin * 2 - gapX) / columnsPerPage;
  const cellHeight = (doc.internal.pageSize.getHeight() - 78 - 34 - gapY * (rowsPerPage - 1)) / rowsPerPage;
  const imagePadding = 4;
  const captionHeight = 25;

  for (let index = 0; index < photos.length; index += 1) {
    const indexOnPage = index % (columnsPerPage * rowsPerPage);
    if (indexOnPage === 0) {
      doc.addPage();
      addPageHeading(doc);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.text("Ticket photos", margin, 68);
    }

    const { row, photo } = photos[index];
    const imageData = await loadCompressedPhoto(photo, row.ticketId);
    const col = indexOnPage % columnsPerPage;
    const rowIndex = Math.floor(indexOnPage / columnsPerPage);
    const x = margin + col * (cellWidth + gapX);
    const y = 78 + rowIndex * (cellHeight + gapY);
    const imageX = x + imagePadding;
    const imageY = y + captionHeight;
    const imageWidth = cellWidth - imagePadding * 2;
    const imageHeight = cellHeight - captionHeight - imagePadding * 2;
    const properties = doc.getImageProperties(imageData);
    const scale = Math.min(imageWidth / properties.width, imageHeight / properties.height);
    const renderedWidth = properties.width * scale;
    const renderedHeight = properties.height * scale;

    doc.setDrawColor(210, 215, 222);
    doc.rect(x, y, cellWidth, cellHeight);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(20, 37, 63);
    doc.text(`Ticket #${row.ticketId} - ${photo.source}`, x + imagePadding, y + 9);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.text(clippedText(doc, photo.name, cellWidth - imagePadding * 2), x + imagePadding, y + 19);
    doc.addImage(
      imageData,
      "JPEG",
      imageX + (imageWidth - renderedWidth) / 2,
      imageY + (imageHeight - renderedHeight) / 2,
      renderedWidth,
      renderedHeight,
    );
  }
}

export async function exportTicketDetailsPhotoPdf(rows: TicketDetailPhotoRow[]) {
  const doc = await createBrandedPdf(reportTitle, "portrait");
  drawTicketTable(doc, rows);
  await drawPhotos(doc, rows);
  await saveBrandedPdf(doc, "ticket-details-with-photos.pdf");
}
