/*
 * The Daily Night Operation Report as a real document: A4, the LightVision
 * header and a running footer on every page, an executive summary written
 * from the figures, and the report's tables laid out for print -- instead of
 * the browser printing the Reports screen.
 *
 * jsPDF is loaded only when a report is generated, so it costs the app bundle
 * nothing. Standard PDF fonts only (Helvetica): every string drawn here must
 * stay inside WinAnsi, so no arrows or other symbols outside it.
 */
import { BRAND_LOGO_URL } from '../../components/common/BrandLogo';

const TIME_ZONE = 'Asia/Kuala_Lumpur';

const PAGE = { width: 210, height: 297, margin: 16 };
const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2;
const HEADER_BOTTOM = 26;
const FOOTER_TOP = PAGE.height - 14;

// Taken from the logo artwork, so the document matches the brand.
const COLOR = {
  navy: [12, 42, 70],
  blue: [3, 119, 242],
  text: [30, 41, 59],
  muted: [100, 116, 139],
  rule: [203, 213, 225],
  fill: [241, 245, 249],
  green: [5, 150, 105],
  amber: [217, 119, 6],
  red: [220, 38, 38],
  slate: [100, 116, 139],
};

// The logo photo keeps its artwork in this region (see BrandLogo).
const LOGO_CROP = { x: 92, y: 250, width: 1420, height: 312 };

const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const isBlank = (value) => value === null || value === undefined || value === '';

const fmt = (value, digits = 0) =>
  isBlank(value) || !Number.isFinite(Number(value))
    ? '--'
    : Number(value).toLocaleString('en-MY', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });

const pct = (value, digits = 1) => (isBlank(value) ? '--' : `${fmt(value, digits)}%`);

const shareOf = (count, total) => (num(total) > 0 ? (num(count) / num(total)) * 100 : 0);

const fmtShare = (count, total) => `${fmt(shareOf(count, total), 1)}%`;

const dateLabel = (value, options = {}) => {
  if (!value) return '--';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-GB', {
    timeZone: TIME_ZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...options,
  });
};

const dateTimeLabel = (value) =>
  dateLabel(value, { hour: '2-digit', minute: '2-digit', hour12: false });

const isoDateLabel = (isoDate) => (isoDate ? dateLabel(`${isoDate}T12:00:00+08:00`) : '--');

async function loadLogo() {
  try {
    const response = await fetch(BRAND_LOGO_URL);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    try {
      const canvas = document.createElement('canvas');
      canvas.width = LOGO_CROP.width;
      canvas.height = LOGO_CROP.height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(
        bitmap,
        LOGO_CROP.x,
        LOGO_CROP.y,
        LOGO_CROP.width,
        LOGO_CROP.height,
        0,
        0,
        LOGO_CROP.width,
        LOGO_CROP.height,
      );
      return canvas.toDataURL('image/jpeg', 0.92);
    } finally {
      bitmap.close?.();
    }
  } catch {
    return null;
  }
}

