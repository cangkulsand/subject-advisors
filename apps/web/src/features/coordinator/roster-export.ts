import { strToU8, zipSync } from 'fflate';
import type { DecisionPickers } from '../../../../../packages/shared/src/forecasting/offering-decisions';

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relationships = (type: string, target: string) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`;

// Inline strings preserve leading zeros and keep user-supplied text out of Excel's formula syntax.
function cell(text: string) {
  const escaped = Array.from(text).filter(c => c >= ' ' || '\t\r\n'.includes(c)).join('')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<c t="inlineStr"><is><t xml:space="preserve">${escaped}</t></is></c>`;
}

export function rosterWorkbook(data: DecisionPickers, students: DecisionPickers['pickers']) {
  const rows = [
    ['Subject code', 'Subject', 'Student name', 'Matric number', 'Email'],
    ...students.map(s => [data.subjectCode, data.subjectName, s.studentName, s.matricNo ?? '', s.email ?? '']),
  ];
  const columns = [18, 48, 40, 22, 44].map((width, i) =>
    `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('');
  const sheet = `<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <cols>${columns}</cols><sheetData>${rows.map(r => '<row>' + r.map(cell).join('') + '</row>').join('')}</sheetData>
    <autoFilter ref="A1:E${rows.length}"/></worksheet>`;
  return zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
    </Types>`),
    '_rels/.rels': strToU8(relationships('officeDocument', 'xl/workbook.xml')),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Registered students" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(relationships('worksheet', 'worksheets/sheet1.xml')),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  });
}

export function downloadRoster(data: DecisionPickers, students: DecisionPickers['pickers']) {
  const file = new Blob([new Uint8Array(rosterWorkbook(data, students))], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  const { programmeId, learningCentreId, targetSemesterId } = data.scope;
  link.download = `${data.subjectCode}-${programmeId}-${learningCentreId}-${targetSemesterId}-registered.xlsx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
