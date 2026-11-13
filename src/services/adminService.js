import { supabase } from '../config/supabase';

export const adminService = {
  /**
   * Fetch organization configuration
   */
  async getOrganization(orgId) {
    const { data, error } = await supabase
      .from('organizations')
      .select('*')
      .eq('id', orgId)
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Update office coordinates, geofence radius, and shift timings
   */
  async updateOfficeSettings(orgId, { officeLat, officeLng, geofenceRadius, startTime, endTime }) {
    const updates = {
      updated_at: new Date().toISOString(),
    };
    if (officeLat !== undefined) updates.office_lat = officeLat;
    if (officeLng !== undefined) updates.office_lng = officeLng;
    if (geofenceRadius !== undefined) updates.geofence_radius = geofenceRadius;
    if (startTime) updates.office_start_time = startTime;
    if (endTime) updates.office_end_time = endTime;

    const { data, error } = await supabase
      .from('organizations')
      .update(updates)
      .eq('id', orgId)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Fetch all active employees belonging to this organization
   */
  async getEmployees(orgId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('org_id', orgId)
      .eq('status', 'active')
      .order('full_name', { ascending: true });

    if (error) throw error;
    return data || [];
  },

  /**
   * Fetch pending employee join requests for this organization
   */
  async getPendingEmployees(orgId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('org_id', orgId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data || [];
  },

  /**
   * Approve a pending employee join request
   */
  async approveEmployee(employeeId) {
    const { data, error } = await supabase
      .from('profiles')
      .update({
        status: 'active',
        updated_at: new Date().toISOString(),
      })
      .eq('id', employeeId)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Decline / Reject a pending employee join request
   */
  async declineEmployee(employeeId) {
    const { data, error } = await supabase
      .from('profiles')
      .update({
        status: 'rejected',
        updated_at: new Date().toISOString(),
      })
      .eq('id', employeeId)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Update employee designation, salary type, and rate with Audit Log
   */
  async updateEmployeeDetails(adminId, employeeId, orgId, updates, previousValues) {
    const { data: updatedProfile, error: profileErr } = await supabase
      .from('profiles')
      .update({
        designation: updates.designation,
        salary_type: updates.salary_type,
        salary_amount: updates.salary_amount,
        hourly_rate: updates.hourly_rate,
        updated_at: new Date().toISOString(),
      })
      .eq('id', employeeId)
      .select()
      .single();

    if (profileErr) throw profileErr;

    await supabase.from('audit_logs').insert({
      org_id: orgId,
      actor_id: adminId,
      action: 'UPDATE_EMPLOYEE_PROFILE',
      target_user_id: employeeId,
      old_values: previousValues,
      new_values: updates,
    });

    return updatedProfile;
  },

  /**
   * Fetch live organization-wide attendance for a given day
   */
  async getOrgAttendance(orgId, dateStr) {
    const queryDate = dateStr || new Date().toISOString().split('T')[0];
    const { data, error } = await supabase
      .from('attendance_records')
      .select(`
        *,
        profiles:user_id (id, full_name, email, designation, role, salary_type, hourly_rate, salary_amount)
      `)
      .eq('org_id', orgId)
      .eq('date', queryDate)
      .order('clock_in_time', { ascending: true });

    if (error) throw error;
    return data || [];
  },

  /**
   * Fetch aggregated daily attendance per employee for a given day
   * Groups multiple sessions into a single employee daily card with session drilldowns
   */
  async getAggregatedOrgAttendance(orgId, dateStr) {
    const rawRecords = await this.getOrgAttendance(orgId, dateStr);

    const empMap = {};
    for (const r of rawRecords) {
      const uid = r.user_id;
      if (!empMap[uid]) {
        empMap[uid] = {
          userId: uid,
          profile: r.profiles || {},
          sessions: [],
          totalCompletedHours: 0,
          totalCompletedEarnings: 0,
          activeSession: null,
          hasOutOfBounds: false,
        };
      }
      empMap[uid].sessions.push(r);
      if (r.status === 'in_progress') {
        empMap[uid].activeSession = r;
      } else {
        empMap[uid].totalCompletedHours += Number(r.total_hours) || 0;
        empMap[uid].totalCompletedEarnings += Number(r.calculated_earnings) || 0;
      }
      if (r.clock_out_time && !r.clock_out_within_radius) {
        empMap[uid].hasOutOfBounds = true;
      }
    }

    const aggregated = Object.values(empMap);
    aggregated.forEach((emp) => {
      emp.sessions.sort((a, b) => new Date(a.clock_in_time) - new Date(b.clock_in_time));
      emp.totalCompletedHours = Number(emp.totalCompletedHours.toFixed(2));
      emp.totalCompletedEarnings = Number(emp.totalCompletedEarnings.toFixed(2));
    });

    return aggregated;
  },

  /**
   * Fetch pending leave & regularization requests
   */
  async getPendingRequests(orgId) {
    const { data, error } = await supabase
      .from('leave_and_regularization_requests')
      .select(`
        *,
        profiles:user_id (full_name, email, designation)
      `)
      .eq('org_id', orgId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data || [];
  },

  /**
   * Review (Approve / Reject) a request
   */
  async reviewRequest({ requestId, adminId, status, adminRemarks }) {
    const { data: req, error } = await supabase
      .from('leave_and_regularization_requests')
      .update({
        status,
        admin_remarks: adminRemarks,
        reviewed_by: adminId,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', requestId)
      .select()
      .single();

    if (error) throw error;

    // If clockout regularization was approved, update the corresponding attendance record
    if (status === 'approved' && req?.type === 'clockout_regularization' && req?.requested_clockout_time) {
      try {
        const { data: attRecord } = await supabase
          .from('attendance_records')
          .select('*')
          .eq('user_id', req.user_id)
          .eq('date', req.date)
          .order('clock_in_time', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (attRecord) {
          const { calculateHoursWorked, calculateEarnings } = require('../utils/salaryCalculator');
          const totalHours = calculateHoursWorked(attRecord.clock_in_time, req.requested_clockout_time);
          
          const { data: prof } = await supabase.from('profiles').select('*').eq('id', req.user_id).single();
          const earnings = prof ? calculateEarnings({
            salaryType: prof.salary_type,
            hourlyRate: prof.hourly_rate,
            salaryAmount: prof.salary_amount,
            hoursWorked: totalHours,
          }) : attRecord.calculated_earnings;

          await supabase.from('attendance_records').update({
            clock_out_time: req.requested_clockout_time,
            total_hours: totalHours,
            calculated_earnings: earnings,
            status: 'regularized',
            is_regularized: true,
            updated_at: new Date().toISOString(),
          }).eq('id', attRecord.id);
        }
      } catch (attErr) {
        console.log('Error updating regularized attendance:', attErr);
      }
    }

    return req;
  },

  /**
   * Delete an employee account (CRUD - User Level)
   */
  async deleteEmployeeAccount(employeeId) {
    const { error } = await supabase
      .from('profiles')
      .delete()
      .eq('id', employeeId);

    if (error) throw error;
    return true;
  },

  /**
   * Delete entire organization (CRUD - Org Level)
   */
  async deleteOrganization(orgId) {
    const { error } = await supabase
      .from('organizations')
      .delete()
      .eq('id', orgId);

    if (error) throw error;
    return true;
  },

  /**
   * Fetch audit logs for admin review
   */
  async getAuditLogs(orgId) {
    const { data, error } = await supabase
      .from('audit_logs')
      .select(`
        *,
        actor:actor_id (full_name, email),
        target:target_user_id (full_name, email)
      `)
      .eq('org_id', orgId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;
    return data || [];
  },
};