// What the report says in words, from its own figures only.
function executiveSummary({ counts, summary, turnOn }) {
  const total = counts.total;
  const lines = [];
  lines.push(
    `Of ${fmt(total)} lanterns reviewed for this night, ${fmt(counts.normal)} (${fmtShare(counts.normal, total)}) ` +
      'completed the night normally.',
  );
  const faults = [
    counts.critical ? `${fmt(counts.critical)} had a critical fault (power loss)` : null,
    counts.supplyFault ? `${fmt(counts.supplyFault)} a supply fault` : null,
    counts.lanternFault ? `${fmt(counts.lanternFault)} a lantern fault` : null,
    counts.nodeFault ? `${fmt(counts.nodeFault)} a node fault` : null,
    counts.sensorFault ? `${fmt(counts.sensorFault)} a sensor fault` : null,
    counts.dayBurner ? `${fmt(counts.dayBurner)} burned during the day` : null,
  ].filter(Boolean);
  if (faults.length) {
    lines.push(
      `${faults.length > 1 ? `${faults.slice(0, -1).join(', ')} and ${faults[faults.length - 1]}` : faults[0]}.`,
    );
  } else {
    lines.push('No lantern recorded a fault.');
  }
  if (counts.warning) {
    lines.push(
      `${fmt(counts.warning)} lanterns carried a warning, such as supply voltage below normal, or a controller reporting a failed command while its lamp worked.`,
    );
  }
  if (!isBlank(summary.heartbeat_reporting_rate_pct)) {
    lines.push(
      `Heartbeat reporting was ${pct(summary.heartbeat_reporting_rate_pct)}: ${fmt(counts.noData)} lanterns ` +
        'sent no data during the night window, so their operation could not be verified.',
    );
  }
  if (shareOf(counts.noData, total) >= 50) {
    lines.push(
      'More than half of the network did not report, so the figures for this night should be read with caution.',
    );
  }
  const onByCutoff = num(turnOn.on_time) + num(turnOn.late_on);
  if (onByCutoff || num(turnOn.never_on)) {
    lines.push(
      `${fmt(onByCutoff)} lanterns were confirmed switched on by the cut-off, ${fmt(turnOn.late_on)} of them late; ` +
        `${fmt(turnOn.never_on)} never switched on.`,
    );
  }
  return lines.join(' ');
}

function slaStatus(summary) {
  const target = summary.sla_target_pct;
  const achieved = summary.sla_performance_pct ?? summary.operation_compliance_pct;
  if (isBlank(target) || isBlank(achieved)) return null;
  const met = Number(achieved) >= Number(target);
  return {
    text: `Service level ${pct(achieved)} against a ${pct(target, 0)} target`,
    verdict: met ? 'Target met' : 'Target missed',
    color: met ? COLOR.green : COLOR.red,
  };
}

/**
 * Builds the PDF and starts the download.
 *
 * `uptimeByParliament` and `uptimeByJalan` are the page's rows (the weakest
 * streets first, as the API orders them); `historyRows` the stored nights.
 */
