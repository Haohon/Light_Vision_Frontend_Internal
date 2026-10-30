/**
 * S5 Street Light Platform - Parliamentary Constituency Resolver
 * Resolves any alert, group ID, pole ID, or location string to one of the
 * 11 official Parliamentary Constituencies of the Federal Territory of Kuala Lumpur (P114 - P124).
 *
 * "Kuala Lumpur" is the Federal Territory / city name, NOT an individual parliamentary constituency.
 */

export const OFFICIAL_PARLIAMENTS = [
  {
    id: 'P114',
    code: 'P114',
    name: 'Kepong',
    prefixes: ['KP', 'KB'],
    keywords: ['KEPONG', 'JINJANG', 'MENJALARA', 'METRO PRIMA', 'TAMAN EHSAN', 'MALURI KEPONG'],
  },
  {
    id: 'P115',
    code: 'P115',
    name: 'Batu',
    prefixes: ['BT'],
    keywords: ['BATU', 'SENTUL', 'JALAN IPOH', 'KG BATU', 'KAMPUNG BATU', 'SENTUL PASAR'],
  },
  {
    id: 'P116',
    code: 'P116',
    name: 'Wangsa Maju',
    prefixes: ['WM'],
    keywords: [
      'WANGSA MAJU',
      'SETAPAK',
      'DANAU KOTA',
      'SRI RAMPAI',
      'DESA SETAPAK',
      'SEKAP',
      'WANGSA MELAWATI',
    ],
  },
  {
    id: 'P117',
    code: 'P117',
    name: 'Segambut',
    prefixes: ['SG'],
    keywords: [
      'SEGAMBUT',
      'DUTAMAS',
      'MONT KIARA',
      'SRI HARTAMAS',
      'HARTAMAS',
      'DESA PARKCITY',
      'DMR',
      'JSH',
    ],
  },
  {
    id: 'P118',
    code: 'P118',
    name: 'Setiawangsa',
    prefixes: ['SW'],
    keywords: [
      'SETIAWANGSA',
      'JELATEK',
      'KERAMAT',
      'AIR PANAS',
      'AU',
      'AU1',
      'AU2',
      'AU3',
      'AU4',
      'AU5',
    ],
  },
  {
    id: 'P119',
    code: 'P119',
    name: 'Titiwangsa',
    prefixes: ['TT', 'TW'],
    keywords: [
      'TITIWANGSA',
      'KAMPUNG BARU',
      'KG BARU',
      'CHOW KIT',
      'PEKELILING',
      'DATARAN MERDEKA',
      'JALAN TUANKU ABDUL RAHMAN',
      'TAR',
    ],
  },
  {
    id: 'P120',
    code: 'P120',
    name: 'Bukit Bintang',
    prefixes: ['BB'],
    keywords: [
      'BUKIT BINTANG',
      'BUKIT BINTANG 2',
      'JSI',
      'SULTAN ISMAIL',
      'IMBI',
      'PUDU',
      'KLCC',
      'RAJA CHULAN',
      'CEYLON',
      'BUKIT CEYLON',
      'TUN PERAK',
    ],
  },
  {
    id: 'P121',
    code: 'P121',
    name: 'Lembah Pantai',
    prefixes: ['LP', 'LBH'],
    keywords: [
      'LEMBAH PANTAI',
      'BANGSAR',
      'PANTAI DALAM',
      'KERINCHI',
      'MID VALLEY',
      'BRICKFIELDS',
      'LBHAMPG',
      'PANTAI',
      'PANTAI HILLPARK',
    ],
  },
  {
    id: 'P122',
    code: 'P122',
    name: 'Seputeh',
    prefixes: ['SP'],
    keywords: [
      'SEPUTEH',
      'RND',
      'TEST',
      'LAB',
      'R&D',
      'RND TEST GROUP',
      'OLD KLANG ROAD',
      'TAMAN DESA',
      'KUCHAI LAMA',
      'SALAK SOUTH',
      'SRI PETALING',
      'HAPPY GARDEN',
      'KUCHAI',
    ],
  },
  {
    id: 'P123',
    code: 'P123',
    name: 'Cheras',
    prefixes: ['CH'],
    keywords: [
      'CHERAS',
      'TAMAN MIDAH',
      'CONNAUGHT',
      'MALURI',
      'ALAM DAMAI',
      'PERMAISURI',
      'PNDH',
      'PANDAN',
      'TAMAN SEGAR',
      'SHAMELIN',
    ],
  },
  {
    id: 'P124',
    code: 'P124',
    name: 'Bandar Tun Razak',
    prefixes: ['BTR', 'TR'],
    keywords: [
      'BANDAR TUN RAZAK',
      'BTR',
      'SUNGAI BESI',
      'DESA PETALING',
      'TASIK SELATAN',
      'ALAM SHAH',
      'BANDAR TASIK SELATAN',
      'MINES',
    ],
  },
];

export const VALID_PARLIAMENT_NAMES = OFFICIAL_PARLIAMENTS.map((p) => p.name);

const normalizeStr = (val) =>
  String(val || '')
    .trim()
    .toUpperCase();

