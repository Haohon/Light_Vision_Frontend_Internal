import { asArray } from '../../api/client';

export const ISSUE_STATUSES = [
  'open',
  'in_progress',
  'on_hold',
  'resolved',
];

const firstValue = (...values) => values.find((value) => value !== undefined && value !== null && value !== '');

export const normalizeText = (value) => String(value || '').trim().toLowerCase();

export const normalizeIssue = (raw = {}) => {
  const payload = raw.latest_payload
    || raw.payload
    || raw.metadata
    || raw.source_alert?.latest_payload
    || raw.alert?.latest_payload
    || raw.details
    || {};
  const storedActionNote = firstValue(raw.actionNote, raw.action_note, '');
  const actorMarker = String(storedActionNote).match(/^\[\[actor:([^\]]+)\]\]\s*/i);
  const issue = {
    ...raw,
    id: firstValue(raw.id, raw.ticket_id),
    issueNumber: firstValue(raw.issueNumber, raw.issue_number, raw.ticket_number),
    title: firstValue(raw.issueType, raw.issue_type, raw.title, raw.type, 'Maintenance issue'),
    issueType: firstValue(raw.issueType, raw.issue_type, raw.title, raw.type, 'Maintenance issue'),
    status: normalizeText(firstValue(raw.status, raw.issue_status, raw.state, 'open')).replace(/\s+/g, '_'),
    assetId: firstValue(raw.assetId, raw.asset_id, raw.device_id, '-'),
    lanternId: firstValue(raw.lanternId, raw.lantern_id),
    poleId: firstValue(raw.poleId, raw.pole_id),
    location: firstValue(raw.location, raw.site, '-'),
    latitude: firstValue(raw.lat, raw.latitude),
    longitude: firstValue(raw.lon, raw.longitude, raw.lng),
    actionNote: String(storedActionNote).replace(/^\[\[actor:[^\]]+\]\]\s*/i, ''),
    priority: firstValue(raw.priority, raw.priority_level, raw.severity),
    parlimen: firstValue(raw.parlimen, raw.parliament, payload.parlimen, raw.target?.parlimen),
    blackoutGroupId: firstValue(
      raw.blackoutGroupId,
      raw.blackout_group_id,
      raw.group_id,
      payload.blackout_group_id,
      payload.group_id,
      raw.target?.group_id
    ),
    assignedTo: firstValue(
      raw.assignedTo,
      raw.assigned_to,
      raw.assignee,
      raw.crew_name,
      actorMarker?.[1]
    ),
    source: firstValue(raw.source, raw.source_system, payload.source),
    createdAt: firstValue(raw.created_at, raw.createdAt, raw.opened_at),
    updatedAt: firstValue(raw.updated_at, raw.updatedAt, raw.modified_at),
  };

  // Legacy blackout reports store the group name in `location` and do not
  // expose group_id/blackout_group_id. Promote that value so the ticket can
  // still be linked to the live group on the map.
  const blackoutIdentity = normalizeText(
    `${issue.title} ${issue.issueType} ${issue.source || ''}`
  );
  const locationLooksLikeCoordinates =
    /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(String(issue.location || '').trim());
  if (
    !issue.blackoutGroupId &&
    blackoutIdentity.includes('blackout') &&
    issue.location &&
    issue.location !== '-' &&
    !locationLooksLikeCoordinates
  ) {
    issue.blackoutGroupId = issue.location;
  }

  if (isPoleLeaningMaintenanceIssue(issue)) {
    issue.priority = 'P1';
    issue.priority_code = 'P1';
    issue.priority_reason = issue.priority_reason || 'Structural Pole Leaning (Safety Critical)';
  }

  return issue;
};

export const isBlackoutMaintenanceIssue = (issue = {}) => {
  const identity = [
    issue.title,
    issue.issueType,
    issue.source,
    issue.blackoutGroupId,
    issue.event_code,
    issue.alert_key,
  ].map(normalizeText).join(' ');
  return Boolean(issue.blackoutGroupId || identity.includes('blackout'));
};

const PARLIAMENT_BY_GROUP_PREFIX = {
  BB: 'Bukit Bintang',
  BT: 'Batu',
  BTR: 'Bandar Tun Razak',
  CH: 'Cheras',
  KP: 'Kepong',
  LP: 'Lembah Pantai',
  SG: 'Segambut',
  SP: 'Seputeh',
  SW: 'Setiawangsa',
  TT: 'Titiwangsa',
  WM: 'Wangsa Maju',
};

const overviewGroupName = (row = {}) => firstValue(
  row.group_id,
  row.groupId,
  row.group,
  row.blackout_group,
  row.name
);

const overviewParliamentName = (row = {}) => firstValue(
  row.parlimen,
  row.parliament,
  row.parliament_name,
  row.zone
);

