import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Platform,
  StatusBar,
  Modal,
} from 'react-native';
import { supabase } from '../config/supabase';
import CalendarPickerModal from '../components/CalendarPickerModal';
import {
  APPLICATION_TYPES,
  APPLICATION_PURPOSES,
  parseApplicationDetails,
  formatApplicationReason,
  formatReadableDate,
} from '../utils/requestUtils';

export default function LeaveRequestsScreen({ userProfile, onBack }) {
  const isAdmin = userProfile.role === 'admin';
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Form states (for Employee)
  const [reqType, setReqType] = useState('leave'); // 'leave' | 'late_arrival' | 'half_day' | 'clockout_regularization'
  const [purpose, setPurpose] = useState(APPLICATION_PURPOSES[0]);
  const [purposeModalVisible, setPurposeModalVisible] = useState(false);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');

  // Remarks input for admin review
  const [remarks, setRemarks] = useState({});

  const loadRequests = async () => {
    try {
      setLoading(true);
      let query = supabase
        .from('leave_and_regularization_requests')
        .select(`
          *,
          profiles:user_id (full_name, designation, email)
        `)
        .eq('org_id', userProfile.org_id)
        .order('created_at', { ascending: false });

      // Employees only see their own requests
      if (!isAdmin) {
        query = query.eq('user_id', userProfile.id);
      }

      const { data, error } = await query;
      if (error) throw error;
      setRequests(data || []);
    } catch (err) {
      console.log('Error loading requests:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadRequests();

    // Realtime subscription for requests
    const channel = supabase
      .channel(`public:leave_requests:org:${userProfile.org_id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'leave_and_regularization_requests',
          filter: `org_id=eq.${userProfile.org_id}`,
        },
        () => {
          loadRequests();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Submit Application (Employee)
  const handleSubmitApplication = async () => {
    if (!subject.trim()) {
      Alert.alert('Subject Required', 'Please enter a title or subject for your application.');
      return;
    }
    if (!description.trim()) {
      Alert.alert('Reason Required', 'Please provide a detailed reason or justification.');
      return;
    }

    const submissionNow = new Date();
    const formattedReason = formatApplicationReason({
      subject: subject.trim(),
      purpose,
      description: description.trim(),
    });

    try {
      setSubmitting(true);
      const { error } = await supabase
        .from('leave_and_regularization_requests')
        .insert({
          user_id: userProfile.id,
          org_id: userProfile.org_id,
          type: reqType,
          date: selectedDate,
          reason: formattedReason,
          status: 'pending',
        });

      if (error) throw error;

      const timeFormatted = submissionNow.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      setSubject('');
      setDescription('');
      Alert.alert(
        'Application Submitted',
        `Your request was logged at ${timeFormatted} for ${formatReadableDate(selectedDate)}. Management has been notified.`
      );
      loadRequests();
    } catch (err) {
      Alert.alert('Submission Error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Review Application (Approve or Reject)
  const handleReview = async (requestId, status) => {
    try {
      const reviewerNote = remarks[requestId] || (status === 'approved' ? 'Approved by Admin' : 'Rejected by Admin');
      const { error } = await supabase
        .from('leave_and_regularization_requests')
        .update({
          status,
          admin_remarks: reviewerNote,
          reviewed_by: userProfile.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', requestId);

      if (error) throw error;
      Alert.alert('Review Complete', `Request has been marked as ${status}.`);
      loadRequests();
    } catch (err) {
      Alert.alert('Review Error', err.message);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <TouchableOpacity style={styles.backBtn} onPress={onBack}>
          <Text style={styles.backBtnText}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>
          {isAdmin ? 'Applications & Requests' : 'Submit Application'}
        </Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadRequests} tintColor="#38BDF8" />}
      >
        {/* EMPLOYEE APPLICATION FORM */}
        {!isAdmin && (
          <View style={styles.formCard}>
            <Text style={styles.cardHeader}>Submit Leave or Absence Request</Text>
            <Text style={styles.privateNotice}>
              Your application timestamp will be permanently logged and delivered directly to workspace management.
            </Text>

            {/* 1. APPLICATION TYPE SELECTOR */}
            <Text style={styles.label}>Application Type:</Text>
            <View style={styles.pillRow}>
              {APPLICATION_TYPES.map((item) => (
                <TouchableOpacity
                  key={item.val}
                  style={[styles.pill, reqType === item.val && styles.pillActive]}
                  onPress={() => setReqType(item.val)}
                >
                  <Text style={[styles.pillText, reqType === item.val && styles.pillTextActive]}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* 2. PURPOSE / REASON CATEGORY DROPDOWN */}
            <Text style={styles.label}>Application Purpose / Category:</Text>
            <TouchableOpacity
              style={styles.dropdownBtn}
              onPress={() => setPurposeModalVisible(true)}
              activeOpacity={0.7}
            >
              <Text style={styles.dropdownText}>{purpose}</Text>
              <Text style={styles.dropdownArrow}>▼</Text>
            </TouchableOpacity>

            {/* 3. CALENDAR DATE PICKER */}
            <Text style={styles.label}>Target Leave / Request Date:</Text>
            <TouchableOpacity
              style={styles.datePickerBtn}
              onPress={() => setCalendarVisible(true)}
              activeOpacity={0.7}
            >
              <View style={styles.datePickerContent}>
                <Text style={styles.datePickerIcon}>📅</Text>
                <View>
                  <Text style={styles.datePickerMainText}>
                    {formatReadableDate(selectedDate)}
                  </Text>
                  <Text style={styles.datePickerSubText}>
                    ISO: {selectedDate} (Tap to change date in calendar)
                  </Text>
                </View>
              </View>
              <View style={styles.dateChangeBadge}>
                <Text style={styles.dateChangeBadgeText}>Pick Date</Text>
              </View>
            </TouchableOpacity>

            {/* 4. CUSTOM APPLICATION SUBJECT / TITLE */}
            <Text style={styles.label}>Application Subject / Title:</Text>
            <TextInput
              style={styles.input}
              value={subject}
              onChangeText={setSubject}
              placeholder="e.g. Urgent Dental Visit, Sister's Wedding, Fever..."
              placeholderTextColor="#64748B"
            />

            {/* 5. REASON & JUSTIFICATION DESCRIPTION */}
            <Text style={styles.label}>Detailed Reason / Explanation:</Text>
            <TextInput
              style={[styles.input, { height: 85, textAlignVertical: 'top' }]}
              multiline
              value={description}
              onChangeText={setDescription}
              placeholder="Provide complete explanation or handover details..."
              placeholderTextColor="#64748B"
            />

            {/* SUBMIT BUTTON */}
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleSubmitApplication}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Submit Application</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* APPLICATION HISTORY LIST */}
        <View style={styles.listSection}>
          <Text style={styles.listHeader}>
            {isAdmin ? 'Incoming Applications' : 'Your Application History'} ({requests.length})
          </Text>

          {loading && !refreshing ? (
            <ActivityIndicator color="#38BDF8" size="large" style={{ marginTop: 24 }} />
          ) : requests.length === 0 ? (
            <Text style={styles.emptyText}>No applications logged yet.</Text>
          ) : (
            requests.map((item) => {
              const details = parseApplicationDetails(item.reason, item.created_at);
              return (
                <View key={item.id} style={styles.requestCard}>
                  {/* Top Row: Subject & Status */}
                  <View style={styles.reqTopRow}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={styles.reqSubject} numberOfLines={2}>
                        {details.subject || item.type.replace('_', ' ').toUpperCase()}
                      </Text>
                      {isAdmin && (
                        <Text style={styles.senderName}>
                          {item.profiles?.full_name} • {item.profiles?.designation}
                        </Text>
                      )}
                    </View>
                    <View
                      style={[
                        styles.statusBadge,
                        item.status === 'approved' && styles.statusApproved,
                        item.status === 'rejected' && styles.statusRejected,
                        item.status === 'pending' && styles.statusPending,
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusText,
                          item.status === 'approved' && { color: '#34D399' },
                          item.status === 'rejected' && { color: '#F87171' },
                          item.status === 'pending' && { color: '#FDE68A' },
                        ]}
                      >
                        {item.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  {/* Badges: Type & Category Purpose */}
                  <View style={styles.badgeRow}>
                    <View style={styles.typeBadge}>
                      <Text style={styles.typeBadgeText}>
                        {item.type.replace('_', ' ').toUpperCase()}
                      </Text>
                    </View>
                    {details.purpose ? (
                      <View style={styles.purposeBadge}>
                        <Text style={styles.purposeBadgeText}>{details.purpose}</Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Target Date */}
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Target Date:</Text>
                    <Text style={styles.metaVal}>{formatReadableDate(item.date)}</Text>
                  </View>

                  {/* Submission Timestamp */}
                  {details.submittedTimeFormatted ? (
                    <View style={styles.metaRow}>
                      <Text style={styles.metaLabel}>Submitted At:</Text>
                      <Text style={styles.submissionTimeVal}>{details.submittedTimeFormatted}</Text>
                    </View>
                  ) : null}

                  {/* Description Details */}
                  <Text style={styles.reqDescription}>
                    {details.description}
                  </Text>

                  {/* Admin Remarks if reviewed */}
                  {item.admin_remarks && (
                    <View style={styles.remarksBox}>
                      <Text style={styles.remarksLabel}>Management Note:</Text>
                      <Text style={styles.remarksText}>{item.admin_remarks}</Text>
                    </View>
                  )}

                  {/* Admin 1-Tap Review Actions */}
                  {isAdmin && item.status === 'pending' && (
                    <View style={styles.adminActionArea}>
                      <TextInput
                        style={styles.smallInput}
                        placeholder="Optional remarks / note..."
                        placeholderTextColor="#64748B"
                        value={remarks[item.id] || ''}
                        onChangeText={(val) => setRemarks({ ...remarks, [item.id]: val })}
                      />
                      <View style={styles.btnRow}>
                        <TouchableOpacity
                          style={styles.approveBtn}
                          onPress={() => handleReview(item.id, 'approved')}
                        >
                          <Text style={styles.btnText}>Approve</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.rejectBtn}
                          onPress={() => handleReview(item.id, 'rejected')}
                        >
                          <Text style={styles.btnText}>Reject</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* INTERACTIVE CALENDAR MODAL */}
      <CalendarPickerModal
        visible={calendarVisible}
        selectedDate={selectedDate}
        onSelectDate={(newDate) => setSelectedDate(newDate)}
        onClose={() => setCalendarVisible(false)}
      />

      {/* PURPOSE DROPDOWN MODAL */}
      <Modal
        visible={purposeModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPurposeModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setPurposeModalVisible(false)}
        >
          <View style={styles.dropdownModalContent}>
            <Text style={styles.dropdownModalTitle}>Select Application Purpose</Text>
            {APPLICATION_PURPOSES.map((p) => (
              <TouchableOpacity
                key={p}
                style={[styles.dropdownItem, purpose === p && styles.dropdownItemActive]}
                onPress={() => {
                  setPurpose(p);
                  setPurposeModalVisible(false);
                }}
              >
                <Text style={[styles.dropdownItemText, purpose === p && styles.dropdownItemTextActive]}>
                  {p}
                </Text>
                {purpose === p && <Text style={styles.checkIcon}>✓</Text>}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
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
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 20) + 10 : 38,
    marginBottom: 16,
  },
  backBtn: {
    backgroundColor: '#1E293B',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  backBtnText: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '600',
  },
  title: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '700',
  },
  formCard: {
    backgroundColor: '#1E293B',
    borderRadius: 14,
    padding: 16,
    borderColor: '#334155',
    borderWidth: 1,
    marginBottom: 16,
  },
  cardHeader: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  privateNotice: {
    color: '#64748B',
    fontSize: 12,
    marginBottom: 14,
    lineHeight: 16,
  },
  label: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    marginTop: 4,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  pill: {
    backgroundColor: '#0F172A',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderColor: '#334155',
    borderWidth: 1,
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
    color: '#FFFFFF',
    fontWeight: '700',
  },
  dropdownBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 12,
  },
  dropdownText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '600',
  },
  dropdownArrow: {
    color: '#38BDF8',
    fontSize: 10,
  },
  datePickerBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    borderColor: '#0284C7',
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  datePickerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  datePickerIcon: {
    fontSize: 22,
  },
  datePickerMainText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  datePickerSubText: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 2,
  },
  dateChangeBadge: {
    backgroundColor: '#0284C7',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  dateChangeBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  input: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 14,
    marginBottom: 12,
  },
  primaryBtn: {
    backgroundColor: '#0284C7',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  listSection: {
    marginTop: 8,
  },
  listHeader: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  emptyText: {
    color: '#64748B',
    fontSize: 13,
    textAlign: 'center',
    marginVertical: 18,
  },
  requestCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 14,
    borderColor: '#334155',
    borderWidth: 1,
    marginBottom: 10,
  },
  reqTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  reqSubject: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  senderName: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  statusBadge: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  statusApproved: {
    backgroundColor: '#064E3B',
  },
  statusRejected: {
    backgroundColor: '#451A1A',
  },
  statusPending: {
    backgroundColor: '#451A03',
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginVertical: 6,
  },
  typeBadge: {
    backgroundColor: '#0F172A',
    borderColor: '#0284C7',
    borderWidth: 1,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  typeBadgeText: {
    color: '#38BDF8',
    fontSize: 10,
    fontWeight: '700',
  },
  purposeBadge: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  purposeBadgeText: {
    color: '#CBD5E1',
    fontSize: 10,
    fontWeight: '600',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  metaLabel: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '600',
  },
  metaVal: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
  },
  submissionTimeVal: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '700',
  },
  reqDescription: {
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 18,
    marginTop: 6,
  },
  remarksBox: {
    backgroundColor: '#0F172A',
    borderRadius: 8,
    padding: 8,
    marginTop: 8,
    borderColor: '#334155',
    borderWidth: 1,
  },
  remarksLabel: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '600',
    marginBottom: 2,
    textTransform: 'uppercase',
  },
  remarksText: {
    color: '#CBD5E1',
    fontSize: 11,
  },
  adminActionArea: {
    marginTop: 10,
    borderTopColor: '#334155',
    borderTopWidth: 1,
    paddingTop: 10,
  },
  smallInput: {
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
  btnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  approveBtn: {
    flex: 1,
    backgroundColor: '#10B981',
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
  },
  rejectBtn: {
    flex: 1,
    backgroundColor: '#DC2626',
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
  },
  btnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    padding: 20,
  },
  dropdownModalContent: {
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 16,
    borderColor: '#334155',
    borderWidth: 1,
  },
  dropdownModalTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 12,
    borderBottomColor: '#334155',
    borderBottomWidth: 1,
    paddingBottom: 8,
  },
  dropdownItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  dropdownItemActive: {
    backgroundColor: '#0284C7',
  },
  dropdownItemText: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '600',
  },
  dropdownItemTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  checkIcon: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
});
