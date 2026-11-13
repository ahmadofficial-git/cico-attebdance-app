import { supabase } from '../config/supabase';
import { getCurrentGPSLocation, isWithinGeofence } from '../utils/geoUtils';
import { calculateHoursWorked, calculateEarnings } from '../utils/salaryCalculator';

export const attendanceService = {
  /**
   * Fetch all of today's attendance sessions for the employee
   */
  async getTodayAttendance(userId) {
    const todayStr = new Date().toISOString().split('T')[0];
    const { data, error } = await supabase
      .from('attendance_records')
      .select('*')
      .eq('user_id', userId)
      .eq('date', todayStr)
      .order('clock_in_time', { ascending: true });

    if (error) throw error;
    const records = data || [];

    // Find if there is an active session in progress
    const activeRecord = records.find((r) => r.status === 'in_progress') || null;
    const completedRecords = records.filter((r) => r.status !== 'in_progress');

    // Calculate completed hours and earnings from finished sessions
    const completedHours = completedRecords.reduce(
      (sum, r) => sum + (Number(r.total_hours) || 0),
      0
    );

    const completedEarnings = completedRecords.reduce(
      (sum, r) => sum + (Number(r.calculated_earnings) || 0),
      0
    );

    return {
      records,
      activeRecord,
      completedRecords,
      completedHours: Number(completedHours.toFixed(2)),
      completedEarnings: Number(completedEarnings.toFixed(2)),
      isShiftActive: !!activeRecord,
      sessionCount: records.length,
    };
  },

  /**
   * Perform GPS Geofenced Clock-In / Resume Session
   */
  async clockIn({ userId, orgId, officeLat, officeLng, geofenceRadius = 50 }) {
    // 1. Verify device GPS coordinates
    const gps = await getCurrentGPSLocation();

    // 2. Verify geofence perimeter
    const fence = isWithinGeofence(
      gps.latitude,
      gps.longitude,
      officeLat,
      officeLng,
      geofenceRadius
    );

    if (!fence.within) {
      throw new Error(
        `Clock-In Denied! You are ${fence.distance}m away from the office perimeter (allowed radius: ${fence.allowedRadius}m). You must be inside the office to start or resume a shift.`
      );
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const nowIso = new Date().toISOString();

    // Check if an active session is already running
    const { data: existingActive } = await supabase
      .from('attendance_records')
      .select('*')
      .eq('user_id', userId)
      .eq('date', todayStr)
      .eq('status', 'in_progress')
      .maybeSingle();

    if (existingActive) {
      return existingActive;
    }

    const { data, error } = await supabase
      .from('attendance_records')
      .insert({
        user_id: userId,
        org_id: orgId,
        date: todayStr,
        clock_in_time: nowIso,
        clock_in_lat: gps.latitude,
        clock_in_lng: gps.longitude,
        clock_in_address: gps.address,
        clock_in_within_radius: true,
        status: 'in_progress',
      })
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Perform Clock-Out / Pause Session
   * Records GPS location & proof, calculates interval hours & earnings
   */
  async clockOut({ recordId, clockInTime, officeLat, officeLng, geofenceRadius = 50, salaryProfile, notes }) {
    const gps = await getCurrentGPSLocation();
    const fence = isWithinGeofence(
      gps.latitude,
      gps.longitude,
      officeLat,
      officeLng,
      geofenceRadius
    );

    const nowIso = new Date().toISOString();
    const totalHours = calculateHoursWorked(clockInTime, nowIso);
    const earnings = calculateEarnings({
      salaryType: salaryProfile.salary_type,
      hourlyRate: salaryProfile.hourly_rate,
      salaryAmount: salaryProfile.salary_amount,
      hoursWorked: totalHours,
    });

    const updatePayload = {
      clock_out_time: nowIso,
      clock_out_lat: gps.latitude,
      clock_out_lng: gps.longitude,
      clock_out_address: gps.address,
      clock_out_within_radius: fence.within,
      total_hours: totalHours,
      calculated_earnings: earnings,
      status: 'completed',
      updated_at: nowIso,
    };

    if (notes) {
      updatePayload.notes = notes;
    }

    const { data, error } = await supabase
      .from('attendance_records')
      .update(updatePayload)
      .eq('id', recordId)
      .select()
      .single();

    if (error) throw error;
    return { record: data, isWithinPerimeter: fence.within, distance: fence.distance };
  },

  /**
   * Submit Clock-out Regularization
   */
  async submitRegularizationRequest({
    recordId,
    userId,
    orgId,
    clockInTime,
    actualLeaveTime,
    reason,
  }) {
    const requestedDate = new Date(actualLeaveTime);
    const now = new Date();
    const clockInDate = new Date(clockInTime);

    if (requestedDate > now) {
      throw new Error('Invalid Time: Actual leave time cannot be in the future!');
    }

    if (requestedDate <= clockInDate) {
      throw new Error('Invalid Time: Actual leave time must be after your Clock-In time!');
    }

    const gps = await getCurrentGPSLocation();

    const { data, error } = await supabase
      .from('leave_and_regularization_requests')
      .insert({
        user_id: userId,
        org_id: orgId,
        type: 'clockout_regularization',
        requested_clockout_time: requestedDate.toISOString(),
        reason: `${reason} [GPS Audit: ${gps.latitude.toFixed(5)}, ${gps.longitude.toFixed(5)}]`,
        status: 'pending',
      })
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Fetch attendance history grouped by date
   */
  async getAttendanceHistory(userId) {
    const { data, error } = await supabase
      .from('attendance_records')
      .select('*')
      .eq('user_id', userId)
      .order('date', { ascending: false })
      .order('clock_in_time', { ascending: true })
      .limit(100);

    if (error) throw error;
    const records = data || [];

    // Group records by date
    const dateMap = {};
    for (const r of records) {
      if (!dateMap[r.date]) {
        dateMap[r.date] = {
          date: r.date,
          totalHours: 0,
          totalEarnings: 0,
          sessions: [],
        };
      }
      dateMap[r.date].sessions.push(r);
      dateMap[r.date].totalHours += Number(r.total_hours) || 0;
      dateMap[r.date].totalEarnings += Number(r.calculated_earnings) || 0;
    }

    // Convert to sorted array
    return Object.values(dateMap).map((day) => ({
      ...day,
      totalHours: Number(day.totalHours.toFixed(2)),
      totalEarnings: Number(day.totalEarnings.toFixed(2)),
      sessionCount: day.sessions.length,
    }));
  },
};
