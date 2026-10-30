/*
 * A lantern's identity and grouping: the ids it can be matched by, its pole and
 * arm, and the street/group names it belongs to.
 *
 * Moved out of MapView.jsx unchanged.
 */
import { canonicalizeParliamentName } from './mapConstants.js';
import { firstPresent, normalizeIdentifier } from './recordFields.js';

export const normalizeGroupName = (value = '') =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ');

const getPhysicalAsset = (lantern = {}) =>
  lantern.physical_asset ||
  lantern.physicalAsset ||
  lantern.asset ||
  lantern.asset_details ||
  lantern.physicalAssetDetails ||
  lantern.physical_asset_details ||
  lantern.details?.physical_asset ||
  lantern.details?.physicalAsset ||
  lantern.live?.physical_asset ||
  {};

export const getPoleId = (lantern = {}) =>
  normalizeIdentifier(
    firstPresent(
      lantern.pole_id,
      lantern.poleId,
      lantern.poleID,
      typeof lantern.pole === 'string' || typeof lantern.pole === 'number'
        ? lantern.pole
        : undefined,
      lantern.pole_code,
      lantern.poleCode,
      lantern.pole?.id,
      lantern.pole?.pole_id,
      lantern.pole?.poleId,
      lantern.details?.pole_id,
      lantern.details?.poleId,
      lantern.live?.pole_id,
      lantern.live?.poleId,
      getPhysicalAsset(lantern).pole_id,
      getPhysicalAsset(lantern).poleId,
      getPhysicalAsset(lantern).poleID,
      typeof getPhysicalAsset(lantern).pole === 'string' ||
        typeof getPhysicalAsset(lantern).pole === 'number'
        ? getPhysicalAsset(lantern).pole
        : undefined,
      getPhysicalAsset(lantern).pole_code,
      getPhysicalAsset(lantern).poleCode,
    ),
  );

export const getArmSlot = (lantern = {}) => {
  const value = firstPresent(
    lantern.arm_slot,
    lantern.armSlot,
    lantern.arm_slot_id,
    lantern.armSlotId,
    lantern.arm_number,
    lantern.armNumber,
    lantern.arm,
    lantern.slot,
    lantern.pole?.arm_slot,
    lantern.pole?.armSlot,
    lantern.details?.arm_slot,
    lantern.details?.armSlot,
    lantern.live?.arm_slot,
    lantern.live?.armSlot,
    getPhysicalAsset(lantern).arm_slot,
    getPhysicalAsset(lantern).armSlot,
    getPhysicalAsset(lantern).arm_slot_id,
    getPhysicalAsset(lantern).armSlotId,
  );
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(String(value).match(/\d+/)?.[0] ?? value);
  return Number.isFinite(numeric) ? numeric : null;
};

export const getNodeZone = (device) => {
  const raw = device?.parliament || device?.parlimen || device?.region || device?.zone;
  return raw ? canonicalizeParliamentName(raw) : device?.group_id || 'Unassigned';
};

export const getLanternDisplayId = (device) =>
  device?.lantern_id ||
  device?.lanternId ||
  device?.node_id ||
  device?.eui64 ||
  device?.id ||
  'Unknown lantern';

const lanternIdentityKeysCache = new WeakMap();

const lanternIdentitySetCache = new WeakMap();

const deviceGroupNamesCache = new WeakMap();

const normalizedDeviceGroupNamesCache = new WeakMap();

const selmosDeviceCache = new WeakMap();

const groupTargetNormalizationCache = new globalThis.Map();

export const getLanternIdentityKeys = (device = {}) => {
  const canCache = device && typeof device === 'object';
  if (canCache && lanternIdentityKeysCache.has(device)) {
    return lanternIdentityKeysCache.get(device);
  }
  const keys = [
    device.lantern_id,
    device.lanternId,
    device.node_id,
    device.eui64,
    device.device_eui64,
    device.id,
  ]
    .map(normalizeIdentifier)
    .filter(Boolean);
  if (canCache) lanternIdentityKeysCache.set(device, keys);
  return keys;
};

