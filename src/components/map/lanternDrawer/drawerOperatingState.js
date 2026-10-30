/*
 * The words the lantern drawer uses for a stored operating state and a fault's freshness.
 *
 * Moved verbatim out of LanternDetailsDrawer.jsx.
 */

/*
 * The stored operating state in a sentence (lanternStateService), or null for
 * a point without one. Inferred states say they wait for a heartbeat.
 */
// lanternStateService: a switch-on is ON only from a heartbeat in the hour
// before it (SWITCH_ON_EVIDENCE_MS), and a timetable ON no heartbeat has
// confirmed within SWITCH_ON_CONFIRM_MS of the switch-on is shown OFF.
const SWITCH_ON_EVIDENCE_MS = 60 * 60 * 1000;
const SWITCH_ON_CONFIRM_MS = 30 * 60 * 1000;
const clockTime = (ms) =>
  new Date(ms).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kuala_Lumpur',
  });

// Node Fault Matrix 7/8 (user, 19 Oct): its lighting cannot be verified.
// Judged as UNKNOWN; shown Unverified. The packed map payload carries the
// flag, a full point carries display_state.
// The same lantern without its open field report: how the rule engine sees
// it, for the card's health and incident while it is out of service.
const withoutFieldReport = (node = {}) => ({
  ...node,
  field_report_id: null,
  field_report_type: null,
  field_report_review_due: false,
  field_report_hidden: false,
  operating_state: node.lifecycle_operating_state ?? null,
  __mapLastKnownState: undefined,
});

const isLightingUnverified = (node = {}) =>
  node?.lighting_unverified === true ||
  String(node?.display_state || '').toUpperCase() === 'UNVERIFIED';

