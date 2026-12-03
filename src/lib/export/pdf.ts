/** PDF report (A4) built in the browser. jsPDF is loaded only when a PDF is requested (keeps the app light). */
export interface PdfSection { heading: string; columns: string[]; rows: string[][]; right?: number[] }
export interface PdfDoc { business: string; title: string; subtitle: string; kpis?: [string, string][]; sections: PdfSection[]; footer: string; /** storage path of the business logo, drawn in the header */ logoPath?: string | null }

/** The built-in PDF font is Latin-1: keep Kreyol/French accents, replace symbols it cannot draw. */
export const pdfSafe = (s: string): string => s
  .replace(/[−–—]/g, '-').replace(/✓/g, 'OK').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/ | /g, ' ').replace(/…/g, '...').replace(/[^\x20-\x7E -ÿ\n]/g, '');

export async function buildPdf(d: PdfDoc): Promise<Blob> {
  // every PDF carries the website in its footer, whatever the caller wrote
  if (!/biznimerik.com/i.test(d.footer)) d = { ...d, footer: `${d.footer ? `${d.footer} · ` : ''}www.biznimerik.com` };
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), M = 40;
  const forest: [number, number, number] = [27, 60, 49];

  doc.setFillColor(...forest); doc.rect(0, 0, W, 92, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(18);
  doc.text(pdfSafe(d.business), M, 40);
  // business logo on a white tile, top right of the green band
  const logo = d.logoPath ? await (await import('../logo')).logoDataUrl(d.logoPath) : null;
  if (logo) {
    try { doc.setFillColor(255, 255, 255); doc.roundedRect(W - M - 64, 14, 64, 64, 8, 8, 'F'); doc.addImage(logo, logo.startsWith('data:image/png') ? 'PNG' : 'JPEG', W - M - 60, 18, 56, 56, undefined, 'FAST'); } catch { /* unreadable image: header without logo */ }
  }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(213, 233, 208);
  doc.text(pdfSafe(d.title), M, 60); doc.text(pdfSafe(d.subtitle), M, 76);
  let y = 116;

  if (d.kpis?.length) {
    const per = Math.min(4, d.kpis.length), bw = (W - 2 * M - (per - 1) * 8) / per;
    d.kpis.forEach(([label, value], i) => {
      const x = M + (i % per) * (bw + 8), yy = y + Math.floor(i / per) * 54;
      doc.setFillColor(245, 244, 239); doc.roundedRect(x, yy, bw, 46, 6, 6, 'F');
      doc.setTextColor(93, 111, 101); doc.setFontSize(8.5); doc.text(pdfSafe(label), x + 8, yy + 16);
      doc.setTextColor(18, 38, 29); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text(pdfSafe(value), x + 8, yy + 35);
      doc.setFont('helvetica', 'normal');
    });
    y += Math.ceil(d.kpis.length / per) * 54 + 10;
  }

  for (const s of d.sections) {
    if (y > doc.internal.pageSize.getHeight() - 120) { doc.addPage(); y = 50; }
    doc.setTextColor(18, 38, 29); doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5); doc.text(pdfSafe(s.heading), M, y);
    const right = Object.fromEntries((s.right ?? []).map((i) => [i, { halign: 'right' as const }]));
    autoTable(doc, {
      startY: y + 8, margin: { left: M, right: M }, head: [s.columns.map(pdfSafe)], body: s.rows.length ? s.rows.map((r) => r.map(pdfSafe)) : [[pdfSafe('-')]],
      styles: { fontSize: 8.5, cellPadding: 4, textColor: [18, 38, 29] }, headStyles: { fillColor: forest, textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [247, 246, 241] }, columnStyles: right
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 26;
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setFontSize(8); doc.setTextColor(138, 154, 144);
    const h = doc.internal.pageSize.getHeight();
    doc.text(pdfSafe(d.footer), M, h - 20); doc.text(`${p} / ${pages}`, W - M, h - 20, { align: 'right' });
  }
  return doc.output('blob');
}
