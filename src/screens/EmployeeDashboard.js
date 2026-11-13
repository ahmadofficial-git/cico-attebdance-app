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
  AppState,
  Platform,
  StatusBar,
} from 'react-native';
import { attendanceService } from '../services/attendanceService';
import { calculateEarnings, formatDuration } from '../utils/salaryCalculator';

export default function EmployeeDashboard({ userProfile, organization, onLogout, onNavigate }) {
  const [todayData, setTodayData] = useState(null);
  const [history, setHistory] = useState([]);
  const [expandedHistoryDays, setExpandedHistoryDays] = useState({});
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Live timer for active session
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Regularization Modal state
  const [regModalVisible, setRegModalVisible] = useState(false);
  const [regRecordId, setRegRecordId] = useState(null);
  const [regClockInTime, setRegClockInTime] = useState(null);
  const [regTimeInput, setRegTimeInput] = useState('');
  const [regReason, setRegReason] = useState('');

  // Office Geofence Coordinates
  const officeLat = organization?.office_lat || 0;
  const officeLng = organization?.office_lng || 0;
  const geofenceRadius = organization?.geofence_radius || 50;

  // Load attendance
  const loadData = async () => {
    try {
      setLoading(true);
      const today = await attendanceService.getTodayAttendance(userProfile.id);
      setTodayData(today);

      const past = await attendanceService.getAttendanceHistory(userProfile.id);
      setHistory(past);
    } catch (err) {
      console.log('Error loading attendance:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Listen to AppState transitions (Background -> Foreground)
  // When user returns to app after locking phone or closing app, immediately sync live state
  useEffect(() => {
    const handleAppStateChange = (nextAppState) => {
      if (nextAppState === 'active') {
        loadData();
      }
    };
    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, []);

  // Timer loop when active session is in progress
  useEffect(() => {
    let interval = null;
    const active = todayData?.activeRecord;
    if (active && active.status === 'in_progress') {
      const updateTimer = () => {
        const start = new Date(active.clock_in_time).getTime();
        const now = Date.now();
        setElapsedSeconds(Math.max(0, Math.floor((now - start) / 1000)));
      };
      updateTimer();
      interval = setInterval(updateTimer, 1000);
    } else {
      setElapsedSeconds(0);
    }
    return () => clearInterval(interval);
  }, [todayData?.activeRecord]);

  // Handle Clock In / Resume Session
  const handleClockInOrResume = async () => {
    try {
      setActionLoading(true);
      await attendanceService.clockIn({
        userId: userProfile.id,
        orgId: userProfile.org_id,
        officeLat,
        officeLng,
        geofenceRadius,
      });
      await loadData();
      Alert.alert(
        'Shift Started',
        'Office perimeter verified. Live session timer and earnings are running.'
      );
    } catch (err) {
      Alert.alert('Clock-In Denied', err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Handle Pause Shift (Break)
  const handlePauseShift = () => {
    const active = todayData?.activeRecord;
    if (!active) return;

    Alert.alert(
      'Pause Shift for Break',
      'Pause your current session? All hours and earnings logged up to this moment will be saved. You can resume anytime.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Pause Shift',
          onPress: async () => {
            try {
              setActionLoading(true);
              const res = await attendanceService.clockOut({
                recordId: active.id,
                clockInTime: active.clock_in_time,
                officeLat,
                officeLng,
                geofenceRadius,
                salaryProfile: userProfile,
                notes: 'Shift Paused (Break)',
              });
              await loadData();
              Alert.alert(
                'Shift Paused',
                `Session interval of ${res.record.total_hours} hrs ($${res.record.calculated_earnings}) has been saved to your daily total.`
              );
            } catch (err) {
              Alert.alert('Action Failed', err.message);
            } finally {
              setActionLoading(false);
            }
          },
        },
      ]
    );
  };

  // Handle Complete / Clock Out Session
  const handleClockOut = () => {
    const active = todayData?.activeRecord;
    if (!active) return;

    Alert.alert(
      'Clock Out / End Session',
      'Are you sure you want to clock out? (If needed, you can always resume or start another session later today).',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clock Out',
          onPress: async () => {
            try {
              setActionLoading(true);
              const res = await attendanceService.clockOut({
                recordId: active.id,
                clockInTime: active.clock_in_time,
                officeLat,
                officeLng,
                geofenceRadius,
                salaryProfile: userProfile,
                notes: 'Clocked Out',
              });
              await loadData();
              if (res.isWithinPerimeter) {
                Alert.alert(
                  'Clock-Out Confirmed',
                  `Session hours: ${res.record.total_hours} hrs. Pay logged: $${res.record.calculated_earnings}.`
                );
              } else {
                Alert.alert(
                  'Clock-Out Logged Outside Perimeter',
                  `Notice: You clocked out ${res.distance}m away from the office. Location and timestamp have been saved for admin verification.`
                );
              }
            } catch (err) {
              Alert.alert('Clock-Out Failed', err.message);
            } finally {
              setActionLoading(false);
            }
          },
        },
      ]
    );
  };

  // Open Regularization Modal for a specific session
  const openRegularizeModal = (sessionRecord) => {
    setRegRecordId(sessionRecord.id);
    setRegClockInTime(sessionRecord.clock_in_time);
    setRegModalVisible(true);
  };

  // Submit Regularization
  const handleRegularizeSubmit = async () => {
    if (!regTimeInput || !regReason) {
      Alert.alert('Missing Information', 'Please provide your actual leave time and reason.');
      return;
    }

    try {
      setActionLoading(true);
      const todayStr = new Date().toISOString().split('T')[0];
      const targetTime = new Date(`${todayStr}T${regTimeInput}:00`);

      if (isNaN(targetTime.getTime())) {
        Alert.alert('Invalid Format', 'Please enter time in 24-hour format (e.g. 18:30 for 6:30 PM).');
        return;
      }

      await attendanceService.submitRegularizationRequest({
        recordId: regRecordId,
        userId: userProfile.id,
        orgId: userProfile.org_id,
        clockInTime: regClockInTime,
        actualLeaveTime: targetTime,
        reason: regReason,
      });

      setRegModalVisible(false);
      setRegTimeInput('');
      setRegReason('');
      Alert.alert('Request Submitted', 'Your time regularization request has been submitted to Admin for approval.');
      loadData();
    } catch (err) {
      Alert.alert('Submission Failed', err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Toggle expanding a past history date's breakdown
  const toggleHistoryDay = (dateStr) => {
    setExpandedHistoryDays((prev) => ({
      ...prev,
      [dateStr]: !prev[dateStr],
    }));
  };

  // Live active session metrics
  const liveSessionHours = elapsedSeconds / 3600;
  const liveSessionEarnings = calculateEarnings({
    salaryType: userProfile.salary_type,
    hourlyRate: userProfile.hourly_rate,
    salaryAmount: userProfile.salary_amount,
    hoursWorked: liveSessionHours,
  });

  // Cumulative daily totals across all sessions today
  const completedTodayHours = todayData?.completedHours || 0;
  const completedTodayEarnings = todayData?.completedEarnings || 0;
  const isShiftActive = !!todayData?.isShiftActive;
  const activeRecord = todayData?.activeRecord || null;
  const todayRecords = todayData?.records || [];

  const cumulativeDailyHours = isShiftActive
    ? completedTodayHours + liveSessionHours
    : completedTodayHours;

  const cumulativeDailyEarnings = isShiftActive
    ? completedTodayEarnings + liveSessionEarnings
    : completedTodayEarnings;

  // Month-to-date total stats
  const totalMonthHours = history.reduce((acc, cur) => acc + (Number(cur.totalHours) || 0), 0);
  const totalMonthEarnings = history.reduce((acc, cur) => acc + (Number(cur.totalEarnings) || 0), 0);

  return (
    <ScrollView
      style={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadData} tintColor="#38BDF8" />}
    >
      {/* Top Header */}
      <View style={styles.topHeader}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <Text style={styles.greetingText} numberOfLines={1}>
            {userProfile.full_name}
          </Text>
          <Text style={styles.designationBadge}>
            {userProfile.designation} • {organization?.name}
          </Text>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
          <Text style={styles.logoutBtnText}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      {/* Quick Nav Bar */}
      <View style={styles.navRow}>
        <TouchableOpacity style={styles.navBtn} onPress={() => onNavigate('leaves')}>
          <Text style={styles.navBtnText}>Applications & Requests</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.navBtn} onPress={() => onNavigate('chat')}>
          <Text style={styles.navBtnText}>Team Chat</Text>
        </TouchableOpacity>
      </View>

      {/* Main Attendance Card */}
      <View style={styles.mainActionCard}>
        <Text style={styles.cardHeader}>Attendance Status</Text>

        {loading && !refreshing ? (
          <ActivityIndicator color="#38BDF8" size="large" style={{ marginVertical: 32 }} />
        ) : !todayData || todayRecords.length === 0 ? (
          // STATE 1: NOT CLOCKED IN TODAY YET
          <View style={styles.statusBox}>
            <View style={styles.badgeOff}>
              <View style={styles.dotOff} />
              <Text style={styles.badgeTextOff}>OFF DUTY • NOT CLOCKED IN</Text>
            </View>
            <Text style={styles.inactiveStatusText}>Ready to start your workday?</Text>
            <Text style={styles.geofenceNote}>
              Office perimeter check required ({geofenceRadius}m radius).
            </Text>
            <TouchableOpacity
              style={[styles.clockInBtn, actionLoading && styles.disabledBtn]}
              onPress={handleClockInOrResume}
              disabled={actionLoading}
            >
              {actionLoading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={styles.clockBtnText}>Start Shift (Clock In)</Text>
              )}
            </TouchableOpacity>
          </View>
        ) : isShiftActive ? (
          // STATE 2: ACTIVE SESSION IN PROGRESS
          <View style={styles.statusBox}>
            <View style={styles.badgeActive}>
              <View style={styles.dotActive} />
              <Text style={styles.badgeTextActive}>
                ACTIVE SHIFT • SESSION {todayRecords.length}
              </Text>
            </View>

            {/* Live Session Timer */}
            <Text style={styles.timerText}>{formatDuration(liveSessionHours)}</Text>
            <Text style={styles.clockedInAtText}>
              Interval started at{' '}
              {new Date(activeRecord.clock_in_time).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>

            {/* Cumulative Daily Overview Box */}
            <View style={styles.dailyAccumulatorCard}>
              <Text style={styles.accumulatorTitle}>TODAY'S CONSOLIDATED TOTALS</Text>
              <View style={styles.accumulatorRow}>
                <View style={styles.accumulatorItem}>
                  <Text style={styles.accumulatorVal}>
                    {cumulativeDailyHours.toFixed(2)} hrs
                  </Text>
                  <Text style={styles.accumulatorLabel}>Total Hours Today</Text>
                </View>
                <View style={styles.accumulatorDivider} />
                <View style={styles.accumulatorItem}>
                  <Text style={[styles.accumulatorVal, { color: '#10B981' }]}>
                    ${Number(cumulativeDailyEarnings).toFixed(2)}
                  </Text>
                  <Text style={styles.accumulatorLabel}>Total Pay Today</Text>
                </View>
              </View>
              <Text style={styles.salaryTypeDetail}>
                Compensation:{' '}
                {userProfile.salary_type === 'hourly'
                  ? `$${userProfile.hourly_rate}/hr`
                  : `${userProfile.salary_type} scheme`}
              </Text>
            </View>

            {/* Action Buttons: Pause & Clock Out */}
            <View style={styles.activeActionsRow}>
              <TouchableOpacity
                style={[styles.pauseBtn, actionLoading && styles.disabledBtn]}
                onPress={handlePauseShift}
                disabled={actionLoading}
              >
                <Text style={styles.pauseBtnText}>Pause Shift</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.clockOutBtn, actionLoading && styles.disabledBtn]}
                onPress={handleClockOut}
                disabled={actionLoading}
              >
                <Text style={styles.clockOutBtnText}>Clock Out</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          // STATE 3: SHIFT PAUSED / COMPLETED (WITH OPTION TO RESUME)
          <View style={styles.statusBox}>
            <View style={styles.badgePaused}>
              <View style={styles.dotPaused} />
              <Text style={styles.badgeTextPaused}>
                SHIFT PAUSED • {todayData.completedRecords?.length || 0} SESSIONS TODAY
              </Text>
            </View>

            {/* Daily Grand Total Highlight Box */}
            <View style={styles.dailySummaryHighlightCard}>
              <Text style={styles.accumulatorTitle}>OVERALL TODAY SUMMARY</Text>
              <View style={styles.accumulatorRow}>
                <View style={styles.accumulatorItem}>
                  <Text style={styles.accumulatorVal}>{completedTodayHours.toFixed(2)} hrs</Text>
                  <Text style={styles.accumulatorLabel}>Total Hours Logged</Text>
                </View>
                <View style={styles.accumulatorDivider} />
                <View style={styles.accumulatorItem}>
                  <Text style={[styles.accumulatorVal, { color: '#10B981' }]}>
                    ${Number(completedTodayEarnings).toFixed(2)}
                  </Text>
                  <Text style={styles.accumulatorLabel}>Gross Pay Today</Text>
                </View>
              </View>
            </View>

            {/* Resume / Start Another Session Button */}
            <TouchableOpacity
              style={[styles.resumeBtn, actionLoading && styles.disabledBtn]}
              onPress={handleClockInOrResume}
              disabled={actionLoading}
            >
              {actionLoading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={styles.resumeBtnText}>Resume Shift</Text>
              )}
            </TouchableOpacity>

            <Text style={styles.resumeHelpText}>
              Need to resume work? Tap Resume Shift to start another session. All intervals today are automatically consolidated.
            </Text>
          </View>
        )}

        {/* TODAY'S DETAILED SHIFT LOG */}
        {todayRecords.length > 0 && (
          <View style={styles.todaySessionsContainer}>
            <Text style={styles.breakdownHeader}>
              Today's Shift Log ({todayRecords.length} interval{todayRecords.length > 1 ? 's' : ''})
            </Text>
            {todayRecords.map((session, idx) => {
              const inTime = new Date(session.clock_in_time).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
              const outTime = session.clock_out_time
                ? new Date(session.clock_out_time).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'In Progress';

              const hours =
                session.status === 'in_progress'
                  ? liveSessionHours.toFixed(2)
                  : Number(session.total_hours || 0).toFixed(2);

              const earnings =
                session.status === 'in_progress'
                  ? Math.round(liveSessionEarnings).toLocaleString()
                  : Math.round(Number(session.calculated_earnings || 0)).toLocaleString();

              return (
                <View key={session.id || idx} style={styles.sessionItemCard}>
                  <View style={styles.sessionItemTop}>
                    <View style={styles.sessionBadgeRow}>
                      <Text style={styles.sessionIdxBadge}>Interval #{idx + 1}</Text>
                      {session.status === 'in_progress' ? (
                        <Text style={styles.sessionStatusActive}>In Progress</Text>
                      ) : (
                        <Text style={styles.sessionStatusDone}>Completed</Text>
                      )}
                    </View>
                    <Text style={styles.sessionEarnings}>${earnings}</Text>
                  </View>

                  <View style={styles.sessionItemDetails}>
                    <Text style={styles.sessionTimes}>
                      {inTime} – {outTime}
                    </Text>
                    <Text style={styles.sessionHoursBadge}>{hours} hrs</Text>
                  </View>

                  {session.clock_out_time && !session.clock_out_within_radius && (
                    <Text style={styles.outOfBoundsBadge}>
                      Logged outside office perimeter (Audited)
                    </Text>
                  )}

                  {session.status === 'auto_clocked_out' && (
                    <View style={styles.autoTagRow}>
                      <Text style={styles.autoTagText}>Auto-closed at closing time</Text>
                      <TouchableOpacity
                        style={styles.adjustSmallBtn}
                        onPress={() => openRegularizeModal(session)}
                      >
                        <Text style={styles.adjustSmallBtnText}>Adjust Time</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Month-to-Date Stats Card */}
      <View style={styles.monthStatsCard}>
        <Text style={styles.monthCardTitle}>Month-to-Date Summary</Text>
        <View style={styles.monthStatsRow}>
          <View style={styles.monthStatBox}>
            <Text style={styles.statNumber}>{totalMonthHours.toFixed(1)} hrs</Text>
            <Text style={styles.statLabel}>Total Hours Worked</Text>
          </View>
          <View style={styles.monthStatBox}>
            <Text style={[styles.statNumber, { color: '#10B981' }]}>
              ${Number(totalMonthEarnings).toFixed(2)}
            </Text>
            <Text style={styles.statLabel}>Gross Earned Pay</Text>
          </View>
        </View>
      </View>

      {/* Recent Attendance History */}
      <View style={styles.historySection}>
        <Text style={styles.historyHeader}>Recent Attendance History</Text>
        {history.length === 0 ? (
          <Text style={styles.emptyText}>No previous attendance records found.</Text>
        ) : (
          history.map((day) => {
            const isExpanded = !!expandedHistoryDays[day.date];
            return (
              <View key={day.date} style={styles.historyDayCard}>
                <TouchableOpacity
                  style={styles.historyDayHeader}
                  onPress={() => toggleHistoryDay(day.date)}
                  activeOpacity={0.7}
                >
                  <View>
                    <Text style={styles.historyDate}>{day.date}</Text>
                    <Text style={styles.historySub}>
                      {day.sessionCount} session{day.sessionCount > 1 ? 's' : ''} •{' '}
                      {isExpanded ? 'Hide intervals' : 'View intervals'}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.historyHours}>{day.totalHours} hrs</Text>
                    <Text style={styles.historyPay}>${Number(day.totalEarnings).toFixed(2)}</Text>
                  </View>
                </TouchableOpacity>

                {/* Expanded Session Breakdown for this past day */}
                {isExpanded && (
                  <View style={styles.historyBreakdownList}>
                    {day.sessions.map((sess, sIdx) => (
                      <View key={sess.id || sIdx} style={styles.historySessionRow}>
                        <View>
                          <Text style={styles.historySessionLabel}>Interval #{sIdx + 1}</Text>
                          <Text style={styles.historySessionTimes}>
                            {sess.clock_in_time
                              ? new Date(sess.clock_in_time).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '--'}{' '}
                            –{' '}
                            {sess.clock_out_time
                              ? new Date(sess.clock_out_time).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : 'Ongoing'}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={styles.historySessionHours}>{sess.total_hours || 0} hrs</Text>
                          <Text style={styles.historySessionPay}>
                            ${Number(sess.calculated_earnings || 0).toFixed(2)}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>

      {/* Regularization Modal */}
      <Modal visible={regModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Adjust Actual Leave Time</Text>
            <Text style={styles.modalDescription}>
              If your shift concluded at a different time, provide the exact departure timestamp. Your current GPS location is audited with the submission.
            </Text>

            <TextInput
              placeholder="Actual Time in 24hr format (e.g. 17:45)"
              placeholderTextColor="#64748B"
              style={styles.modalInput}
              value={regTimeInput}
              onChangeText={setRegTimeInput}
            />

            <TextInput
              placeholder="Reason for adjustment"
              placeholderTextColor="#64748B"
              style={[styles.modalInput, { height: 80 }]}
              multiline
              value={regReason}
              onChangeText={setRegReason}
            />

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setRegModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleRegularizeSubmit}
                disabled={actionLoading}
              >
                {actionLoading ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <Text style={styles.modalSubmitText}>Submit</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0F1D',
    padding: 16,
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 20) + 8 : 38,
    marginBottom: 16,
  },
  greetingText: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  designationBadge: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  logoutBtn: {
    backgroundColor: '#1E293B',
    paddingVertical: 7,
    paddingHorizontal: 13,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  logoutBtnText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  navRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  navBtn: {
    flex: 1,
    backgroundColor: '#141D2F',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    borderColor: '#243247',
    borderWidth: 1,
  },
  navBtnText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '600',
  },
  mainActionCard: {
    backgroundColor: '#141D2F',
    borderRadius: 16,
    padding: 18,
    borderColor: '#243247',
    borderWidth: 1,
    marginBottom: 16,
  },
  cardHeader: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 14,
  },
  statusBox: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  badgeOff: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 20,
    marginBottom: 10,
    gap: 6,
  },
  dotOff: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#94A3B8',
  },
  badgeTextOff: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  badgeActive: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#064E3B',
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 20,
    marginBottom: 8,
    gap: 6,
  },
  dotActive: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#34D399',
  },
  badgeTextActive: {
    color: '#34D399',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  badgePaused: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#451A03',
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 20,
    marginBottom: 10,
    gap: 6,
  },
  dotPaused: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#F59E0B',
  },
  badgeTextPaused: {
    color: '#FBBF24',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  inactiveStatusText: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 6,
  },
  geofenceNote: {
    color: '#64748B',
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 18,
  },
  clockInBtn: {
    backgroundColor: '#10B981',
    width: '100%',
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
  },
  clockBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  disabledBtn: {
    opacity: 0.6,
  },
  timerText: {
    color: '#F8FAFC',
    fontSize: 42,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.5,
  },
  clockedInAtText: {
    color: '#64748B',
    fontSize: 12,
    marginTop: 4,
    marginBottom: 12,
  },
  dailyAccumulatorCard: {
    backgroundColor: '#0B1120',
    borderColor: '#243247',
    borderWidth: 1,
    borderRadius: 12,
    width: '100%',
    padding: 14,
    alignItems: 'center',
    marginVertical: 10,
  },
  dailySummaryHighlightCard: {
    backgroundColor: '#0B1120',
    borderColor: '#243247',
    borderWidth: 1,
    borderRadius: 12,
    width: '100%',
    padding: 14,
    alignItems: 'center',
    marginVertical: 10,
  },
  accumulatorTitle: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  accumulatorRow: {
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  accumulatorItem: {
    alignItems: 'center',
    flex: 1,
  },
  accumulatorVal: {
    color: '#38BDF8',
    fontSize: 20,
    fontWeight: '700',
  },
  accumulatorLabel: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },
  accumulatorDivider: {
    width: 1,
    height: 32,
    backgroundColor: '#243247',
  },
  salaryTypeDetail: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 8,
  },
  activeActionsRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
    marginTop: 10,
  },
  pauseBtn: {
    flex: 1,
    backgroundColor: '#D97706',
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  pauseBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  clockOutBtn: {
    flex: 1,
    backgroundColor: '#DC2626',
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
  },
  clockOutBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  resumeBtn: {
    backgroundColor: '#0284C7',
    width: '100%',
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 6,
  },
  resumeBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  resumeHelpText: {
    color: '#64748B',
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 10,
    paddingHorizontal: 8,
  },
  todaySessionsContainer: {
    marginTop: 16,
    borderTopColor: '#243247',
    borderTopWidth: 1,
    paddingTop: 14,
  },
  breakdownHeader: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  sessionItemCard: {
    backgroundColor: '#0B1120',
    borderColor: '#243247',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
  sessionItemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  sessionBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sessionIdxBadge: {
    backgroundColor: '#1E293B',
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '700',
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 4,
  },
  sessionStatusActive: {
    color: '#34D399',
    fontSize: 11,
    fontWeight: '600',
  },
  sessionStatusDone: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '500',
  },
  sessionEarnings: {
    color: '#10B981',
    fontSize: 13,
    fontWeight: '700',
  },
  sessionItemDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sessionTimes: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '500',
  },
  sessionHoursBadge: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
  },
  outOfBoundsBadge: {
    color: '#F87171',
    fontSize: 11,
    marginTop: 6,
  },
  autoTagRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#3B2A10',
    padding: 8,
    borderRadius: 6,
    marginTop: 8,
  },
  autoTagText: {
    color: '#FDE68A',
    fontSize: 11,
    flex: 1,
  },
  adjustSmallBtn: {
    backgroundColor: '#F59E0B',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
  },
  adjustSmallBtnText: {
    color: '#0F172A',
    fontSize: 10,
    fontWeight: '700',
  },
  monthStatsCard: {
    backgroundColor: '#141D2F',
    borderRadius: 16,
    padding: 18,
    borderColor: '#243247',
    borderWidth: 1,
    marginBottom: 16,
  },
  monthCardTitle: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  monthStatsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  monthStatBox: {
    flex: 1,
    backgroundColor: '#0B1120',
    borderRadius: 12,
    padding: 14,
    borderColor: '#243247',
    borderWidth: 1,
  },
  statNumber: {
    color: '#38BDF8',
    fontSize: 18,
    fontWeight: '700',
  },
  statLabel: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 3,
  },
  historySection: {
    backgroundColor: '#141D2F',
    borderRadius: 16,
    padding: 18,
    borderColor: '#243247',
    borderWidth: 1,
    marginBottom: 40,
  },
  historyHeader: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  emptyText: {
    color: '#64748B',
    fontSize: 13,
    textAlign: 'center',
    marginVertical: 14,
  },
  historyDayCard: {
    borderBottomColor: '#243247',
    borderBottomWidth: 1,
    paddingVertical: 12,
  },
  historyDayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  historyDate: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '600',
  },
  historySub: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 2,
  },
  historyHours: {
    color: '#38BDF8',
    fontSize: 14,
    fontWeight: '700',
  },
  historyPay: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '600',
  },
  historyBreakdownList: {
    backgroundColor: '#0B1120',
    borderRadius: 8,
    padding: 10,
    marginTop: 8,
    gap: 8,
  },
  historySessionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomColor: '#1E293B',
    borderBottomWidth: 1,
    paddingBottom: 6,
  },
  historySessionLabel: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '600',
  },
  historySessionTimes: {
    color: '#94A3B8',
    fontSize: 11,
  },
  historySessionHours: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
  },
  historySessionPay: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: '#141D2F',
    borderRadius: 16,
    padding: 20,
    borderColor: '#243247',
    borderWidth: 1,
  },
  modalTitle: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 8,
  },
  modalDescription: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 14,
  },
  modalInput: {
    backgroundColor: '#0B1120',
    borderColor: '#243247',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    color: '#F8FAFC',
    fontSize: 14,
    marginBottom: 12,
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: '#1E293B',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
  },
  modalCancelText: {
    color: '#CBD5E1',
    fontWeight: '600',
  },
  modalSubmitBtn: {
    flex: 1,
    backgroundColor: '#0284C7',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  modalSubmitText: {
    color: '#FFF',
    fontWeight: '700',
  },
});
