# Fault Classification Implementation Plan

Source of truth: `Lantern Faulty Classification - Backend and Frontend Implementation Guide`, Main Reference, 30 June 2026.

## Core Decision

The backend owns classification. The frontend and live map must display backend-computed fields instead of re-running fault logic from `ack_code`, raw power, or lamp text.

Required backend output fields:

```text
health_status
fault_code
fault_domain
severity
lantern_faulty
confirmed
reason
expected_power_w
load_ratio
effective_command
brightness_percent
ack_code_raw
ack_code_label
```

`lantern_faulty=true` only means confirmed lantern/load/driver fault. It must not be used for supply, node/controller, sensor, meter, communication, blackout, or day-burning states.

## Current Backend Gap

The staging backend already has:

- `s5-api/src/services/lanternFaultClassifier.js`
- `s5-api/src/services/lanternFaultService.js`
- `lantern_fault_states`
- `latest_heartbeats.lantern_fault_*`

But the current classifier is still based on older LF codes:

- `LF-02 Day-Burning / Failed OFF` is treated as a lantern fault candidate.
- `LF-03 Dimming Fault` and `LF-04 Low PF / Driver` are active immediately, but the new guide moves these into Phase 2 unless baseline/trend data exists.
- E2/power-cut is handled by separate power-loss logic, but the lantern classifier does not make E2 a high-priority blocking supply result.
- The API exposes `lantern_fault`, `lantern_status`, and `lantern_fault_code`, but not the new `health_status`, `fault_domain`, `severity`, `lantern_faulty`, `expected_power_w`, or `load_ratio` contract.

## Backend Changes

### 1. Parser and Normalization

Update `s5-api/src/services/mqttHandler.js`.

- Enforce compact heartbeat payload as exactly 14 pipe-delimited fields.
- If field count is not 14, store raw payload and mark parse status as `DATA_INCOMPLETE` or `PARSE_ERROR`.
- Keep raw `brightness` as `brightness_raw`.
- Add normalized `brightness_percent = clamp(round((brightness_raw * 100 / 255) / 10) * 10, 0, 100)`.
- Store `dc5v`, `vrms`, `irms`, `power_w`, `pf`, `zcd`, `ac_present`, `gps_time_valid`, `ack_code_raw`, and `ack_code_label`.
- Map ack raw values:
  - `0x20` -> `H1`
  - `0x21` -> `H2`
  - `0x30` -> `E1`
  - `0x31` -> `E2`
  - `0x32` -> `E3`
  - `0x33` -> `E4`
  - `0x40` -> `H3`
  - `0x41` -> `H4`

Important correction: current parser accepts `parts.length < 13`; it should require exactly 14 for the documented format.

### 2. Storage Migration

Add or extend tables to match the guide.

Minimum new/changed fields on latest state:

```text
health_status
fault_code
fault_domain
severity
lantern_faulty
confirmed
reason
expected_power_w
load_ratio
brightness_raw
brightness_percent
effective_command
ack_code_raw
ack_code_label
dc5v
zcd
ac_present
parse_status
```

Recommended tables:

- `lantern_heartbeat_raw`: raw payload audit and parse status.
- `lantern_heartbeat`: normalized engineering values.
- `lantern_profile`: rated power/current and thresholds per node/model.
- `lantern_fault_state`: current active health state.
- `lantern_fault_event`: confirmed fault and clear history.

The current `lantern_fault_states` can be migrated instead of replaced, but it needs the new health/domain/severity fields.

### 3. Profile Thresholds

Extend profile lookup in `lanternFaultService.js`.

Each node/model needs:

```text
rated_power_w
rated_current_a
voltage_lower_limit_v
voltage_upper_limit_v
zero_current_threshold_a
zero_power_threshold_w
standby_power_threshold_w
overcurrent_multiplier
overpower_multiplier
low_pf_threshold
confirm_count
clear_count
stale_timeout_sec
```

Default values can be seeded, but classification should read from profile/model first.

### 4. New Rule Engine

Replace `classifyLanternFault` with a fixed-priority classifier matching the main reference.

