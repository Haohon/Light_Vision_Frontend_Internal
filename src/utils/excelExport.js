import JSZip from 'jszip';

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

const escapeXml = (value) => {
  const text = value == null ? '' : String(Array.isArray(value) ? value.join(' | ') : value);
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
};

const columnName = (index) => {
  let name = '';
  let current = index + 1;
  while (current > 0) {
    const remainder = (current - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    current = Math.floor((current - 1) / 26);
  }
  return name;
};

const cellRef = (columnIndex, rowIndex) => `${columnName(columnIndex)}${rowIndex}`;

const getWidth = (value, fallback) => {
  const length = String(value ?? '').length;
  return Math.min(Math.max(length + 4, fallback), 42);
};

const buildWorksheet = (sections) => {
  const rows = [];
  const merges = [];
  const widths = [];
  let rowIndex = 1;

  sections.forEach((section, sectionIndex) => {
    if (sectionIndex > 0) {
      rows.push(`<row r="${rowIndex}" ht="8" customHeight="1"></row>`);
      rowIndex += 1;
    }

    const columns = section.columns || [];
    const sectionColumnCount = Math.max(columns.length, 1);
    widths.length = Math.max(widths.length, sectionColumnCount);

    rows.push(`
      <row r="${rowIndex}" ht="24" customHeight="1">
        <c r="${cellRef(0, rowIndex)}" t="inlineStr" s="1"><is><t>${escapeXml(section.title)}</t></is></c>
      </row>
    `);
    if (sectionColumnCount > 1) {
      merges.push(
        `<mergeCell ref="${cellRef(0, rowIndex)}:${cellRef(sectionColumnCount - 1, rowIndex)}"/>`,
      );
    }
    rowIndex += 1;

    rows.push(`
      <row r="${rowIndex}" ht="22" customHeight="1">
        ${columns
          .map((column, columnIndex) => {
            widths[columnIndex] = Math.max(widths[columnIndex] || 0, getWidth(column.label, 12));
            return `<c r="${cellRef(columnIndex, rowIndex)}" t="inlineStr" s="2"><is><t>${escapeXml(column.label)}</t></is></c>`;
          })
          .join('')}
      </row>
    `);
    rowIndex += 1;

    const sectionRows = section.rows?.length ? section.rows : [{ __empty: 'No rows returned' }];
    sectionRows.forEach((row) => {
      rows.push(`
        <row r="${rowIndex}" ht="34" customHeight="1">
          ${columns
            .map((column, columnIndex) => {
              const value = row.__empty ? (columnIndex === 0 ? row.__empty : '') : row[column.key];
              widths[columnIndex] = Math.max(widths[columnIndex] || 0, getWidth(value, 12));
              return `<c r="${cellRef(columnIndex, rowIndex)}" t="inlineStr" s="${row.__empty ? 4 : 3}"><is><t>${escapeXml(value)}</t></is></c>`;
            })
            .join('')}
        </row>
      `);
      rowIndex += 1;
    });
  });

  const cols = widths
    .map(
      (width, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${Math.min(width || 12, 42)}" customWidth="1"/>`,
    )
    .join('');

  return `${XML_HEADER}
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <sheetViews>
        <sheetView workbookViewId="0">
          <pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/>
        </sheetView>
      </sheetViews>
      <cols>${cols}</cols>
      <sheetData>${rows.join('')}</sheetData>
      ${merges.length ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : ''}
      <pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
    </worksheet>`;
};

const workbookXml = `${XML_HEADER}
  <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
    <sheets>
      <sheet name="Report" sheetId="1" r:id="rId1"/>
    </sheets>
  </workbook>`;

const workbookRelsXml = `${XML_HEADER}
  <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
    <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  </Relationships>`;

const relsXml = `${XML_HEADER}
  <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  </Relationships>`;

const contentTypesXml = `${XML_HEADER}
  <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
    <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
    <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  </Types>`;

const stylesXml = `${XML_HEADER}
  <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
    <fonts count="3">
      <font><sz val="11"/><name val="Calibri"/></font>
      <font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
      <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    </fonts>
    <fills count="4">
      <fill><patternFill patternType="none"/></fill>
      <fill><patternFill patternType="gray125"/></fill>
      <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/><bgColor indexed="64"/></patternFill></fill>
      <fill><patternFill patternType="solid"><fgColor rgb="FFDBEAFE"/><bgColor indexed="64"/></patternFill></fill>
    </fills>
    <borders count="2">
      <border><left/><right/><top/><bottom/><diagonal/></border>
      <border>
        <left style="thin"><color rgb="FF94A3B8"/></left>
        <right style="thin"><color rgb="FF94A3B8"/></right>
        <top style="thin"><color rgb="FF94A3B8"/></top>
        <bottom style="thin"><color rgb="FF94A3B8"/></bottom>
        <diagonal/>
      </border>
    </borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="5">
      <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
      <xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
      <xf numFmtId="49" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
      <xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
      <xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    </cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`;

export async function downloadSectionedXlsx(filename, sections) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypesXml);
  zip.folder('_rels').file('.rels', relsXml);
  zip.folder('xl').file('workbook.xml', workbookXml);
  zip.folder('xl').file('styles.xml', stylesXml);
  zip.folder('xl').folder('_rels').file('workbook.xml.rels', workbookRelsXml);
  zip.folder('xl').folder('worksheets').file('sheet1.xml', buildWorksheet(sections));

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.replace(/\.(csv|xls|xlsx)$/i, '.xlsx');
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
