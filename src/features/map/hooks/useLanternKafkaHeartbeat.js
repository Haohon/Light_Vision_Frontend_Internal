import { useEffect, useRef } from 'react';
import { subscribeSocketEvents } from '../../../api/socket';

const normalize = (value) =>
  String(value ?? '')
    .trim()
    .replace(/^0x/i, '')
    .toUpperCase();
// A burst (a power cut's E2s arrive several to a second) costs one refetch at
// the start and one at the end, not one per message.
const THROTTLE_MS = 1500;

/*
 * Calls `onHeartbeat(notice)` when the gateway feed (Kafka) delivers a reading
 * for one lantern. `identities` is that lantern's aliases (node_id, eui64,
 * lantern_id), comma-joined or as an array.
 *
 * The API sends 'lantern:kafka-heartbeat' once the reading is stored
 * (s5-api canonicalHeartbeatConsumer), so a refetch on it finds the reading.
 * This is what keeps an open lantern drawer in step with the gateway in real
 * time; its polling is only the fallback for a dropped socket.
 */
export default function useLanternKafkaHeartbeat(identities, onHeartbeat, { enabled = true } = {}) {
  const handlerRef = useRef(onHeartbeat);
  useEffect(() => {
    handlerRef.current = onHeartbeat;
  }, [onHeartbeat]);

  const identityKey = (Array.isArray(identities) ? identities : String(identities || '').split(','))
    .map(normalize)
    .filter(Boolean)
    .sort()
    .join(',');

  useEffect(() => {
    if (!enabled || !identityKey) return undefined;
    const wanted = new Set(identityKey.split(','));
    let lastFiredAt = 0;
    let pending = null;
    let timer = null;
    const fire = (notice) => {
      lastFiredAt = Date.now();
      handlerRef.current?.(notice);
    };
    const unsubscribe = subscribeSocketEvents({
      'lantern:kafka-heartbeat': (notice) => {
        const reported = Array.isArray(notice?.identities) ? notice.identities : [];
        if (!reported.some((identity) => wanted.has(normalize(identity)))) return;
        const sinceLast = Date.now() - lastFiredAt;
        if (sinceLast >= THROTTLE_MS && !timer) {
          fire(notice);
          return;
        }
        pending = notice;
        if (!timer) {
          timer = window.setTimeout(
            () => {
              timer = null;
              fire(pending);
            },
            Math.max(0, THROTTLE_MS - sinceLast),
          );
        }
      },
    });
    return () => {
      unsubscribe();
      if (timer) window.clearTimeout(timer);
    };
  }, [enabled, identityKey]);
}
