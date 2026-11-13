/**
 * Calculates hours worked between two timestamps (in decimal, e.g., 8.5 for 8h 30m)
 */
export function calculateHoursWorked(clockInTime, clockOutTime) {
  if (!clockInTime) return 0;
  const start = new Date(clockInTime).getTime();
  const end = clockOutTime ? new Date(clockOutTime).getTime() : Date.now();
  
  const diffMs = Math.max(0, end - start);
  const diffHours = diffMs / (1000 * 60 * 60);
  return Number(diffHours.toFixed(2));
}

/**
 * Calculates earnings based on employee's salary type and worked hours
 */
export function calculateEarnings({
  salaryType = 'hourly',
  hourlyRate = 0,
  salaryAmount = 0,
  hoursWorked = 0,
  standardDailyHours = 8,
  workingDaysPerMonth = 26
}) {
  const hours = Number(hoursWorked) || 0;
  const hRate = Number(hourlyRate) || 0;
  const sAmount = Number(salaryAmount) || 0;

  if (salaryType === 'hourly') {
    // Exact minute-by-minute prorated earnings
    return Number((hours * hRate).toFixed(2));
  }

  if (salaryType === 'fixed_daily') {
    // Fixed per day; if worked at least full shift, get full day rate; else prorated
    if (hours >= standardDailyHours) {
      return Number(sAmount.toFixed(2));
    }
    const ratio = Math.min(1, hours / standardDailyHours);
    return Number((sAmount * ratio).toFixed(2));
  }

  if (salaryType === 'fixed_monthly') {
    // Per day portion = monthly / 26
    const dailyPortion = sAmount / workingDaysPerMonth;
    const ratio = Math.min(1, hours / standardDailyHours);
    return Number((dailyPortion * ratio).toFixed(2));
  }

  return 0;
}

/**
 * Formats time difference into professional digital clock display HH:MM:SS
 */
export function formatDuration(hoursDecimal) {
  const totalSeconds = Math.floor((Number(hoursDecimal) || 0) * 3600);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}