const describeStoredOperatingState = (node = {}, formatTime = (value) => String(value)) => {
  const operating = String(node?.operating_state || '').toUpperCase();
  if (!['ON', 'OFF', 'UNKNOWN'].includes(operating)) return null;
  const at = (value) => (value ? formatTime(value) : 'an unknown time');
  const sinceMs = Date.parse(node.state_since || '');
  const faulty = String(node.health_state || '').toUpperCase() === 'FAULTY';
  const inferred = node.state_source === 'schedule' && node.state_confirmed === false;
  const reason = String(node.state_reason || '');
  // Node Fault Matrix 7/8 (user, 19 Oct): told to light, at mains, but its
  // current sensor reads nothing and has not read a lit lamp for a week, so
  // whether it is lit cannot be checked. Judged as UNKNOWN, shown Unverified.
  if (operating === 'UNKNOWN' && isLightingUnverified(node)) {
    return {
      inferred: false,
      text: 'UNVERIFIED: switched on and on mains, but its current sensor reads nothing and has not seen the lamp lit for 7 days, so whether it is lit cannot be checked. The node needs replacing.',
    };
  }
  // UNKNOWN is otherwise only a lantern with no valid heartbeat for 48 hours
  // (user rule 2026-10-16); every other case is ON or OFF.
  if (operating === 'UNKNOWN') {
    return {
      inferred: false,
      text: `UNKNOWN: no valid heartbeat for 48 hours${node.health_validated_at ? ` (last ${at(node.health_validated_at)})` : ''}, so whether it is on is not known.`,
    };
  }
  if (inferred) {
    const kept = faulty ? ' Its fault is kept open.' : '';
    if (reason === 'cycle_start' || reason === 'cycle_start_faulty') {
      const deadline = Number.isFinite(sinceMs)
        ? ` If no heartbeat arrives by ${clockTime(sinceMs + SWITCH_ON_CONFIRM_MS)} it is shown OFF.`
        : '';
      return {
        inferred,
        text: `ON from its switch-on at ${at(node.state_since)}, from its heartbeat at ${at(node.health_validated_at)}${faulty ? ', which was faulty' : ''}. Not yet confirmed by a heartbeat since.${deadline}`,
      };
    }
    if (reason === 'cycle_start_last_state') {
      // User rule 2026-10-16: no heartbeat 18:00-19:00, so the state it ended
      // last night's cycle in, until 19:30. Written before 30 Oct only.
      const window = Number.isFinite(sinceMs)
        ? ` between ${clockTime(sinceMs - SWITCH_ON_EVIDENCE_MS)} and ${clockTime(sinceMs)}`
        : ' in the hour before it';
      const deadline = Number.isFinite(sinceMs)
        ? ` If no heartbeat arrives by ${clockTime(sinceMs + SWITCH_ON_CONFIRM_MS)} it is shown OFF.`
        : '';
      return {
        inferred,
        text: `ON from its switch-on at ${at(node.state_since)}, as it ended last night's cycle: no heartbeat${window} (last valid heartbeat ${at(node.health_validated_at)}). Not yet confirmed.${deadline}${kept}`,
      };
    }
    if (reason === 'switch_on_not_confirmed' && Number.isFinite(sinceMs)) {
      return {
        inferred,
        text: `OFF since ${clockTime(sinceMs)}: it was set ON at its switch-on (${clockTime(sinceMs - SWITCH_ON_CONFIRM_MS)}), but no heartbeat confirmed it within 30 minutes (last valid heartbeat ${at(node.health_validated_at)}). Its next heartbeat will set it.${kept}`,
      };
    }
    if (reason === 'cycle_start_not_lighting') {
      // User, 22 Oct: a lamp with an open "not lighting" fault is not assumed
      // lit at its switch-on.
      return {
        inferred,
        text: `OFF at its switch-on (${at(node.state_since)}): its lamp was not lighting when last checked and the fault is still open. A reading showing it lit will set it ON.`,
      };
    }
    if (reason === 'cycle_start_power_loss') {
      // User, 28 Oct: power loss is never ON.
      return {
        inferred,
        text: `OFF at its switch-on (${at(node.state_since)}): its power loss is still open. A reading with the supply back will set it.`,
      };
    }
    if (reason === 'cycle_start_no_recent_reading') {
      // User rule 2026-10-30: no heartbeat in the hour before its switch-on,
      // so OFF until its first heartbeat of the cycle, however last night's
      // cycle ended.
      const window = Number.isFinite(sinceMs)
        ? ` between ${clockTime(sinceMs - SWITCH_ON_EVIDENCE_MS)} and ${clockTime(sinceMs)}`
        : ' in the hour before it';
      return {
        inferred,
        text: `OFF at its switch-on (${at(node.state_since)}): no heartbeat${window} (last valid heartbeat ${at(node.health_validated_at)}). Its first heartbeat will set it.${kept}`,
      };
    }
    if (reason === 'day_on_not_reconfirmed') {
      return {
        inferred,
        text: `Shown OFF from ${at(node.state_since)}: it was last seen lit after its switch-off and no reading has confirmed it since.${kept}`,
      };
    }
    return {
      inferred,
      text: `Switched OFF at ${at(node.state_since)} by its timetable. Not yet confirmed by a heartbeat.${kept}`,
    };
  }
  // User rule, 22 Oct: ON is the lantern switched on; an open fault overrides
  // the command -- not operating is OFF, will not switch off is ON.
  if (reason.endsWith('not_operating_fault')) {
    return {
      inferred: false,
      text: `OFF · switched on, but not operating: its fault is open (reading at ${at(node.state_since)}). It follows its command again once the fault clears.`,
    };
  }
  if (reason.endsWith('stuck_on_fault')) {
    return {
      inferred: false,
      text: `ON · switched off, but it will not go off: its fault is open (reading at ${at(node.state_since)}).`,
    };
  }
  if (reason === 'no_mains') {
    return {
      inferred: false,
      text: `OFF · no power since its reading at ${at(node.state_since)}${faulty ? ' · power loss open' : ''}. It follows its command again once the supply returns.`,
    };
  }
  // User rule 2026-10-07: nothing is ON before its switch-on. 8ECA, 22 Oct
  // 18:46: its lamp flickered on while its street power came up.
  if (reason === 'held_until_switch_on') {
    return {
      inferred: false,
      text: `OFF · its reading at ${at(node.state_since)} showed it on before its evening switch-on, usually the lamp flickering while the street power comes on. Nothing is shown ON before the switch-on, so it stays OFF until then.`,
    };
  }
  return {
    inferred: false,
    text: `${operating} · confirmed by its reading at ${at(node.state_since)}${faulty ? ' · fault open' : ''}.`,
  };
};

/*
 * An open fault's freshness in a sentence (lanternStateService.faultFreshness):
 * the specification's "a FAULTY result from the previous evening can remain
 * unresolved, but must be distinguished from a newly confirmed fault".
 */
const FAULT_FRESHNESS_WORDS = Object.freeze({
  NEW: 'new this night',
  RECONFIRMED: 're-confirmed this night',
  CARRIED_OVER: 'carried over, not yet re-checked this night',
  UNVERIFIED: 'unverified: no reading has tested it for 48 hours',
});
const describeFaultFreshness = (node = {}, formatTime = (value) => String(value)) => {
  const freshness = String(node?.fault_freshness || '').toUpperCase();
  if (!FAULT_FRESHNESS_WORDS[freshness]) return null;
  const parts = [`Fault ${FAULT_FRESHNESS_WORDS[freshness]}`];
  if (node.fault_since) parts.push(`since ${formatTime(node.fault_since)}`);
  if (node.fault_checked_at) parts.push(`last confirmed ${formatTime(node.fault_checked_at)}`);
  return {
    stale: freshness === 'CARRIED_OVER' || freshness === 'UNVERIFIED',
    text: `${parts.join(' · ')}.`,
  };
};

export {
  describeFaultFreshness,
  describeStoredOperatingState,
  isLightingUnverified,
  withoutFieldReport,
};