const getLanternIdentitySet = (device = {}) => {
  const canCache = device && typeof device === 'object';
  if (canCache && lanternIdentitySetCache.has(device)) {
    return lanternIdentitySetCache.get(device);
  }
  const identities = new Set(getLanternIdentityKeys(device));
  if (canCache) lanternIdentitySetCache.set(device, identities);
  return identities;
};

export const isSameLantern = (a, b) => {
  const aKeys = getLanternIdentitySet(a);
  return getLanternIdentityKeys(b).some((key) => aKeys.has(key));
};

export const getLanternLiveStatusSignature = (device = {}) =>
  [
    device.last_seen,
    device.last_seen_at,
    device.ts_ms,
    device.controller_status,
    device.availability_status,
    device.current_state,
    device.status,
    device.lamp_state,
    device.health_status,
    device.fault_code,
    device.fault_domain,
    device.classification_authority,
    device.rule_id,
    device.active_rule_id,
    device.candidate_rule_id,
    device.lifecycle_status,
    device.rule_version,
    device.priority,
    device.lantern_fault_code,
    device.lantern_fault_status,
    device.brightness,
    device.pwr ?? device.power,
  ]
    .map((value) => String(value ?? ''))
    .join('|');

export const getGroupName = (device) =>
  device?.group_id ||
  device?.zone_name ||
  device?.road_name ||
  device?.road ||
  device?.street ||
  device?.street_name ||
  device?.group_name ||
  device?.jalan_name ||
  device?.jalan ||
  device?.location_name ||
  device?.site_name ||
  'Unassigned group';

const getDeviceGroupNames = (device = {}) => {
  const canCache = device && typeof device === 'object';
  if (canCache && deviceGroupNamesCache.has(device)) {
    return deviceGroupNamesCache.get(device);
  }
  const names = [
    device.blackout_group_id,
    // The blackout group from unexpected power cuts (blackoutClusters.js):
    // selecting that group's row selects exactly these lanterns.
    device.blackout_cluster_id,
    device.group_id,
    device.zone_name,
    device.zone,
    device.road_name,
    device.road,
    device.street,
    device.street_name,
    device.group_name,
    device.jalan_name,
    device.jalan,
    device.location_name,
    device.site_name,
  ]
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map((value) => String(value).trim());
  if (canCache) deviceGroupNamesCache.set(device, names);
  return names;
};

export const normalizeMatchName = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

export const getNormalizedDeviceGroupNames = (device = {}) => {
  const canCache = device && typeof device === 'object';
  if (canCache && normalizedDeviceGroupNamesCache.has(device)) {
    return normalizedDeviceGroupNamesCache.get(device);
  }
  const names = getDeviceGroupNames(device).map(normalizeMatchName).filter(Boolean);
  if (canCache) normalizedDeviceGroupNamesCache.set(device, names);
  return names;
};

const normalizeGroupTarget = (value) => {
  const cacheKey = String(value || '');
  if (groupTargetNormalizationCache.has(cacheKey)) {
    return groupTargetNormalizationCache.get(cacheKey);
  }
  const normalized = normalizeMatchName(cacheKey);
  if (groupTargetNormalizationCache.size >= 512) {
    groupTargetNormalizationCache.clear();
  }
  groupTargetNormalizationCache.set(cacheKey, normalized);
  return normalized;
};

export const isDeviceInGroup = (device, groupName) => {
  const target = normalizeGroupTarget(groupName);
  if (!target) return false;
  return getNormalizedDeviceGroupNames(device).includes(target);
};

export const getDeviceGroupId = (device) =>
  device?.group_id ||
  device?.zone_name ||
  device?.jalan ||
  device?.road_name ||
  device?.road ||
  device?.group_name ||
  device?.blackout_group_id ||
  '';

export const isSelmosDevice = (device = {}) => {
  const canCache = device && typeof device === 'object';
  if (canCache && selmosDeviceCache.has(device)) return selmosDeviceCache.get(device);
  const result =
    device?.is_selmos === true ||
    [
      device?.node_class,
      device?.source,
      device?.data_source,
      device?.source_system,
      device?.provider,
      device?.integration,
    ].some((value) => normalizeMatchName(value).includes('selmos'));
  if (canCache) selmosDeviceCache.set(device, result);
  return result;
};