export const attachMaintenanceParliament = (issue = {}, overview = {}) => {
  if (issue.parlimen || !isBlackoutMaintenanceIssue(issue)) return issue;
  const groupName = firstValue(
    issue.blackoutGroupId,
    issue.blackoutGroup?.name,
    issue.location
  );
  const normalizedGroup = normalizeText(groupName);
  if (!normalizedGroup || normalizedGroup === '-') return issue;

  const overviewRows = [
    ...asArray(overview.zones),
    ...asArray(overview.lantern_light_points || overview.points || overview.lanterns),
  ];
  const matchedRow = overviewRows.find((row) => (
    normalizeText(overviewGroupName(row)) === normalizedGroup
    && overviewParliamentName(row)
  ));
  const prefix = String(groupName).trim().toUpperCase().split('_')[0];
  const parlimen = overviewParliamentName(matchedRow) || PARLIAMENT_BY_GROUP_PREFIX[prefix];

  return parlimen ? { ...issue, parlimen } : issue;
};

const issueTimestamp = (issue = {}) => {
  const timestamp = new Date(issue.updatedAt || issue.createdAt || 0).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
};

const GROUP_STATUS_PRIORITY = ['in_progress', 'on_hold', 'open', 'resolved', 'verified'];

/**
 * Collapse recurring blackout reports into one actionable work item per
 * parliament + Jalan/group. Other maintenance types remain individual tickets.
 */
export const groupRepeatedMaintenanceIssues = (issues = []) => {
  const groups = new Map();
  const individualIssues = [];

  issues.forEach((issue) => {
    const groupIdentity = normalizeText(
      issue.blackoutGroupId
      || issue.blackoutGroup?.name
      || issue.location
    );

    if (!isBlackoutMaintenanceIssue(issue) || !groupIdentity || groupIdentity === '-') {
      individualIssues.push({
        ...issue,
        groupedTicketIds: [issue.id].filter((id) => id !== undefined && id !== null),
        ticketCount: 1,
      });
      return;
    }

    const parliamentIdentity = normalizeText(issue.parlimen || issue.parliament || '');
    const key = `blackout:${parliamentIdentity}:${groupIdentity}`;
    const members = groups.get(key) || [];
    members.push(issue);
    groups.set(key, members);
  });

  const groupedIssues = [...groups.entries()].map(([groupKey, members]) => {
    const ordered = [...members].sort((left, right) => issueTimestamp(right) - issueTimestamp(left));
    const groupedStatus = GROUP_STATUS_PRIORITY.find((status) => (
      ordered.some((issue) => issue.status === status)
    )) || ordered[0]?.status || 'open';
    const representative = ordered.find((issue) => issue.status === groupedStatus) || ordered[0];
    const createdTimes = members
      .map((issue) => new Date(issue.createdAt || 0).getTime())
      .filter(Number.isFinite);

    return {
      ...representative,
      groupKey,
      status: groupedStatus,
      createdAt: createdTimes.length
        ? new Date(Math.min(...createdTimes)).toISOString()
        : representative.createdAt,
      updatedAt: ordered[0]?.updatedAt || ordered[0]?.createdAt || representative.updatedAt,
      groupedTicketIds: members
        .map((issue) => issue.id)
        .filter((id) => id !== undefined && id !== null),
      ticketCount: members.length,
      groupedTickets: ordered,
    };
  });

  return [...groupedIssues, ...individualIssues];
};

export const isPoleLeaningMaintenanceIssue = (issue = {}) => (
  [
    issue.title,
    issue.issueType,
    issue.event_code,
    issue.work_type,
    issue.primary_rule_id,
    issue.fault_code,
    issue.priority_reason,
  ]
    .map(normalizeText)
    .some((value) => (
      value === 't1'
      || value === 'r15'
      || value.includes('pole_leaning')
      || value.includes('pole leaning')
      || value.includes('structural_pole')
      || value.includes('structural pole')
    ))
);

