/* eslint-disable react/prop-types */
const VARIANTS = {
  default: 'glowing-badge--default',
  neutral: 'glowing-badge--neutral',
  success: 'glowing-badge--success',
  warning: 'glowing-badge--warning',
  error: 'glowing-badge--error',
  info: 'glowing-badge--info',
};

function badgeVariantForStatus(value) {
  const status = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (
    ['ON', 'LIVE', 'FRESH', 'ACTIVE', 'NORMAL', 'SUCCESS', 'CONNECTED', 'ONLINE', 'LOW'].includes(
      status,
    )
  )
    return 'success';
  if (['DIM', 'INFO', 'IN_PROGRESS', 'MEDIUM'].includes(status)) return 'info';
  if (['LATE_ON', 'WARNING', 'WARN', 'PENDING', 'STALE'].includes(status)) return 'warning';
  if (
    [
      'FAULT',
      'FAULTY',
      'ERROR',
      'HIGH',
      'CRITICAL',
      'OFFLINE',
      'NEVER_ON',
      'POWER_LOSS',
      'POWER_CUT',
      'E2',
    ].includes(status)
  )
    return 'error';
  if (['OFF', 'NO_DATA', 'UNKNOWN', 'INACTIVE', 'DRAFT'].includes(status)) return 'neutral';
  return 'default';
}

export default function GlowingBadge(props) {
  const { children, variant, status, pulse, dot = true, className = '', title } = props;
  const resolvedVariant = variant || badgeVariantForStatus(status || children);
  const shouldPulse = pulse ?? ['success', 'warning', 'error'].includes(resolvedVariant);

  return (
    <span
      title={title}
      className={`glowing-badge ${VARIANTS[resolvedVariant] || VARIANTS.default} ${shouldPulse ? 'glowing-badge--pulse' : ''} ${className}`}
    >
      {dot && <span className="glowing-badge__dot" aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}