export async function downloadNightReportPdf({
  report = {},
  counts,
  turnOn = {},
  historyRows = [],
  uptimeByParliament = [],
  uptimeByJalan = [],
  uptimeIsReportingOnly = false,
  operationDate,
  generatedBy = null,
}) {
  const [{ jsPDF }, { autoTable }, logo] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    loadLogo(),
  ]);
  const summary = report.summary || {};
  const reportDate = report.operation_date || operationDate;
  const generatedAt = new Date();
  const windowStart = report.window?.from || report.window?.start || report.window_start;
  const windowEnd = report.window?.to || report.window?.end || report.window_end;
  const nightLabel =
    windowStart && windowEnd
      ? `${dateTimeLabel(windowStart)} to ${dateTimeLabel(windowEnd)} MYT`
      : 'Completed stored night window';

  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  doc.setProperties({
    title: `Night Operation Report ${reportDate}`,
    subject: 'Kuala Lumpur street lighting night operation',
    author: 'LightVision - Intelligent Street Light Platform',
    creator: 'LightVision',
  });

  const setText = (size, style = 'normal', color = COLOR.text) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };

  const pagesWithHeader = new Set();
  const drawHeader = () => {
    const pageNumber = doc.getCurrentPageInfo().pageNumber;
    if (pagesWithHeader.has(pageNumber)) return;
    pagesWithHeader.add(pageNumber);
    if (logo)
      doc.addImage(logo, 'JPEG', PAGE.margin, 9, 47, 47 * (LOGO_CROP.height / LOGO_CROP.width));
    else {
      setText(16, 'bold', COLOR.navy);
      doc.text('LightVision', PAGE.margin, 17);
    }
    setText(9, 'bold', COLOR.navy);
    doc.text('Daily Night Operation Report', PAGE.width - PAGE.margin, 13.5, { align: 'right' });
    setText(8.5, 'normal', COLOR.muted);
    doc.text(`Operation date ${isoDateLabel(reportDate)}`, PAGE.width - PAGE.margin, 18.5, {
      align: 'right',
    });
    doc.setDrawColor(...COLOR.blue);
    doc.setLineWidth(0.6);
    doc.line(PAGE.margin, HEADER_BOTTOM - 3, PAGE.width - PAGE.margin, HEADER_BOTTOM - 3);
  };

  const drawFooters = () => {
    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page += 1) {
      doc.setPage(page);
      doc.setDrawColor(...COLOR.rule);
      doc.setLineWidth(0.2);
      doc.line(PAGE.margin, FOOTER_TOP, PAGE.width - PAGE.margin, FOOTER_TOP);
      setText(7.5, 'normal', COLOR.muted);
      doc.text('LightVision - Intelligent Street Light Platform', PAGE.margin, FOOTER_TOP + 5);
      doc.text(`Generated ${dateTimeLabel(generatedAt)} MYT`, PAGE.width / 2, FOOTER_TOP + 5, {
        align: 'center',
      });
      doc.text(`Page ${page} of ${pages}`, PAGE.width - PAGE.margin, FOOTER_TOP + 5, {
        align: 'right',
      });
    }
  };

  let y = HEADER_BOTTOM + 6;
  const ensureSpace = (height) => {
    if (y + height <= FOOTER_TOP - 6) return;
    doc.addPage();
    drawHeader();
    y = HEADER_BOTTOM + 6;
  };

  // `reserve` keeps a title with the first part of what follows it, so a
  // heading is never left alone at the foot of a page.
  const sectionTitle = (title, note = null, reserve = 0) => {
    ensureSpace((note ? 16 : 12) + reserve);
    setText(12, 'bold', COLOR.navy);
    doc.text(title, PAGE.margin, y);
    y += 2;
    doc.setDrawColor(...COLOR.rule);
    doc.setLineWidth(0.2);
    doc.line(PAGE.margin, y, PAGE.width - PAGE.margin, y);
    y += 4.5;
    if (note) {
      setText(8.5, 'normal', COLOR.muted);
      const lines = doc.splitTextToSize(note, CONTENT_WIDTH);
      doc.text(lines, PAGE.margin, y);
      y += lines.length * 3.8 + 1.5;
    }
  };

  const ROW_MM = 5.9;
  const tableHeight = (rows) => (rows + 1) * ROW_MM + 2;

  const table = (options) => {
    autoTable(doc, {
      startY: y,
      margin: {
        left: PAGE.margin,
        right: PAGE.margin,
        top: HEADER_BOTTOM + 4,
        bottom: PAGE.height - FOOTER_TOP + 6,
      },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8.3,
        cellPadding: { top: 1.35, bottom: 1.35, left: 2.2, right: 2.2 },
        textColor: COLOR.text,
        lineColor: COLOR.rule,
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: COLOR.navy,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8,
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      // Every page a table starts or continues on gets the header, once.
      willDrawPage: () => drawHeader(),
      ...options,
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 8;
  };

  // ---- Page 1 -------------------------------------------------------------
  drawHeader();
  setText(20, 'bold', COLOR.navy);
  doc.text('Night Operation Report', PAGE.margin, y + 3);
  y += 10;
  setText(10.5, 'normal', COLOR.muted);
  doc.text('Kuala Lumpur street lighting network', PAGE.margin, y);
  y += 7;

  // Report details
  const details = [
    ['Operation date', isoDateLabel(reportDate)],
    ['Night window', nightLabel],
    ['Lanterns reviewed', fmt(counts.total)],
    ['Report source', 'Stored night review, Rule Engine V2'],
    ['Generated', `${dateTimeLabel(generatedAt)} MYT`],
    ['Generated by', generatedBy || '--'],
  ];
  const detailRows = Math.ceil(details.length / 2);
  const detailHeight = detailRows * 8.4 + 3.5;
  doc.setFillColor(...COLOR.fill);
  doc.setDrawColor(...COLOR.rule);
  doc.roundedRect(PAGE.margin, y, CONTENT_WIDTH, detailHeight, 1.5, 1.5, 'FD');
  details.forEach(([label, value], index) => {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const x = PAGE.margin + 4 + column * (CONTENT_WIDTH / 2);
    const rowY = y + 5.6 + row * 8.4;
    setText(7, 'bold', COLOR.muted);
    doc.text(label.toUpperCase(), x, rowY);
    setText(9.5, 'normal', COLOR.text);
    doc.text(doc.splitTextToSize(String(value), CONTENT_WIDTH / 2 - 8)[0], x, rowY + 4.2);
  });
  y += detailHeight + 5;

  // Service level
  const sla = slaStatus(summary);
  if (sla) {
    doc.setDrawColor(...sla.color);
    doc.setLineWidth(0.4);
    doc.roundedRect(PAGE.margin, y, CONTENT_WIDTH, 10, 1.5, 1.5, 'S');
    setText(10, 'bold', COLOR.text);
    doc.text(sla.text, PAGE.margin + 4, y + 6.5);
    const badgeWidth = doc.getTextWidth(sla.verdict) + 8;
    doc.setFillColor(...sla.color);
    doc.roundedRect(
      PAGE.width - PAGE.margin - badgeWidth - 3,
      y + 2.2,
      badgeWidth,
      5.6,
      1.2,
      1.2,
      'F',
    );
    setText(8.5, 'bold', [255, 255, 255]);
    doc.text(sla.verdict, PAGE.width - PAGE.margin - 3 - badgeWidth / 2, y + 6, {
      align: 'center',
    });
    y += 17;
  }

  // Executive summary
  sectionTitle('Executive summary');
  setText(9.5, 'normal', COLOR.text);
  const summaryLines = doc.splitTextToSize(
    executiveSummary({ counts, summary, turnOn }),
    CONTENT_WIDTH,
  );
  ensureSpace(summaryLines.length * 4.6);
  doc.text(summaryLines, PAGE.margin, y, { lineHeightFactor: 1.35 });
  y += summaryLines.length * 4.6 + 5;

  // Key figures
  sectionTitle('Key figures');
  const tiles = [
    ['Reviewed', fmt(counts.total), 'lanterns', COLOR.navy],
    ['Normal', fmt(counts.normal), fmtShare(counts.normal, counts.total), COLOR.green],
    ['Critical fault', fmt(counts.critical), fmtShare(counts.critical, counts.total), COLOR.red],
    [
      'Lantern fault',
      fmt(counts.lanternFault),
      fmtShare(counts.lanternFault, counts.total),
      COLOR.red,
    ],
    [
      'Operation compliance',
      pct(summary.operation_compliance_pct),
      'lanterns completing normally',
      COLOR.amber,
    ],
    [
      'Heartbeat reporting',
      pct(summary.heartbeat_reporting_rate_pct),
      `${fmt(summary.missing_heartbeat)} missing`,
      COLOR.blue,
    ],
    [
      uptimeIsReportingOnly ? 'Reporting availability' : 'Operational uptime',
      pct(summary.operational_uptime_pct ?? summary.uptime_pct),
      `${fmt(summary.failed_on_duration_minutes, 1)} issue minutes`,
      COLOR.green,
    ],
    [
      'Night energy',
      `${fmt(summary.total_night_kwh, 1)} kWh`,
      `${fmt(summary.missing_kwh_report)} reports missing`,
      COLOR.slate,
    ],
  ];
  const tileGap = 3;
  const tileWidth = (CONTENT_WIDTH - tileGap * 3) / 4;
  const tileHeight = 17;
  ensureSpace(tileHeight * 2 + tileGap + 4);
  tiles.forEach(([label, value, detail, accent], index) => {
    const x = PAGE.margin + (index % 4) * (tileWidth + tileGap);
    const tileY = y + Math.floor(index / 4) * (tileHeight + tileGap);
    doc.setDrawColor(...COLOR.rule);
    doc.setLineWidth(0.2);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, tileY, tileWidth, tileHeight, 1.2, 1.2, 'FD');
    doc.setFillColor(...accent);
    doc.rect(x, tileY, 1.2, tileHeight, 'F');
    setText(6.8, 'bold', COLOR.muted);
    doc.text(label.toUpperCase(), x + 3.5, tileY + 5);
    setText(12.5, 'bold', COLOR.text);
    doc.text(String(value), x + 3.5, tileY + 10.5);
    setText(7, 'normal', COLOR.muted);
    doc.text(doc.splitTextToSize(String(detail), tileWidth - 6)[0], x + 3.5, tileY + 14.6);
  });
  y += tileHeight * 2 + tileGap + 7;

  // Night outcome
  const outcomes = [
    ['Normal', counts.normal, COLOR.green],
    ['Warning', counts.warning, COLOR.amber],
    ['Critical fault (power loss)', counts.critical, COLOR.red],
    ['Supply fault', counts.supplyFault, COLOR.blue],
    ['Lantern fault', counts.lanternFault, COLOR.red],
    ['Node fault', counts.nodeFault, COLOR.amber],
    ['Sensor fault', counts.sensorFault, COLOR.amber],
    ['Day burner', counts.dayBurner, COLOR.amber],
    ['Asset event', counts.assetFault, COLOR.slate],
    ['Incomplete telemetry', counts.incompleteTelemetry, COLOR.slate],
    ['No data', counts.noData, COLOR.slate],
  ];
  sectionTitle(
    'Night outcome',
    `${nightLabel}. Each lantern is counted once, under the worst state it reached during the night.`,
    tableHeight(outcomes.length),
  );
  table({
    pageBreak: 'avoid',
    head: [['Outcome', 'Lanterns', '% of reviewed', 'Share']],
    body: outcomes.map(([label, value]) => [label, fmt(value), fmtShare(value, counts.total), '']),
    columnStyles: {
      0: { cellWidth: 62 },
      1: { halign: 'right', cellWidth: 26 },
      2: { halign: 'right', cellWidth: 28 },
    },
    didDrawCell: (data) => {
      if (data.section !== 'body' || data.column.index !== 3) return;
      const [, value, color] = outcomes[data.row.index];
      const share = Math.max(0, Math.min(100, shareOf(value, counts.total)));
      const barMax = data.cell.width - 4;
      doc.setFillColor(...COLOR.fill);
      doc.rect(data.cell.x + 2, data.cell.y + data.cell.height / 2 - 1.4, barMax, 2.8, 'F');
      if (share > 0) {
        doc.setFillColor(...color);
        doc.rect(
          data.cell.x + 2,
          data.cell.y + data.cell.height / 2 - 1.4,
          Math.max(0.6, (barMax * share) / 100),
          2.8,
          'F',
        );
      }
    },
  });

  // Switch-on
  sectionTitle(
    'Switch-on performance',
    `Classified against each lantern's expected switch-on time${turnOn.expected_on_time ? ` (${turnOn.expected_on_time}, with ${fmt(turnOn.on_time_grace_minutes)} minutes' grace)` : ''}.`,
    tableHeight(5),
  );
  table({
    pageBreak: 'avoid',
    head: [['Classification', 'Lanterns', '% of reviewed']],
    body: [
      ['On in the expected window', turnOn.on_time, turnOn.on_time_pct],
      ['Late on', turnOn.late_on, turnOn.late_on_pct],
      ['Never on by the cut-off', turnOn.never_on, turnOn.never_on_pct],
      ['Off early (before 07:00)', turnOn.early_off, turnOn.early_off_pct],
      ['No data', turnOn.no_data, turnOn.no_data_pct],
    ].map(([label, value, share]) => [label, fmt(value), pct(share)]),
    columnStyles: { 1: { halign: 'right', cellWidth: 30 }, 2: { halign: 'right', cellWidth: 30 } },
  });

  // Parliaments
  const availabilityLabel = uptimeIsReportingOnly ? 'Reporting availability' : 'Operational uptime';
  sectionTitle(
    `${availabilityLabel} by parliament`,
    uptimeIsReportingOnly
      ? 'Uptime here equals reporting availability: the stored review cannot yet tell lit time apart from reporting time.'
      : null,
    tableHeight(uptimeByParliament.length),
  );
  table({
    pageBreak: 'avoid',
    head: [
      [
        'Parliament',
        'Lanterns',
        'Reporting %',
        ...(uptimeIsReportingOnly ? [] : ['Uptime %']),
        'Lanterns with no data %',
      ],
    ],
    body: uptimeByParliament.map((row) => [
      row.name || row.parlimen || '--',
      fmt(row.total_lanterns),
      pct(row.reporting_availability_pct),
      ...(uptimeIsReportingOnly ? [] : [pct(row.operational_uptime_pct ?? row.uptime_pct)]),
      pct(row.silent_lantern_pct),
    ]),
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
  });

  // Weakest streets, in the API's order: lowest share of time lit while
  // reporting first; streets with no reports at all last.
  sectionTitle(
    `Weakest streets (${uptimeByJalan.length})`,
    'Ordered by how much of the time their lanterns were lit while reporting, lowest first. Streets with no reports at all are listed last.',
    tableHeight(4),
  );
  table({
    head: [
      ['Jalan / group', 'Parliament', 'Lanterns', 'Lit when seen %', 'Reporting %', 'No data %'],
    ],
    body: uptimeByJalan.map((row) => [
      row.name || row.group_id || '--',
      row.parlimen || '--',
      fmt(row.total_lanterns),
      pct(row.lit_uptime_pct),
      pct(row.reporting_availability_pct ?? row.operational_uptime_pct),
      pct(row.silent_lantern_pct),
    ]),
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
    },
  });

  // History
  sectionTitle('Recent nights', 'Stored night reviews, most recent first.', tableHeight(4));
  table({
    head: [
      ['Operation date', 'Reviewed', 'Normal', 'Faults', 'No data', 'Compliance %', 'Uptime %'],
    ],
    body: historyRows.map((row) => [
      isoDateLabel(row.date),
      fmt(row.total_lanterns),
      fmt(row.normal),
      fmt(row.faultTotal ?? row.fault),
      fmt(row.no_data),
      pct(row.operation_compliance_pct),
      pct(row.uptime ?? row.uptime_pct),
    ]),
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
    },
  });

  // Notes
  const notes = [
    'Night window: lanterns are reviewed from the evening switch-on to 07:00 Malaysia time (MYT). All times in this report are MYT.',
    'Normal: the lantern switched on and off as scheduled with no fault. Warning: still working, but with a condition worth checking, such as low supply voltage, or a controller that reports a failed command although its lamp did as told (node degraded).',
    'Critical fault: the lantern lost power while it was expected to be lit. Supply fault: supply voltage too high or unstable. Lantern fault: commanded on but drew no lamp load.',
    'No data: the lantern sent no heartbeat in the night window, so its operation could not be verified.',
    `Classification: ${summary.rule_version || 'Rule Engine V2'}. Full per-lantern evidence is available in the CSV and XLSX exports.`,
  ];
  setText(8.5, 'normal', COLOR.text);
  const noteLines = notes.map((note) => doc.splitTextToSize(note, CONTENT_WIDTH - 4));
  sectionTitle(
    'Notes',
    null,
    noteLines.reduce((sum, lines) => sum + lines.length * 3.9 + 2, 0),
  );
  setText(8.5, 'normal', COLOR.text);
  noteLines.forEach((lines) => {
    doc.setFillColor(...COLOR.blue);
    doc.circle(PAGE.margin + 1, y - 1, 0.6, 'F');
    doc.text(lines, PAGE.margin + 4, y);
    y += lines.length * 3.9 + 2;
  });

  drawFooters();
  const safeDate = String(reportDate || 'report').replace(/[^0-9A-Za-z-]/g, '-');
  doc.save(`LightVision-Night-Operation-Report-${safeDate}.pdf`);
}
