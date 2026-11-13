/**
 * Request & Application Utilities
 * Supports structured Subject, Category/Purpose, and formatted submission timestamps
 */

export const APPLICATION_TYPES = [
  { label: 'Full Day Leave', val: 'leave' },
  { label: 'Late Arrival Notice', val: 'late_arrival' },
  { label: 'Half Day Leave', val: 'half_day' },
  { label: 'Clock-Out Adjustment', val: 'clockout_regularization' },
];

export const APPLICATION_PURPOSES = [
  'Sick / Medical Leave',
  'Casual / Personal Matter',
  'Family Emergency',
  'Doctor / Hospital Visit',
  'Official / Client Meeting',
  'Academic / Examination',
  'Travel / Out of Town',
  'Shift / Schedule Adjustment',
  'Other Purpose',
];

/**
 * Parses structured subject, purpose, description, and submission time from request record
 */
export function parseApplicationDetails(rawReason, createdAt) {
  let subject = '';
  let purpose = '';
  let description = rawReason || '';
  let submittedTimeFormatted = '';

  if (createdAt) {
    try {
      const d = new Date(createdAt);
      const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      const dateStr = d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
      submittedTimeFormatted = `${timeStr} (${dateStr})`;
    } catch (e) {
      submittedTimeFormatted = String(createdAt);
    }
  }

  if (rawReason) {
    const subjectMatch = rawReason.match(/Subject:\s*([^\n]+)/i);
    const purposeMatch = rawReason.match(/Purpose:\s*([^\n]+)/i);

    if (subjectMatch) subject = subjectMatch[1].trim();
    if (purposeMatch) purpose = purposeMatch[1].trim();

    description = rawReason
      .replace(/Subject:\s*[^\n]+\n*/i, '')
      .replace(/Purpose:\s*[^\n]+\n*/i, '')
      .trim();
  }

  return {
    subject: subject || '',
    purpose: purpose || '',
    description: description || rawReason || 'No details provided',
    submittedTimeFormatted,
  };
}

/**
 * Formats subject, purpose, and description into a clean structured string for the database
 */
export function formatApplicationReason({ subject, purpose, description }) {
  const parts = [];
  if (subject && subject.trim()) parts.push(`Subject: ${subject.trim()}`);
  if (purpose && purpose.trim()) parts.push(`Purpose: ${purpose.trim()}`);
  if (description && description.trim()) parts.push(`\n${description.trim()}`);
  return parts.join('\n');
}

/**
 * Format a date string (YYYY-MM-DD) into human readable format like "Friday, Nov 14, 2026"
 */
export function formatReadableDate(dateStr) {
  if (!dateStr) return '';
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    return dateObj.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch (e) {
    return dateStr;
  }
}
