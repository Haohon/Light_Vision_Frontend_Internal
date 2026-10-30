import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

// drawerTelemetry imports its neighbours without an extension, as Vite allows;
// let Node try '.js' the same way.
register(
  `data:text/javascript,${encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && /^\\.\\.?\\//.test(specifier) && !/\\.[cm]?jsx?$/.test(specifier)) return next(specifier + '.js', context);
    throw error;
  }
}`)}`,
);

/*
 * The Historical drawer's Telemetry tab listed the map record itself (label,
 * display_color, historical_index... 63 fields) where the live tab lists the
 * lantern's heartbeat in the 22 documented fields (30 Oct). It now shows the
 * newest heartbeat by the end of the reviewed window, in the live tab's shape.
 */
const {
  canonicalHistoryRowToTelemetry,
  historicalTelemetryReading,
  KAFKA_HEARTBEAT_SOURCE,
  selectDocumentedSelmosTelemetry,
} = await import('../src/components/map/lanternDrawer/drawerTelemetry.js');

const at = (clock) => `2026-10-28T${clock}:00.000Z`;
const kafka = (clock, extra = {}) => ({
  timestamp: at(clock),
  received_at: at(clock),
  source: KAFKA_HEARTBEAT_SOURCE,
  vrms: 244.3,
  irms: 0.021,
  power_w: 4.9,
  lamp_ctrl: 1,
  ...extra,
});
const selmos = (clock) => ({ timestamp: at(clock), source: 'SELMOS', vrms: 240, power_w: 30 });
const endOf = (clock) => Date.parse(at(clock));

test('the newest reading by the end of the reviewed window, never a later one', () => {
  const rows = [kafka('18:30'), kafka('17:36'), kafka('16:50')];
  assert.equal(historicalTelemetryReading(rows, endOf('17:59')).row.timestamp, at('17:36'));
  assert.equal(historicalTelemetryReading(rows, endOf('18:59')).row.timestamp, at('18:30'));
  assert.equal(historicalTelemetryReading(rows, endOf('16:00')), null);
});

test('the gateway feed wins over a newer SELMOS copy, as on the live tab', () => {
  const rows = [selmos('17:50'), kafka('17:36')];
  assert.equal(historicalTelemetryReading(rows, endOf('17:59')).row.source, KAFKA_HEARTBEAT_SOURCE);
  assert.equal(historicalTelemetryReading([selmos('17:50')], endOf('17:59')).row.source, 'SELMOS');
});

test('timed by arrival, as the live reading is', () => {
  const late = kafka('17:40', { received_at: at('18:05') });
  assert.equal(historicalTelemetryReading([late], endOf('17:59')), null);
});

test('the tab lists exactly the live tab’s 22 documented fields', () => {
  const { row } = historicalTelemetryReading([kafka('17:36')], endOf('17:59'));
  const fields = selectDocumentedSelmosTelemetry(
    canonicalHistoryRowToTelemetry(row, { node_id: '9710' }),
  );
  assert.equal(Object.keys(fields).length, 22);
  assert.equal(fields.vrms, 244.3);
  assert.equal(fields.pwr, 4.9);
  assert.equal(fields.node_id, '9710');
  ['label', 'display_color', 'historical_index', 'telemetry_fresh', 'source'].forEach((field) =>
    assert.equal(field in fields, false, field),
  );
});
