import { layoutNails, threadLength } from '../geometry';
import { num, t } from '../i18n';
import { Board2D } from '../render/board2d';
import type { Project } from '../store';

export function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const stamp = () => new Date().toISOString().slice(0, 10);

function snapshot(p: Project, size: number) {
  const s = p.settings;
  const nails = layoutNails(s.shape, s.nails, s.startDeg);
  return Board2D.snapshot({ settings: s, nails, seq: p.seq, upto: p.seq.length - 1, guide: false, view: 'thread', photo: null }, size);
}

export function exportPng(p: Project) {
  snapshot(p, 2000).toBlob((b) => b && download(`string-art-${stamp()}.png`, b), 'image/png');
}

/** Nail positions at true size in millimetres, numbered, for printing or cutting. */
export function exportSvg(p: Project) {
  const s = p.settings;
  const mm = s.boardCm * 10;
  const pad = 15;
  const W = mm + pad * 2;
  const nails = layoutNails(s.shape, s.nails, s.startDeg);
  const font = Math.min(3, Math.max(1.2, ((s.shape === 'circle' ? Math.PI : 4) * mm) / s.nails / 2.2));
  const c = pad + mm / 2;
  const parts = nails.map((n, i) => {
    const x = pad + n.x * mm;
    const y = pad + n.y * mm;
    const dx = x - c;
    const dy = y - c;
    const len = Math.hypot(dx, dy) || 1;
    const lx = x + (dx / len) * (font * 2.2);
    const ly = y + (dy / len) * (font * 2.2);
    return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="0.6"/><text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}">${i + 1}</text>`;
  });
  const outline =
    s.shape === 'circle'
      ? `<circle cx="${c}" cy="${c}" r="${mm / 2}" fill="none" stroke="#bbb" stroke-width="0.2"/>`
      : `<rect x="${pad}" y="${pad}" width="${mm}" height="${mm}" fill="none" stroke="#bbb" stroke-width="0.2"/>`;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${W}mm" viewBox="0 0 ${W} ${W}">
<style>text{font:${font.toFixed(2)}px sans-serif;text-anchor:middle;dominant-baseline:middle;fill:#444}circle{fill:#000}</style>
${outline}
<line x1="${c - 4}" y1="${c}" x2="${c + 4}" y2="${c}" stroke="#bbb" stroke-width="0.2"/><line x1="${c}" y1="${c - 4}" x2="${c}" y2="${c + 4}" stroke="#bbb" stroke-width="0.2"/>
${parts.join('\n')}
</svg>`;
  download(`nail-template-${s.nails}-${s.boardCm}cm.svg`, new Blob([svg], { type: 'image/svg+xml' }));
}

/** jsPDF's built-in fonts are Latin-1 only, so map the Turkish letters it lacks. */
const pdfText = (s: string) =>
  s.replace(/[İıŞşĞğ]/g, (ch) => ({ İ: 'I', ı: 'i', Ş: 'S', ş: 's', Ğ: 'G', ğ: 'g' })[ch] ?? ch);

export async function exportPdf(p: Project) {
  const { jsPDF } = await import('jspdf');
  const s = p.settings;
  const nails = layoutNails(s.shape, s.nails, s.startDeg);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210;
  const M = 16;

  // Cover: picture + settings + how-to.
  doc.setFont('helvetica', 'bold').setFontSize(20).text(pdfText(t('pdfTitle')), M, 24);
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(120).text(`Murtileyto's Stringer · ${new Date().toLocaleDateString()}`, M, 30);
  const pic = snapshot(p, 1400).toDataURL('image/jpeg', 0.88);
  doc.addImage(pic, 'JPEG', M, 38, 100, 100);
  const rows: [string, string][] = [
    [t('pdfShape'), t(s.shape === 'circle' ? 'circle' : 'square')],
    [t('pdfSize'), `${s.boardCm} cm`],
    [t('pdfNails'), num(s.nails)],
    [t('pdfStrings'), num(p.seq.length - 1)],
    [t('pdfThread'), `${num(s.threadMm, 2)} mm`],
    [t('pdfThreadLen'), `${num(threadLength(nails, p.seq, s.boardCm))} m`],
  ];
  doc.setTextColor(0).setFontSize(10);
  rows.forEach(([k, v], i) => {
    const y = 44 + i * 8;
    doc.setTextColor(120).text(pdfText(k), 124, y);
    doc.setTextColor(0).setFont('helvetica', 'bold').text(pdfText(v), W - M, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');
  });
  doc.setFontSize(10).setTextColor(40);
  doc.text(doc.splitTextToSize(pdfText(t('pdfHowTo', { first: p.seq[0] + 1 })), W - M * 2), M, 152);

  // Sequence grid: step number, nail number, tick box.
  const COLS = 6;
  const ROWS = 52;
  const colW = (W - M * 2) / COLS;
  const rowH = 5;
  const perPage = COLS * ROWS;
  const total = p.seq.length - 1;
  const pages = Math.ceil(total / perPage);
  for (let page = 0; page < pages; page++) {
    doc.addPage();
    doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(0).text(pdfText(t('pdfSequence')), M, 14);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(120)
      .text(pdfText(t('pdfPage', { a: page + 1, b: pages })), W - M, 14, { align: 'right' });
    for (let k = 0; k < perPage; k++) {
      const i = page * perPage + k + 1; // string i goes seq[i-1] → seq[i]
      if (i > total) break;
      const col = Math.floor(k / ROWS);
      const row = k % ROWS;
      const x = M + col * colW;
      const y = 22 + row * rowH;
      if (row % 2 === 0) {
        doc.setFillColor(245, 245, 243).rect(x, y - 3.4, colW - 2, rowH, 'F');
      }
      doc.setDrawColor(150).setLineWidth(0.2).rect(x + 1, y - 2.6, 2.8, 2.8);
      doc.setFont('courier', 'normal').setFontSize(7).setTextColor(140).text(String(i), x + 13, y, { align: 'right' });
      doc.setFont('courier', 'bold').setFontSize(9).setTextColor(0).text(String(p.seq[i] + 1), x + colW - 4, y, { align: 'right' });
    }
  }
  doc.save(`string-art-${stamp()}.pdf`);
}