Priority order:

| Priority | Fault code | Health | Domain | Lantern faulty |
| --- | --- | --- | --- | --- |
| 1 | `HEARTBEAT_STALE` / `NODE_OFFLINE` | `UNKNOWN` | `communication` | false |
| 2 | `SUPPLY_POWER_CUT` | `SUPPLY_FAULT` | `supply` | false |
| 3 | `DATA_INCOMPLETE` / `METER_INVALID` | `UNKNOWN` | `meter` | false |
| 4 | `VOLTAGE_SENSOR_INCONSISTENT` | `SENSOR_FAULT` | `sensor` | false |
| 5 | `SUPPLY_UNDERVOLTAGE` / `SUPPLY_OVERVOLTAGE` | `SUPPLY_FAULT` | `supply` | false |
| 6 | `OVERCURRENT` / `OVERPOWER` | `CRITICAL` | `lantern_or_circuit` | true after confirmation |
| 7 | `CONTROL_OFF_MISMATCH` / `DAY_BURNING_OBSERVED` | `NODE_FAULT` | `node_controller` or `circuit` | false |
| 8 | `OPEN_CIRCUIT` / `NO_LOAD_WHILE_ON` | `FAULTY` | `lantern_or_controller` | true only with ON command evidence |
| 9 | `UNDERCURRENT` | `FAULTY` | `lantern` or `driver` | true |
| 10 | `NORMAL` / `NORMAL_STANDBY` | `NORMAL` | null | false |

Rules to remove from MVP fault confirmation:

- Current `LF-03` dimming fault should move to Phase 2 `DRIVER_MISMATCH`.
- Current `LF-04` low PF should move to Phase 2 `LOW_POWER_FACTOR`.
- Current `LF-02` should become `NODE_FAULT` / `CONTROL_OFF_MISMATCH`, not `lantern_faulty`.

### 5. Debounce and Clear Logic

Keep the current lifecycle idea from `nextFaultLifecycle`, but update it to work with `fault_code + health_status + fault_domain`.

Defaults:

- Major confirmation: 3 consecutive matching heartbeats.
- Critical confirmation: 1 to 2 heartbeats, configurable.
- Clear: 5 consecutive normal heartbeats.
- Stale/incomplete telemetry should not clear an already active confirmed fault unless product policy says so.

### 6. API Contract

Extend `/api/devices/latest-heartbeats` or add the guide endpoints:

- `GET /api/lanterns/health`
- `GET /api/lanterns/:node_id/health`
- `GET /api/lanterns/:node_id/fault-events`
- `GET /api/lanterns/fault-summary`
- `GET|POST|PATCH /api/lantern-profiles`
- `POST /api/fault-rules/replay`

For compatibility, keep old fields temporarily:

```text
lantern_fault = lantern_faulty ? 1 : 0
lantern_status = health_status
lantern_fault_code = fault_code
lantern_fault_reason = reason
```

## Frontend Changes

### 1. Stop Frontend Fault Classification

Update `src/utils/lanternStatus.js`.

The frontend may still determine display freshness for UI fallback, but it should prefer backend fields:

```text
health_status
fault_code
fault_domain
severity
lantern_faulty
reason
brightness_percent
effective_command
expected_power_w
load_ratio
```

Do not classify `E2` as `FAULT` in frontend logic. Display it as `SUPPLY_FAULT`.

Do not classify `E3`/`E4` directly as lantern fault. Show ack label as evidence/context and let backend health fields decide.

### 2. Tables and Drawers

Add columns or fields:

- Brightness
- Effective Command
- Expected Power
- Load Ratio
- Health
- Fault Code
- Domain
- Severity
- Lantern Faulty
- Reason

### 3. Filters

Add filters for:

- `health_status`
- `fault_code`
- `fault_domain`
- `severity`
- `lantern_faulty=true`

Keep stale/offline separate from faulty lanterns.

## Live Map Visibility

The live map should show operational and actionable states, but it must visually separate lantern faults from non-lantern faults.

### Show on Live Map

These should appear as visible map states/layers because operators need to see them spatially:

