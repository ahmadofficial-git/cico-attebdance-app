import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  RefreshControl,
  Platform,
  StatusBar,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { supabase } from '../config/supabase';
import { adminService } from '../services/adminService';
import { getCurrentGPSLocation } from '../utils/geoUtils';
import { parseApplicationDetails, formatReadableDate } from '../utils/requestUtils';

export default function AdminDashboard({ userProfile, organization, onLogout, onNavigate, onOrgDeleted }) {
  const [tab, setTab] = useState('attendance'); // 'attendance' | 'pending_staff' | 'employees' | 'settings' | 'audit'
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [orgAttendance, setOrgAttendance] = useState([]);
  const [expandedEmployees, setExpandedEmployees] = useState({});
  const [employees, setEmployees] = useState([]);
  const [pendingEmployees, setPendingEmployees] = useState([]);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [requestSubTab, setRequestSubTab] = useState('join'); // 'join' | 'leaves'
  const [reviewRemarks, setReviewRemarks] = useState({});
  const [auditLogs, setAuditLogs] = useState([]);
  const [orgData, setOrgData] = useState(organization);

  const toggleEmpExpand = (uid) => {
    setExpandedEmployees((prev) => ({
      ...prev,
      [uid]: !prev[uid],
    }));
  };

  // Edit Employee Modal state
  const [editEmpModal, setEditEmpModal] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [editDesignation, setEditDesignation] = useState('');
  const [editSalaryType, setEditSalaryType] = useState('hourly');
  const [editSalaryAmount, setEditSalaryAmount] = useState('0');
  const [editHourlyRate, setEditHourlyRate] = useState('0');

  // Settings state
  const [radiusInput, setRadiusInput] = useState(String(organization?.geofence_radius || 50));
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAllAdminData = async () => {
    try {
      setLoading(true);
      const [att, emps, pendingEmps, pendingReqs, logs, refreshedOrg] = await Promise.all([
        adminService.getAggregatedOrgAttendance(organization.id),
        adminService.getEmployees(organization.id),
        adminService.getPendingEmployees(organization.id),
        adminService.getPendingRequests(organization.id),
        adminService.getAuditLogs(organization.id),
        adminService.getOrganization(organization.id),
      ]);
      setOrgAttendance(att);
      setEmployees(emps);
      setPendingEmployees(pendingEmps);
      setPendingRequests(pendingReqs);
      setAuditLogs(logs);
      setOrgData(refreshedOrg);
      setRadiusInput(String(refreshedOrg.geofence_radius));
    } catch (err) {
      console.log('Error loading admin data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadAllAdminData();

    // Realtime subscriptions for join requests and leave applications
    const channel = supabase
      .channel(`public:admin_realtime:${organization.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: `org_id=eq.${organization.id}` },
        () => {
          loadAllAdminData();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'leave_and_regularization_requests', filter: `org_id=eq.${organization.id}` },
        () => {
          loadAllAdminData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // 1-Tap Copy Org Code
  const handleCopyOrgCode = async () => {
    if (!orgData?.org_code) return;
    await Clipboard.setStringAsync(orgData.org_code);
    Alert.alert('Copied to Clipboard!', `Organization Code "${orgData.org_code}" has been copied.\nShare this with your employees so they can join.`);
  };

  // Approve Pending Employee Join Request
  const handleApproveEmployee = async (emp) => {
    try {
      setLoading(true);
      await adminService.approveEmployee(emp.id);
      Alert.alert('Employee Approved!', `${emp.full_name} is now an active member of your organization.`);
      loadAllAdminData();
    } catch (err) {
      Alert.alert('Approval Failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  // Decline Pending Employee Join Request
  const handleDeclineEmployee = (emp) => {
    Alert.alert(
      'Decline Join Request',
      `Are you sure you want to decline ${emp.full_name}'s request to join?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Decline',
          style: 'destructive',
          onPress: async () => {
            try {
              setLoading(true);
              await adminService.declineEmployee(emp.id);
              Alert.alert('Declined', `${emp.full_name}'s request was declined.`);
              loadAllAdminData();
            } catch (err) {
              Alert.alert('Error', err.message);
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  // Approve Leave / Regularization Request
  const handleApproveLeaveRequest = async (req) => {
    try {
      setLoading(true);
      const remark = reviewRemarks[req.id] || 'Approved by Admin';
      await adminService.reviewRequest({
        requestId: req.id,
        adminId: userProfile.id,
        status: 'approved',
        adminRemarks: remark,
      });
      Alert.alert('Approved', `Request from ${req.profiles?.full_name || 'Staff'} has been approved.`);
      await loadAllAdminData();
    } catch (err) {
      Alert.alert('Approval Failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  // Reject Leave / Regularization Request
  const handleRejectLeaveRequest = async (req) => {
    try {
      setLoading(true);
      const remark = reviewRemarks[req.id] || 'Rejected by Admin';
      await adminService.reviewRequest({
        requestId: req.id,
        adminId: userProfile.id,
        status: 'rejected',
        adminRemarks: remark,
      });
      Alert.alert('Rejected', `Request from ${req.profiles?.full_name || 'Staff'} was rejected.`);
      await loadAllAdminData();
    } catch (err) {
      Alert.alert('Rejection Failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  // Open Edit Employee Modal
  const openEditEmployee = (emp) => {
    setSelectedEmp(emp);
    setEditDesignation(emp.designation || 'Staff');
    setEditSalaryType(emp.salary_type || 'hourly');
    setEditSalaryAmount(String(emp.salary_amount || 0));
    setEditHourlyRate(String(emp.hourly_rate || 0));
    setEditEmpModal(true);
  };

  // Save Employee Changes
  const handleSaveEmployeeChanges = async () => {
    if (!selectedEmp) return;
    try {
      setLoading(true);
      const previousValues = {
        designation: selectedEmp.designation,
        salary_type: selectedEmp.salary_type,
        salary_amount: selectedEmp.salary_amount,
        hourly_rate: selectedEmp.hourly_rate,
      };

      const updates = {
        designation: editDesignation,
        salary_type: editSalaryType,
        salary_amount: parseFloat(editSalaryAmount) || 0,
        hourly_rate: parseFloat(editHourlyRate) || 0,
      };

      await adminService.updateEmployeeDetails(
        userProfile.id,
        selectedEmp.id,
        organization.id,
        updates,
        previousValues
      );

      setEditEmpModal(false);
      Alert.alert('Success', `Updated ${selectedEmp.full_name}'s details. Audit log recorded.`);
      loadAllAdminData();
    } catch (err) {
      Alert.alert('Update Failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  // Delete Individual Employee Account
  const handleDeleteEmployee = (emp) => {
    Alert.alert(
      'Delete Employee Account',
      `Are you sure you want to delete ${emp.full_name}? Only their account and attendance data will be removed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setLoading(true);
              await adminService.deleteEmployeeAccount(emp.id);
              Alert.alert('Deleted', `${emp.full_name}'s account has been removed.`);
              loadAllAdminData();
            } catch (err) {
              Alert.alert('Error', err.message);
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  // Update Office GPS Location
  const handleUpdateOfficeGPS = async () => {
    try {
      setSavingSettings(true);
      const gps = await getCurrentGPSLocation();
      await adminService.updateOfficeSettings(organization.id, {
        officeLat: gps.latitude,
        officeLng: gps.longitude,
      });
      Alert.alert('Office GPS Updated', `New coordinates set:\n${gps.address}`);
      loadAllAdminData();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  // Update Geofence Radius
  const handleSaveRadius = async () => {
    const val = parseInt(radiusInput, 10);
    if (isNaN(val) || val < 10) {
      Alert.alert('Invalid Radius', 'Please enter a valid radius in meters (at least 10m).');
      return;
    }
    try {
      setSavingSettings(true);
      await adminService.updateOfficeSettings(organization.id, {
        geofenceRadius: val,
      });
      Alert.alert('Settings Saved', `Geofence radius set to ${val} meters.`);
      loadAllAdminData();
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  // Delete Entire Organization (Cascade Delete)
  const handleDeleteOrganization = () => {
    Alert.alert(
      '⚠️ DANGER: Delete Organization',
      `Are you sure you want to permanently delete "${organization.name}"? This will CASCADE DELETE all staff accounts, records, chats, and files.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Permanently Delete Org',
          style: 'destructive',
          onPress: async () => {
            try {
              setLoading(true);
              await adminService.deleteOrganization(organization.id);
              Alert.alert('Organization Deleted', 'The organization and all associated accounts have been wiped.');
              if (onOrgDeleted) onOrgDeleted();
            } catch (err) {
              Alert.alert('Delete Failed', err.message);
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      {/* Admin Top Header */}
      <View style={styles.topHeader}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <Text style={styles.companyName} numberOfLines={1}>{orgData?.name}</Text>
          {/* Shareable Org Code with 1-Tap Copy Icon */}
          <TouchableOpacity style={styles.codePill} onPress={handleCopyOrgCode}>
            <Text style={styles.codeLabel}>Org ID: </Text>
            <Text style={styles.codeVal}>{orgData?.org_code}</Text>
            <Text style={styles.copyIcon}> • Copy</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
          <Text style={styles.logoutBtnText}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      {/* Quick Nav Bar for Applications & Chat */}
      <View style={styles.navRow}>
        <TouchableOpacity style={styles.navBtn} onPress={() => onNavigate('leaves')}>
          <Text style={styles.navBtnText}>Applications & Requests</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navBtn} onPress={() => onNavigate('chat')}>
          <Text style={styles.navBtnText}>Team Chat</Text>
        </TouchableOpacity>
      </View>

      {/* Admin Sub Tabs */}
      {(() => {
        const pendingLeaveCount = pendingRequests.filter((r) => r.status === 'pending').length;
        const totalPending = pendingEmployees.length + pendingLeaveCount;
        return (
          <View style={styles.tabBar}>
            {[
              { key: 'attendance', label: 'Today' },
              { key: 'pending_staff', label: `Requests (${totalPending})` },
              { key: 'employees', label: `Staff (${employees.length})` },
              { key: 'settings', label: 'Geofence' },
              { key: 'audit', label: 'Audit' },
            ].map((t) => (
              <TouchableOpacity
                key={t.key}
                style={[styles.tabItem, tab === t.key && styles.tabItemActive]}
                onPress={() => setTab(t.key)}
              >
                <Text
                  style={[styles.tabText, tab === t.key && styles.tabTextActive]}
                  numberOfLines={1}
                >
                  {t.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        );
      })()}

      <ScrollView
        style={{ flex: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadAllAdminData} tintColor="#38BDF8" />}
      >
        {loading && !refreshing ? (
          <ActivityIndicator color="#38BDF8" size="large" style={{ marginTop: 40 }} />
        ) : (
          <>
            {/* TAB 1: TODAY'S ATTENDANCE */}
            {tab === 'attendance' && (
              <View style={styles.section}>
                <View style={styles.attendanceHeaderRow}>
                  <Text style={styles.sectionTitle}>
                    Daily Attendance Overview ({orgAttendance.length} staff)
                  </Text>
                  <Text style={styles.todayDateBadge}>
                    {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </Text>
                </View>

                {/* Top Attendance KPIs Overview */}
                <View style={styles.orgAttendanceKpiRow}>
                  <View style={styles.orgKpiBox}>
                    <Text style={[styles.orgKpiVal, { color: '#34D399' }]}>
                      {orgAttendance.filter((e) => !!e.activeSession).length}
                    </Text>
                    <Text style={styles.orgKpiLabel}>Active Now</Text>
                  </View>
                  <View style={styles.orgKpiBox}>
                    <Text style={[styles.orgKpiVal, { color: '#38BDF8' }]}>
                      {orgAttendance
                        .reduce((acc, e) => acc + (Number(e.totalCompletedHours) || 0), 0)
                        .toFixed(1)}h
                    </Text>
                    <Text style={styles.orgKpiLabel}>Total Hours Logged</Text>
                  </View>
                  <View style={styles.orgKpiBox}>
                    <Text style={[styles.orgKpiVal, { color: '#10B981' }]}>
                      ${' '}
                      {orgAttendance
                        .reduce((acc, e) => acc + (Number(e.totalCompletedEarnings) || 0), 0)
                        .toFixed(2)}
                    </Text>
                    <Text style={styles.orgKpiLabel}>Daily Payroll</Text>
                  </View>
                </View>

                {orgAttendance.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Text style={styles.emptyCardTitle}>No Attendance Records Today</Text>
                    <Text style={styles.emptyCardSub}>
                      No employees have clocked in today yet. When an employee clocks in, their daily hours, sessions, and breakdown will appear here in real time.
                    </Text>
                  </View>
                ) : (
                  orgAttendance.map((emp) => {
                    const isExpanded = !!expandedEmployees[emp.userId];
                    const isActive = !!emp.activeSession;
                    return (
                      <View key={emp.userId} style={styles.empAttCard}>
                        {/* Employee Card Header */}
                        <View style={styles.empAttHeader}>
                          <View style={{ flex: 1, marginRight: 8 }}>
                            <Text style={styles.empName}>{emp.profile?.full_name || 'Staff'}</Text>
                            <Text style={styles.empRole}>{emp.profile?.designation || 'Employee'}</Text>
                          </View>
                          <View style={isActive ? styles.statusBadgeActive : styles.statusBadgeOff}>
                            <View style={isActive ? styles.adminDotActive : styles.adminDotOff} />
                            <Text style={isActive ? styles.statusBadgeTextActive : styles.statusBadgeTextOff}>
                              {isActive ? `Active (Session ${emp.sessions.length})` : `Off Duty / Paused`}
                            </Text>
                          </View>
                        </View>

                        {/* Grand Total Daily Metrics */}
                        <View style={styles.empDailySummaryRow}>
                          <View style={styles.empDailyMetric}>
                            <Text style={styles.empDailyMetricVal}>
                              {emp.totalCompletedHours} hrs
                            </Text>
                            <Text style={styles.empDailyMetricLabel}>Daily Hours</Text>
                          </View>
                          <View style={styles.empDailyMetric}>
                            <Text style={[styles.empDailyMetricVal, { color: '#10B981' }]}>
                              ${Number(emp.totalCompletedEarnings).toFixed(2)}
                            </Text>
                            <Text style={styles.empDailyMetricLabel}>Daily Earnings</Text>
                          </View>
                          <View style={styles.empDailyMetric}>
                            <Text style={[styles.empDailyMetricVal, { color: '#38BDF8' }]}>
                              {emp.sessions.length}
                            </Text>
                            <Text style={styles.empDailyMetricLabel}>Sessions</Text>
                          </View>
                        </View>

                        {emp.hasOutOfBounds && (
                          <View style={styles.warningTag}>
                            <Text style={styles.warningTagText}>
                              Notice: Clock-out recorded outside office perimeter in one or more sessions.
                            </Text>
                          </View>
                        )}

                        {/* Drilldown Accordion Button */}
                        <TouchableOpacity
                          style={styles.drilldownBtn}
                          onPress={() => toggleEmpExpand(emp.userId)}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.drilldownBtnText}>
                            {isExpanded
                              ? `Hide Session Intervals`
                              : `View Session Breakdown (${emp.sessions.length} intervals)`}
                          </Text>
                        </TouchableOpacity>

                        {/* Expanded Session Intervals Breakdown */}
                        {isExpanded && (
                          <View style={styles.drilldownSessionsList}>
                            {emp.sessions.map((sess, sIdx) => {
                              const inTime = new Date(sess.clock_in_time).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              });
                              const outTime = sess.clock_out_time
                                ? new Date(sess.clock_out_time).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : 'Working Now';

                              return (
                                <View key={sess.id || sIdx} style={styles.drilldownItem}>
                                  <View style={styles.drilldownTopRow}>
                                    <Text style={styles.intervalBadge}>Interval #{sIdx + 1}</Text>
                                    <Text style={styles.intervalHours}>
                                      {sess.status === 'in_progress' ? 'In Progress' : `${sess.total_hours || 0} hrs`}
                                    </Text>
                                    <Text style={styles.intervalPay}>
                                      ${Number(sess.calculated_earnings || 0).toFixed(2)}
                                    </Text>
                                  </View>
                                  <Text style={styles.intervalTimes}>
                                    {inTime} – {outTime}
                                  </Text>
                                  {sess.clock_out_address && (
                                    <Text style={styles.intervalGps} numberOfLines={1}>
                                      {sess.clock_out_within_radius ? 'Office perimeter verified' : `Outside: ${sess.clock_out_address}`}
                                    </Text>
                                  )}
                                  {sess.notes && (
                                    <Text style={styles.intervalNotes}>Note: {sess.notes}</Text>
                                  )}
                                </View>
                              );
                            })}
                          </View>
                        )}
                      </View>
                    );
                  })
                )}
              </View>
            )}

            {/* TAB 2: REQUESTS (JOIN & APPLICATIONS) */}
            {tab === 'pending_staff' && (() => {
              const pendingLeaveApps = pendingRequests.filter((r) => r.status === 'pending');
              return (
                <View style={styles.section}>
                  <View style={styles.subTabBar}>
                    <TouchableOpacity
                      style={[styles.subTabBtn, requestSubTab === 'join' && styles.subTabBtnActive]}
                      onPress={() => setRequestSubTab('join')}
                    >
                      <Text style={[styles.subTabText, requestSubTab === 'join' && styles.subTabTextActive]}>
                        Staff Join ({pendingEmployees.length})
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.subTabBtn, requestSubTab === 'leaves' && styles.subTabBtnActive]}
                      onPress={() => setRequestSubTab('leaves')}
                    >
                      <Text style={[styles.subTabText, requestSubTab === 'leaves' && styles.subTabTextActive]}>
                        Applications ({pendingLeaveApps.length})
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {requestSubTab === 'join' ? (
                    <>
                      <Text style={styles.sectionTitle}>
                        Join Requests Awaiting Approval ({pendingEmployees.length})
                      </Text>
                      {pendingEmployees.length === 0 ? (
                        <View style={styles.emptyCard}>
                          <Text style={styles.emptyCardTitle}>No Pending Join Requests</Text>
                          <Text style={styles.emptyCardSub}>
                            When employees sign up using your Org Code ({orgData?.org_code}), they will appear here for your review.
                          </Text>
                        </View>
                      ) : (
                        pendingEmployees.map((emp) => (
                          <View key={emp.id} style={styles.pendingCard}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.empName}>{emp.full_name}</Text>
                              <Text style={styles.empEmail}>{emp.email}</Text>
                              <Text style={styles.empBadge}>Requested Role: {emp.designation}</Text>
                              <Text style={styles.empSalaryDetails}>
                                Compensation: {emp.salary_type === 'hourly' ? `$${emp.hourly_rate}/hr` : `${emp.salary_type}: $${emp.salary_amount}`}
                              </Text>
                            </View>

                            <View style={styles.pendingActionBtns}>
                              <TouchableOpacity
                                style={styles.approveEmpBtn}
                                onPress={() => handleApproveEmployee(emp)}
                              >
                                <Text style={styles.approveEmpBtnText}>Approve</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.declineEmpBtn}
                                onPress={() => handleDeclineEmployee(emp)}
                              >
                                <Text style={styles.declineEmpBtnText}>Decline</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        ))
                      )}
                    </>
                  ) : (
                    <>
                      <Text style={styles.sectionTitle}>
                        Leave & Regularization Applications ({pendingLeaveApps.length} pending)
                      </Text>
                      {pendingRequests.length === 0 ? (
                        <View style={styles.emptyCard}>
                          <Text style={styles.emptyCardTitle}>No Applications Found</Text>
                          <Text style={styles.emptyCardSub}>
                            Leave requests, half-day applications, and clock-out regularizations submitted by employees will appear here in real time.
                          </Text>
                        </View>
                      ) : (
                        pendingRequests.map((req) => {
                          const isPending = req.status === 'pending';
                          const details = parseApplicationDetails(req.reason, req.created_at);
                          return (
                            <View key={req.id} style={styles.reqCard}>
                              <View style={styles.reqTopRow}>
                                <View style={{ flex: 1, marginRight: 8 }}>
                                  <Text style={styles.empName}>{req.profiles?.full_name || 'Staff Member'}</Text>
                                  <Text style={styles.empRole}>{req.profiles?.designation || 'Staff'} • {req.profiles?.email}</Text>
                                  {details.subject ? (
                                    <Text style={[styles.empName, { color: '#38BDF8', fontSize: 14, marginTop: 4 }]}>
                                      {details.subject}
                                    </Text>
                                  ) : null}
                                </View>
                                <View style={styles.reqTypeBadge}>
                                  <Text style={styles.reqTypeBadgeText}>
                                    {req.type === 'clockout_regularization' ? 'Clock-Out Reg' : (req.type || 'Leave').replace('_', ' ')}
                                  </Text>
                                </View>
                              </View>

                              {details.purpose ? (
                                <View style={{ alignSelf: 'flex-start', backgroundColor: '#0F172A', borderColor: '#334155', borderWidth: 1, paddingVertical: 2, paddingHorizontal: 8, borderRadius: 6, marginBottom: 6 }}>
                                  <Text style={{ color: '#CBD5E1', fontSize: 10, fontWeight: '600' }}>
                                    Category: {details.purpose}
                                  </Text>
                                </View>
                              ) : null}

                              <Text style={styles.reqDate}>Target Date: {formatReadableDate(req.date)}</Text>

                              {details.submittedTimeFormatted ? (
                                <Text style={[styles.reqDate, { color: '#10B981', fontWeight: '700' }]}>
                                  Submitted: {details.submittedTimeFormatted}
                                </Text>
                              ) : null}

                              {req.type === 'clockout_regularization' && req.requested_clockout_time && (
                                <Text style={styles.reqRegTime}>
                                  Requested End Time: {new Date(req.requested_clockout_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </Text>
                              )}

                              <Text style={styles.reqReason}>Reason: {details.description}</Text>

                              {isPending ? (
                                <View style={styles.adminActionArea}>
                                  <TextInput
                                    style={styles.reqRemarksInput}
                                    placeholder="Admin remark / feedback (optional)..."
                                    placeholderTextColor="#64748B"
                                    value={reviewRemarks[req.id] || ''}
                                    onChangeText={(txt) => setReviewRemarks((prev) => ({ ...prev, [req.id]: txt }))}
                                  />
                                  <View style={styles.reqActionRow}>
                                    <TouchableOpacity
                                      style={styles.reqApproveBtn}
                                      onPress={() => handleApproveLeaveRequest(req)}
                                    >
                                      <Text style={styles.reqApproveText}>Approve</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                      style={styles.reqRejectBtn}
                                      onPress={() => handleRejectLeaveRequest(req)}
                                    >
                                      <Text style={styles.reqRejectText}>Reject</Text>
                                    </TouchableOpacity>
                                  </View>
                                </View>
                              ) : (
                                <View style={styles.reviewedRemarksBox}>
                                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                                    <Text style={[styles.reviewedStatusText, { color: req.status === 'approved' ? '#34D399' : '#FCA5A5' }]}>
                                      Status: {req.status?.toUpperCase()}
                                    </Text>
                                    {req.reviewed_at && (
                                      <Text style={styles.reviewedAtText}>
                                        {new Date(req.reviewed_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                                      </Text>
                                    )}
                                  </View>
                                  {req.admin_remarks && (
                                    <Text style={styles.reviewedRemarksText}>Admin Note: {req.admin_remarks}</Text>
                                  )}
                                </View>
                              )}
                            </View>
                          );
                        })
                      )}
                    </>
                  )}
                </View>
              );
            })()}

            {/* TAB 3: ACTIVE STAFF & PASSWORD RECOVERY */}
            {tab === 'employees' && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Active Staff Members ({employees.length})</Text>
                {employees.map((emp) => (
                  <View key={emp.id} style={styles.employeeCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.empName}>{emp.full_name}</Text>
                      <Text style={styles.empEmail}>{emp.email}</Text>
                      <Text style={styles.empBadge}>{emp.designation}</Text>
                      <Text style={styles.empSalaryDetails}>
                        Compensation: {emp.salary_type === 'hourly' ? `$${emp.hourly_rate}/hr` : `${emp.salary_type}: $${emp.salary_amount}`}
                      </Text>

                      {/* Password Recovery Assistance for Org Admin */}
                      {emp.role !== 'admin' && (
                        <View style={styles.passwordHintBox}>
                          <Text style={styles.passwordHintLabel}>Password Assistance: </Text>
                          <Text style={styles.passwordHintVal}>{emp.plain_pwd || 'Encrypted'}</Text>
                        </View>
                      )}
                    </View>

                    {emp.role !== 'admin' && (
                      <View style={styles.empActions}>
                        <TouchableOpacity
                          style={styles.editBtn}
                          onPress={() => openEditEmployee(emp)}
                        >
                          <Text style={styles.editBtnText}>Edit</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.deleteBtn}
                          onPress={() => handleDeleteEmployee(emp)}
                        >
                          <Text style={styles.deleteBtnText}>Delete</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                ))}
              </View>
            )}

            {/* TAB 4: OFFICE & GEOFENCE SETTINGS */}
            {tab === 'settings' && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Office Location & Geofence Perimeter</Text>
                <View style={styles.settingsCard}>
                  <Text style={styles.fieldLabel}>Current Coordinates:</Text>
                  <Text style={styles.coordText}>
                    Lat: {orgData?.office_lat || 'Not set'}, Lng: {orgData?.office_lng || 'Not set'}
                  </Text>

                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={handleUpdateOfficeGPS}
                    disabled={savingSettings}
                  >
                    <Text style={styles.secondaryBtnText}>
                      Set Office to Current GPS Location
                    </Text>
                  </TouchableOpacity>

                  <Text style={[styles.fieldLabel, { marginTop: 14 }]}>
                    Geofence Allowed Radius (Meters):
                  </Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={radiusInput}
                    onChangeText={setRadiusInput}
                  />

                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={handleSaveRadius}
                    disabled={savingSettings}
                  >
                    <Text style={styles.primaryBtnText}>Save Radius Settings</Text>
                  </TouchableOpacity>
                </View>

                {/* DANGER ZONE - ORG DELETION */}
                <View style={styles.dangerCard}>
                  <Text style={styles.dangerTitle}>Danger Zone</Text>
                  <Text style={styles.dangerText}>
                    Deleting your organization will cascade delete all staff accounts, records, chats, and files permanently.
                  </Text>
                  <TouchableOpacity
                    style={styles.dangerBtn}
                    onPress={handleDeleteOrganization}
                  >
                    <Text style={styles.dangerBtnText}>Delete Organization (All Data)</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* TAB 5: AUDIT LOGS */}
            {tab === 'audit' && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Transparent Change Audit Logs</Text>
                {auditLogs.length === 0 ? (
                  <Text style={styles.emptyText}>No audit entries logged yet.</Text>
                ) : (
                  auditLogs.map((log) => (
                    <View key={log.id} style={styles.auditCard}>
                      <View style={styles.auditHeader}>
                        <Text style={styles.auditAction}>{log.action}</Text>
                        <Text style={styles.auditTime}>
                          {new Date(log.created_at).toLocaleString()}
                        </Text>
                      </View>
                      <Text style={styles.auditTarget}>
                        Target User: {log.target?.full_name || 'N/A'}
                      </Text>
                      <Text style={styles.auditDetail}>
                        New: {JSON.stringify(log.new_values)}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* EDIT EMPLOYEE MODAL */}
      <Modal visible={editEmpModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Edit Employee: {selectedEmp?.full_name}</Text>

            <Text style={styles.fieldLabel}>Designation / Role Title:</Text>
            <TextInput
              style={styles.input}
              value={editDesignation}
              onChangeText={setEditDesignation}
              placeholder="e.g. Senior Backend Dev, Peon, Team Lead"
              placeholderTextColor="#94A3B8"
            />

            <Text style={styles.fieldLabel}>Salary Calculation Model:</Text>
            <View style={styles.pillRow}>
              {[
                { label: 'Hourly', val: 'hourly' },
                { label: 'Fixed Monthly', val: 'fixed_monthly' },
                { label: 'Fixed Daily', val: 'fixed_daily' },
              ].map((m) => (
                <TouchableOpacity
                  key={m.val}
                  style={[styles.pill, editSalaryType === m.val && styles.pillActive]}
                  onPress={() => setEditSalaryType(m.val)}
                >
                  <Text style={[styles.pillText, editSalaryType === m.val && styles.pillTextActive]}>
                    {m.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {editSalaryType === 'hourly' ? (
              <>
                <Text style={styles.fieldLabel}>Hourly Rate ($ USD):</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  value={editHourlyRate}
                  onChangeText={setEditHourlyRate}
                />
              </>
            ) : (
              <>
                <Text style={styles.fieldLabel}>Fixed Amount ($ USD):</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  value={editSalaryAmount}
                  onChangeText={setEditSalaryAmount}
                />
              </>
            )}

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setEditEmpModal(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveBtn}
                onPress={handleSaveEmployeeChanges}
              >
                <Text style={styles.saveBtnText}>Save Changes</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
    padding: 16,
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 20) + 8 : 38,
    marginBottom: 14,
  },
  companyName: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '800',
  },
  codePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
    marginTop: 4,
    alignSelf: 'flex-start',
    borderColor: '#334155',
    borderWidth: 1,
  },
  codeLabel: {
    color: '#94A3B8',
    fontSize: 11,
  },
  codeVal: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '800',
  },
  copyIcon: {
    color: '#10B981',
    fontSize: 10,
    fontWeight: '700',
    marginLeft: 4,
  },
  logoutBtn: {
    backgroundColor: '#334155',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  logoutBtnText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600',
  },
  navRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  navBtn: {
    flex: 1,
    backgroundColor: '#1E293B',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    borderColor: '#334155',
    borderWidth: 1,
  },
  navBtnText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  tabItemActive: {
    backgroundColor: '#0284C7',
  },
  tabText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  subTabBar: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderRadius: 10,
    padding: 3,
    marginBottom: 14,
    borderColor: '#334155',
    borderWidth: 1,
  },
  subTabBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 7,
  },
  subTabBtnActive: {
    backgroundColor: '#0284C7',
  },
  subTabText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  subTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  reqCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 14,
    borderColor: '#334155',
    borderWidth: 1,
    marginBottom: 12,
  },
  reqTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  reqTypeBadge: {
    backgroundColor: '#0284C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  reqTypeBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  reqDate: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  reqRegTime: {
    color: '#FBBF24',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 4,
  },
  reqReason: {
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 10,
  },
  adminActionArea: {
    borderTopColor: '#334155',
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 4,
  },
  reqRemarksInput: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    color: '#F8FAFC',
    fontSize: 12,
    marginBottom: 8,
  },
  reqActionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  reqApproveBtn: {
    flex: 1,
    backgroundColor: '#10B981',
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
  },
  reqApproveText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  reqRejectBtn: {
    flex: 1,
    backgroundColor: '#DC2626',
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
  },
  reqRejectText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  reviewedRemarksBox: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 10,
    marginTop: 6,
    borderColor: '#334155',
    borderWidth: 1,
  },
  reviewedStatusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  reviewedAtText: {
    color: '#64748B',
    fontSize: 10,
  },
  reviewedRemarksText: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
  },
  section: {
    marginBottom: 30,
  },
  sectionTitle: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 12,
    textTransform: 'uppercase',
  },
  emptyText: {
    color: '#64748B',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 20,
  },
  emptyCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    borderColor: '#334155',
    borderWidth: 1,
  },
  emptyCardTitle: {
    color: '#10B981',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptyCardSub: {
    color: '#94A3B8',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  pendingCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 14,
    borderColor: '#F59E0B',
    borderWidth: 1.5,
    marginBottom: 10,
  },
  pendingActionBtns: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  approveEmpBtn: {
    flex: 2,
    backgroundColor: '#10B981',
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
  },
  approveEmpBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '700',
  },
  declineEmpBtn: {
    flex: 1,
    backgroundColor: '#7F1D1D',
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
  },
  declineEmpBtnText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '600',
  },
  attendanceHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  todayDateBadge: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: '#1E293B',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderColor: '#334155',
    borderWidth: 1,
  },
  orgAttendanceKpiRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  orgKpiBox: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
    borderColor: '#334155',
    borderWidth: 1,
  },
  orgKpiVal: {
    fontSize: 16,
    fontWeight: '800',
  },
  orgKpiLabel: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
    textAlign: 'center',
  },
  empAttCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 14,
    borderColor: '#334155',
    borderWidth: 1,
    marginBottom: 10,
  },
  empAttHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  statusBadgeActive: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#064E3B',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 20,
    gap: 6,
  },
  adminDotActive: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#34D399',
  },
  statusBadgeTextActive: {
    color: '#34D399',
    fontSize: 11,
    fontWeight: '700',
  },
  statusBadgeOff: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 20,
    gap: 6,
    borderColor: '#334155',
    borderWidth: 1,
  },
  adminDotOff: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#94A3B8',
  },
  statusBadgeTextOff: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  empDailySummaryRow: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 6,
    justifyContent: 'space-around',
    marginBottom: 10,
  },
  empDailyMetric: {
    alignItems: 'center',
    flex: 1,
  },
  empDailyMetricVal: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
  },
  empDailyMetricLabel: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
  },
  drilldownBtn: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
    marginTop: 4,
  },
  drilldownBtnText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '700',
  },
  drilldownSessionsList: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 10,
    marginTop: 8,
    gap: 8,
  },
  drilldownItem: {
    borderBottomColor: '#1E293B',
    borderBottomWidth: 1,
    paddingBottom: 8,
  },
  drilldownTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 3,
  },
  intervalBadge: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '700',
  },
  intervalHours: {
    color: '#F8FAFC',
    fontSize: 11,
    fontWeight: '700',
  },
  intervalPay: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '700',
  },
  intervalTimes: {
    color: '#94A3B8',
    fontSize: 11,
  },
  intervalGps: {
    color: '#64748B',
    fontSize: 10,
    marginTop: 2,
    fontStyle: 'italic',
  },
  intervalNotes: {
    color: '#FBBF24',
    fontSize: 10,
    marginTop: 2,
  },
  recordCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 14,
    borderColor: '#334155',
    borderWidth: 1,
    marginBottom: 10,
  },
  recordHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  empName: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  empRole: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '600',
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  timeText: {
    color: '#94A3B8',
    fontSize: 12,
  },
  hoursText: {
    color: '#10B981',
    fontSize: 13,
    fontWeight: '700',
  },
  warningTag: {
    backgroundColor: '#451A1A',
    padding: 6,
    borderRadius: 6,
    marginTop: 8,
  },
  warningTagText: {
    color: '#FCA5A5',
    fontSize: 11,
    lineHeight: 16,
  },
  autoTag: {
    backgroundColor: '#3B2A10',
    padding: 6,
    borderRadius: 6,
    marginTop: 6,
  },
  autoTagText: {
    color: '#FDE68A',
    fontSize: 11,
  },
  employeeCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 14,
    borderColor: '#334155',
    borderWidth: 1,
    marginBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  empEmail: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 2,
  },
  empBadge: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  empSalaryDetails: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  passwordHintBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    padding: 6,
    borderRadius: 6,
    marginTop: 6,
    borderColor: '#334155',
    borderWidth: 1,
  },
  passwordHintLabel: {
    color: '#94A3B8',
    fontSize: 11,
  },
  passwordHintVal: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  empActions: {
    gap: 8,
    marginLeft: 10,
  },
  editBtn: {
    backgroundColor: '#0284C7',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignItems: 'center',
  },
  editBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '600',
  },
  deleteBtn: {
    backgroundColor: '#7F1D1D',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignItems: 'center',
  },
  deleteBtnText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '600',
  },
  settingsCard: {
    backgroundColor: '#1E293B',
    borderRadius: 14,
    padding: 16,
    borderColor: '#334155',
    borderWidth: 1,
    marginBottom: 20,
  },
  fieldLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  coordText: {
    color: '#F8FAFC',
    fontSize: 13,
    marginBottom: 10,
  },
  input: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    color: '#F8FAFC',
    fontSize: 14,
    marginBottom: 12,
  },
  primaryBtn: {
    backgroundColor: '#0284C7',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  secondaryBtn: {
    backgroundColor: '#334155',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 10,
  },
  secondaryBtnText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '600',
  },
  dangerCard: {
    backgroundColor: '#2A1215',
    borderColor: '#7F1D1D',
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
  },
  dangerTitle: {
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '800',
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  dangerText: {
    color: '#FCA5A5',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 12,
  },
  dangerBtn: {
    backgroundColor: '#DC2626',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  dangerBtnText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '800',
  },
  auditCard: {
    backgroundColor: '#1E293B',
    borderRadius: 10,
    padding: 12,
    borderColor: '#334155',
    borderWidth: 1,
    marginBottom: 8,
  },
  auditHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  auditAction: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
  },
  auditTime: {
    color: '#64748B',
    fontSize: 10,
  },
  auditTarget: {
    color: '#CBD5E1',
    fontSize: 12,
    marginTop: 4,
  },
  auditDetail: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
    fontFamily: 'monospace',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 20,
    borderColor: '#334155',
    borderWidth: 1,
  },
  modalTitle: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 14,
  },
  pillRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  pill: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  pillActive: {
    backgroundColor: '#0284C7',
    borderColor: '#38BDF8',
  },
  pillText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  pillTextActive: {
    color: '#FFF',
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: '#334155',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelBtnText: {
    color: '#CBD5E1',
    fontWeight: '600',
  },
  saveBtn: {
    flex: 1,
    backgroundColor: '#0284C7',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  saveBtnText: {
    color: '#FFF',
    fontWeight: '700',
  },
});