export const attachStructuralEvent = (issue = {}, events = []) => {
  const issueIdentity = normalizeText(`${issue.title} ${issue.issueType}`);
  const structuralType = issueIdentity.includes('pole_leaning') || issueIdentity.includes('pole leaning')
    ? 'pole_leaning'
    : (issueIdentity.includes('vibration') ? 'vibration' : '');
  if (!structuralType) return issue;

  const issueLocation = normalizeText(issue.location);
  const candidates = events
    .filter((item) => {
      const eventIdentity = normalizeText(`${item.event_code} ${item.event_name} ${item.title}`);
      const sameType = structuralType === 'pole_leaning'
        ? (eventIdentity.includes('t1') || eventIdentity.includes('pole_leaning'))
        : (eventIdentity.includes('t4') || eventIdentity.includes('vibration'));
      const state = normalizeText(item.state || item.raw?.state);
      const alertRequired = item.alert_required ?? item.raw?.alert_required;
      return sameType && state === 'active' && alertRequired !== false;
    })
    .sort((left, right) => (
      new Date(right.createdAt || right.created_at || 0) - new Date(left.createdAt || left.created_at || 0)
    ));
  const event = candidates.find((item) => {
    const eventGroup = normalizeText(item.group_id || item.target?.group_id || item.raw?.group_id);
    return issueLocation && eventGroup
      && (issueLocation.includes(eventGroup) || eventGroup.includes(issueLocation));
  }) || candidates[0];

  if (!event) return issue;
  const occurredAt = event.createdAt || event.created_at;
  const vibration = event.vibration_rms_mg ?? event.payload?.vibration_rms_mg;
  const generatedNote = [
    `Active ${event.event_code || structuralType} ${event.event_name || structuralType} detected`,
    occurredAt ? formatIssueDate(occurredAt) : '',
    vibration != null ? `vibration RMS ${vibration} mg` : '',
  ].filter(Boolean).join(' · ');

  return {
    ...issue,
    structuralEvent: event,
    actionNote: issue.actionNote || `${generatedNote}.`,
    priority: structuralType === 'pole_leaning' ? 'P1' : issue.priority,
  };
};

export const attachLiveLanternPosition = (issue = {}, overview = {}) => {
  const identity = normalizeText(issue.lanternId || issue.assetId)
    .replace(/[^a-z0-9]/g, '');
  if (!identity || identity === 'null') return issue;

  const lantern = asArray(overview.lantern_light_points || overview.points || overview.lanterns)
    .find((point) => [
      point.lantern_id,
      point.lanternId,
      point.node_id,
      point.eui64,
      point.device_eui64,
    ].some((value) => normalizeText(value).replace(/[^a-z0-9]/g, '') === identity));
  if (!lantern) return issue;

  const latitude = Number(
    lantern.display_lat ?? lantern.location_lat ?? lantern.latitude ?? lantern.lat
  );
  const longitude = Number(
    lantern.display_lon
      ?? lantern.location_lon
      ?? lantern.location_lng
      ?? lantern.longitude
      ?? lantern.lng
      ?? lantern.lon
  );
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return issue;

  return {
    ...issue,
    inventoryLatitude: issue.latitude,
    inventoryLongitude: issue.longitude,
    latitude,
    longitude,
    eui64: lantern.eui64 || lantern.device_eui64,
    nodeId: lantern.node_id,
    liveLantern: lantern,
    usesLivePosition: true,
  };
};

export const attachBlackoutGroup = (issue = {}, parliaments = []) => {
  if (!isBlackoutMaintenanceIssue(issue)) return issue;

  const issueGroup = normalizeText(issue.blackoutGroupId || (issue.assetId !== '-' ? issue.assetId : ''));
  const issueParliament = normalizeText(
    issue.parlimen || (!issueGroup ? issue.location : '')
  );
  let fallback = null;

  for (const parliament of parliaments) {
    for (const group of parliament.groups || []) {
      const sameParliament = !issueParliament
        || normalizeText(parliament.name).includes(issueParliament)
        || issueParliament.includes(normalizeText(parliament.name));
      const sameGroup = issueGroup
        ? normalizeText(group.name) === issueGroup
        : normalizeText(issue.title).includes(normalizeText(group.name));

      if (sameGroup && sameParliament) {
        const zoneLabel = group.jalan && normalizeText(group.jalan) !== normalizeText(group.name)
          ? `${group.jalan} (${group.name})`
          : group.name;
        return {
          ...issue,
          title: `Blackout Zone - ${zoneLabel}`,
          blackoutGroup: group,
          blackoutGroupId: group.name,
          parlimen: parliament.name,
          priority: 'P1',
        };
      }
      if (sameGroup) fallback = { parliament, group };
    }
  }

  if (!fallback) return issue;
  const zoneLabel = fallback.group.jalan
    && normalizeText(fallback.group.jalan) !== normalizeText(fallback.group.name)
    ? `${fallback.group.jalan} (${fallback.group.name})`
    : fallback.group.name;
  return {
    ...issue,
    title: `Blackout Zone - ${zoneLabel}`,
    blackoutGroup: fallback.group,
    blackoutGroupId: fallback.group.name,
    parlimen: issue.parlimen || fallback.parliament.name,
    priority: 'P1',
  };
};

export const normalizeIssueList = (payload) => (
  asArray(payload?.issues || payload?.maintenance_issues || payload).map(normalizeIssue)
);

export const formatIssueStatus = (status) => {
  const labels = {
    open: 'To-do',
    in_progress: 'In Progress',
    on_hold: 'On Hold',
    resolved: 'Resolved',
    verified: 'Verified',
  };
  return labels[status] || String(status || 'open').replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
};

export const formatIssueDate = (value) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};