| Health/status | Map treatment | Reason |
| --- | --- | --- |
| `CRITICAL` | Highest priority red/dark red marker and issue cluster | Severe overcurrent/overpower needs immediate attention. |
| `FAULTY` with `lantern_faulty=true` | Red marker and fault cluster | Confirmed lantern/load/driver maintenance issue. |
| `SUPPLY_FAULT` | Blue or purple marker/layer, separate from lantern faults | Power cut/voltage issue is operationally important but not a lantern replacement fault. |
| `NODE_FAULT` | Orange marker/layer | Day-burning/control mismatch/relay/schedule issue needs controller/circuit investigation. |
| `SENSOR_FAULT` | Amber or grey marker/layer | Measurement inconsistency needs diagnostics, not lantern replacement. |
| `UNKNOWN` / stale / offline | Grey marker/layer | Communication or missing data should be visible but not counted as faulty lantern. |
| `NORMAL` and live ON/DIM/OFF | Normal live marker state | Keep current live map behavior for live operation. |

### Do Not Show as Lantern Fault on Live Map

These must not enter the red lantern-fault layer or `lantern_faulty=true` count:

| Condition | Correct display |
| --- | --- |
| `E2` / `SUPPLY_POWER_CUT` | Supply fault layer only. |
| `SUPPLY_UNDERVOLTAGE` / `SUPPLY_OVERVOLTAGE` | Supply fault layer only. |
| `CONTROL_OFF_MISMATCH` / `DAY_BURNING_OBSERVED` | Node/controller or circuit layer only. |
| `VOLTAGE_SENSOR_INCONSISTENT` | Sensor fault layer only. |
| `DATA_INCOMPLETE` / `METER_INVALID` | Unknown/meter diagnostic state. |
| `HEARTBEAT_STALE` / `NODE_OFFLINE` | Offline/unknown state. |
| `E3` node-reported fault by itself | Context only unless backend rule confirms a fault. |
| `E4` manual override | Context only; should suppress false schedule mismatch if load follows manual command. |
| Group blackout | Group/area overlay; do not assign individual lantern fault to every member. |
| Phase 2 low PF / dim mismatch / erratic load | `SUSPECT` or diagnostic watchlist only until baseline/trend rules are enabled. |

### Map Layer Proposal

Replace the current broad `FAULT`, `POWER_LOSS`, `BLACKOUT` issue treatment with:

```text
critical
lantern_fault
supply_fault
node_fault
sensor_fault
unknown_offline
blackout_area
normal_live
```

`lantern_fault` should use only `lantern_faulty=true`.

## QA Tests to Implement First

Use replay/unit tests before touching map behavior:

- E2, zero voltage/current/power -> `SUPPLY_FAULT`, `lantern_faulty=false`.
- OFF command with active load -> `NODE_FAULT`, `lantern_faulty=false`.
- ON command, normal voltage, zero current/power for 3 heartbeats -> `FAULTY`, `lantern_faulty=true`.
- ON command, expected 180 W, measured 90 W -> `UNDERCURRENT`, `lantern_faulty=true`.
- Overpower 260 W on 180 W profile -> `CRITICAL`, `lantern_faulty=true`.
- ZCD/AC present, Vrms near zero, DC5V healthy -> `SENSOR_FAULT`, `lantern_faulty=false`.
- Missing required normalized field -> `UNKNOWN`, `lantern_faulty=false`.
- Confirmed fault clears only after 5 normal heartbeats.

## Recommended Work Order

1. Add backend tests for the new rule table.
2. Migrate classifier output shape and lifecycle state.
3. Add storage fields/migrations for normalized heartbeat and health fields.
4. Update MQTT parser normalization and ack-code mapping.
5. Update latest heartbeat API to expose the new contract while keeping old compatibility fields.
6. Update frontend status uti/lities to prefer backend `health_status`.
7. Update live map layers and cluster counts so only `lantern_faulty=true` contributes to lantern fault.
8. Add table/detail filters and operator text.
9. Add replay endpoint for QA.
10. Retire or alias old `LF-*` display labels after operators approve the new wording.