/**
 * Check if a name is an official parliament (and NOT a generic city/country name like "Kuala Lumpur")
 */
export function isRealParliament(name) {
  const norm = normalizeStr(name)
    .replace(/^P\.?\s*\d+\s*/i, '')
    .replace(/^PARLIMEN\s+/i, '')
    .trim();
  if (
    !norm ||
    norm === 'KUALA LUMPUR' ||
    norm === 'KL' ||
    norm === 'FEDERAL TERRITORY' ||
    norm === 'WILAYAH PERSEKUTUAN'
  ) {
    return false;
  }
  return OFFICIAL_PARLIAMENTS.some((p) => normalizeStr(p.name) === norm || p.id === norm);
}

/**
 * Resolve parliament name & parliament ID from any source data
 */
export function resolveParliament(data = {}) {
  // If data is a raw string
  if (typeof data === 'string') {
    return resolveFromString(data);
  }

  const rawCandidate =
    data.parlimen ||
    data.parliament ||
    data.parlimen_name ||
    data.parliament_name ||
    data.target?.parlimen ||
    data.target?.parliament ||
    data.zone ||
    '';

  // 1. Direct match with valid official parliament
  if (isRealParliament(rawCandidate)) {
    const norm = normalizeStr(rawCandidate)
      .replace(/^P\.?\s*\d+\s*/i, '')
      .replace(/^PARLIMEN\s+/i, '')
      .trim();
    const found = OFFICIAL_PARLIAMENTS.find((p) => normalizeStr(p.name) === norm || p.id === norm);
    if (found) {
      return { parlimen_name: found.name, parlimen_id: found.id };
    }
  }

  // 2. Extract group name, pole ID, and location strings
  const groupName =
    data.group_id ||
    data.group_name ||
    data.blackout_group ||
    data.blackoutGroupId ||
    data.blackout_group_id ||
    data.name ||
    data.target?.group_id ||
    data.target?.group_name ||
    '';

  const locationName =
    data.location ||
    data.site ||
    data.title ||
    data.scope_key ||
    data.scope_id ||
    data.pole_id ||
    data.poleId ||
    '';

  // 3. Resolve from group prefix or keywords
  const resolvedFromGroup = resolveFromString(groupName);
  if (
    resolvedFromGroup.parlimen_name !== 'Seputeh' ||
    (groupName && /RND|TEST|LAB|SP/i.test(groupName))
  ) {
    if (isRealParliament(resolvedFromGroup.parlimen_name)) {
      return resolvedFromGroup;
    }
  }

  // 4. Resolve from location / pole prefix
  const resolvedFromLocation = resolveFromString(locationName);
  if (isRealParliament(resolvedFromLocation.parlimen_name)) {
    return resolvedFromLocation;
  }

  // 5. If group was provided and has recognized prefix
  if (groupName) {
    return resolvedFromGroup;
  }

  // 6. Fallback default to Seputeh (P122) - central test facility & operations depot
  return { parlimen_name: 'Seputeh', parlimen_id: 'P122' };
}

function resolveFromString(str = '') {
  const text = normalizeStr(str);
  if (!text) {
    return { parlimen_name: 'Seputeh', parlimen_id: 'P122' };
  }

  // 1. Check exact prefix before underscore, dash, space, or slash (e.g. "SG_DMR", "SW_27A/ 2", "CH_PNDH", "KB_33B/ 4", "BT-03")
  const prefixMatch = text.match(/^([A-Z]{2,4})[_\-\s/]/);
  if (prefixMatch) {
    const prefix = prefixMatch[1];
    const match = OFFICIAL_PARLIAMENTS.find((p) => p.prefixes.includes(prefix));
    if (match) {
      return { parlimen_name: match.name, parlimen_id: match.id };
    }
  }

  // 2. Check full keywords match in text
  for (const p of OFFICIAL_PARLIAMENTS) {
    for (const kw of p.keywords) {
      if (text.includes(kw)) {
        return { parlimen_name: p.name, parlimen_id: p.id };
      }
    }
    for (const pfx of p.prefixes) {
      if (text.startsWith(pfx)) {
        return { parlimen_name: p.name, parlimen_id: p.id };
      }
    }
  }

  // 3. Check pole prefix (e.g. "P-BT-0921", "P-KP-0412", "CAB-BB-02", "P-SP-01")
  const poleMatch = text.match(/^(?:P|CAB|NODE)-([A-Z]{2,3})-/);
  if (poleMatch) {
    const code = poleMatch[1];
    const match = OFFICIAL_PARLIAMENTS.find((p) => p.prefixes.includes(code));
    if (match) {
      return { parlimen_name: match.name, parlimen_id: match.id };
    }
  }

  return { parlimen_name: 'Seputeh', parlimen_id: 'P122' };
}

/**
 * Sentinel for data the platform cannot honestly place in a constituency.
 *
 * `resolveParliament` answers "which constituency is this?" with a guess: every
 * unresolvable identifier — a null parliament tag, a lab group like
 * "RND TEST GROUP", an unrecognised group code — falls through to Seputeh. That
 * is safe for map placement, where something must be drawn somewhere, but it is
 * wrong for reporting: it silently credits one real constituency with every
 * unidentifiable fault in the estate.
 */
