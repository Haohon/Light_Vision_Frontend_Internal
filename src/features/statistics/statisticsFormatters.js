export const number = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const optionalNumber = (...values) => {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

export const formatNumber = (value, digits = 0) =>
  number(value).toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

export const formatPercent = (value, total, digits = 1) => {
  const denominator = number(total);
  if (denominator <= 0) return '0.0%';
  return `${formatNumber((number(value) / denominator) * 100, digits)}%`;
};

export const formatDateTime = (value) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

export const formatDate = (value) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return value || '--';
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
  });
};

export const formatMalaysiaTime = (value) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
};
