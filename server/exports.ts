import ExcelJS from 'exceljs';
import type { Lead, LeadAnswer } from '../shared/types.ts';
import { sanitizeCsvCell } from './security.ts';

function formatDatePt(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('pt-PT', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function generateLeadsExcel(rows: Array<Lead & { answers: LeadAnswer[] }>): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Lead Pro';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Leads', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'ID', key: 'shortCode', width: 12 },
    { header: 'Nome completo', key: 'fullName', width: 28 },
    { header: 'E-mail', key: 'email', width: 28 },
    { header: 'Telefone', key: 'phone', width: 18 },
    { header: 'Produto', key: 'product', width: 26 },
    { header: 'Classificação original', key: 'originalClassification', width: 22 },
    { header: 'Classificação actual', key: 'currentClassification', width: 20 },
    { header: 'Estado comercial', key: 'commercialStatus', width: 20 },
    { header: 'Nota', key: 'score', width: 10 },
    { header: 'Respostas', key: 'answersText', width: 48 },
    { header: 'Origem', key: 'source', width: 18 },
    { header: 'Próxima acção', key: 'nextAction', width: 26 },
    { header: 'Data próxima acção', key: 'nextActionDate', width: 18 },
    { header: 'Data de inscrição', key: 'createdAt', width: 20 },
    { header: 'Última actualização', key: 'updatedAt', width: 20 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
  headerRow.height = 26;

  for (const lead of rows) {
    const answersText = lead.answers
      .map((a) => `${a.questionPromptSnapshot}: ${a.answerLabel}`)
      .join(' | ');

    const row = sheet.addRow({
      shortCode: lead.shortCode,
      fullName: lead.fullName,
      email: lead.email,
      phone: lead.phone,
      product: lead.productNameSnapshot,
      originalClassification: lead.originalClassification,
      currentClassification: lead.currentClassification,
      commercialStatus: lead.commercialStatus,
      score: lead.score ?? '—',
      answersText,
      source: lead.source,
      nextAction: lead.nextAction || '',
      nextActionDate: lead.nextActionDate || '',
      createdAt: formatDatePt(lead.createdAt),
      updatedAt: formatDatePt(lead.updatedAt),
    });

    row.alignment = { vertical: 'middle', wrapText: false };
    const classCell = row.getCell('currentClassification');
    if (lead.currentClassification === 'QUENTE') {
      classCell.font = { bold: true, color: { argb: 'FFB91C1C' } };
    } else if (lead.currentClassification === 'MORNO') {
      classCell.font = { bold: true, color: { argb: 'FFB45309' } };
    } else if (lead.currentClassification === 'FRIO') {
      classCell.font = { bold: true, color: { argb: 'FF0369A1' } };
    }
  }

  sheet.autoFilter = { from: 'A1', to: 'O1' };
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function generateLeadsCsv(rows: Array<Lead & { answers: LeadAnswer[] }>): string {
  const headers = [
    'ID',
    'Nome completo',
    'E-mail',
    'Telefone',
    'Produto',
    'Classificação original',
    'Classificação actual',
    'Estado comercial',
    'Nota',
    'Respostas',
    'Origem',
    'Próxima acção',
    'Data próxima acção',
    'Data de inscrição',
    'Última actualização',
  ];

  const lines = [headers.map((h) => sanitizeCsvCell(h)).join(';')];
  for (const lead of rows) {
    const answersText = lead.answers
      .map((a) => `${a.questionPromptSnapshot}: ${a.answerLabel}`)
      .join(' | ');

    lines.push(
      [
        lead.shortCode,
        lead.fullName,
        lead.email,
        lead.phone,
        lead.productNameSnapshot,
        lead.originalClassification,
        lead.currentClassification,
        lead.commercialStatus,
        lead.score ?? '',
        answersText,
        lead.source,
        lead.nextAction || '',
        lead.nextActionDate || '',
        formatDatePt(lead.createdAt),
        formatDatePt(lead.updatedAt),
      ]
        .map((cell) => sanitizeCsvCell(cell))
        .join(';'),
    );
  }

  // UTF-8 BOM ensures Excel opens Portuguese accents properly
  return `\uFEFF${lines.join('\r\n')}`;
}