export const UNATTRIBUTED_PARLIAMENT = {
  parlimen_name: 'Unattributed',
  parlimen_id: 'UNKNOWN',
  attributed: false,
};

/**
 * Lab and R&D hardware, kept out of constituency reporting.
 *
 * Seputeh's keyword list intentionally absorbs RND / TEST / LAB groups so test
 * rigs still land somewhere on the map. In reporting that is actively
 * misleading: a single bench node that re-faults hundreds of times a month made
 * Seputeh read as the worst-performing seat in the estate. Test hardware gets
 * its own bucket instead of a real constituency's KPI.
 */
export const TESTBED_PARLIAMENT = {
  parlimen_name: 'Test & lab equipment',
  parlimen_id: 'TESTBED',
  attributed: false,
  testbed: true,
};

const TESTBED_PATTERN = /(^|[^A-Z])(RND|R&D|TEST|LAB|BENCH|DEMO|STAGING)([^A-Z]|$)/;

/** True when the identifier names bench/lab hardware rather than street assets. */
export const isTestbedIdentifier = (...values) =>
  values.filter(Boolean).some((value) => TESTBED_PATTERN.test(normalizeStr(value)));

/** Backend tags an unresolved episode with these instead of null. */
const UNATTRIBUTED_TAGS = new Set([
  '',
  'UNKNOWN',
  'UNKNOWN PARLIAMENT',
  'PARLIMEN UNKNOWN',
  'NULL',
  'N/A',
  '-',
]);

const isUnattributedTag = (value) => UNATTRIBUTED_TAGS.has(normalizeStr(value));

/**
 * Reporting-grade attribution: resolves a constituency only when the evidence
 * actually identifies one, and reports `attributed: false` otherwise so the
 * caller can show the gap instead of burying it in Seputeh.
 *
 * Accepts the same shapes as `resolveParliament`, plus the backend's
 * `"Parlimen <name>"` / `"Unknown parliament"` tags and trailing-zone suffixes
 * such as "Bukit Bintang 2", which belong to their parent constituency.
 */
export function attributeParliament(data = {}) {
  const source = typeof data === 'string' ? { parliament: data } : data || {};
  const tag =
    source.parlimen ||
    source.parliament ||
    source.parlimen_name ||
    source.parliament_name ||
    source.zone ||
    '';

  if (!isUnattributedTag(tag)) {
    // "Parlimen Bukit Bintang 2" and "P120 Bukit Bintang" are the same seat as
    // "Bukit Bintang"; strip the seat prefix and any trailing zone number.
    const cleaned = normalizeStr(tag)
      .replace(/^P\.?\s*\d+\s*/i, '')
      .replace(/^PARLIMEN\s+/i, '')
      .replace(/\s+\d+$/, '')
      .trim();
    const direct = OFFICIAL_PARLIAMENTS.find(
      (p) => normalizeStr(p.name) === cleaned || p.id === cleaned || p.code === cleaned,
    );
    if (direct) {
      return { parlimen_name: direct.name, parlimen_id: direct.id, attributed: true };
    }
  }

  // No usable tag: fall back to identifier evidence, but only accept a positive
  // match. `resolveFromString` returns Seputeh when it recognises nothing, so a
  // Seputeh answer is only trusted when the text really points at Seputeh.
  const candidates = [
    source.group_id,
    source.group_name,
    source.jalan_id,
    source.street_code,
    source.pole_id,
    source.location,
    source.scope_key,
  ].filter(Boolean);

  if (isTestbedIdentifier(...candidates)) {
    return { ...TESTBED_PARLIAMENT };
  }

  for (const candidate of candidates) {
    const guess = resolveFromString(candidate);
    if (guess.parlimen_id !== 'P122' || matchesSeputehExplicitly(candidate)) {
      return { ...guess, attributed: true };
    }
  }

  return { ...UNATTRIBUTED_PARLIAMENT };
}

/** True only when the text genuinely identifies Seputeh, not the fallback. */
function matchesSeputehExplicitly(text = '') {
  const seputeh = OFFICIAL_PARLIAMENTS.find((p) => p.id === 'P122');
  if (!seputeh) return false;
  const normalized = normalizeStr(text);
  if (!normalized) return false;
  if (seputeh.keywords.some((keyword) => normalized.includes(keyword))) return true;
  return seputeh.prefixes.some(
    (prefix) =>
      normalized === prefix ||
      normalized.startsWith(`${prefix}_`) ||
      normalized.startsWith(`${prefix}-`) ||
      normalized.startsWith(`${prefix} `),
  );
}

export default {
  OFFICIAL_PARLIAMENTS,
  VALID_PARLIAMENT_NAMES,
  UNATTRIBUTED_PARLIAMENT,
  TESTBED_PARLIAMENT,
  isTestbedIdentifier,
  attributeParliament,
  isRealParliament,
  resolveParliament,
};
