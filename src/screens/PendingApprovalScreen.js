import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { supabase } from '../config/supabase';

export default function PendingApprovalScreen({
  type = 'employee',
  status = 'pending',
  orgName = '',
  userId = null,
  onRefresh,
  onLogout,
}) {
  const [checking, setChecking] = useState(false);

  const handleCheck = async () => {
    try {
      setChecking(true);
      await onRefresh();
    } catch (e) {
      Alert.alert('Status Check', e.message);
    } finally {
      setChecking(false);
    }
  };

  // Real-time automatic listener & gentle polling so screen unlocks immediately upon verification
  useEffect(() => {
    let channel = null;
    if (userId) {
      channel = supabase
        .channel(`public:profiles:status:${userId}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'profiles',
            filter: `id=eq.${userId}`,
          },
          (payload) => {
            if (payload.new && payload.new.status !== status) {
              onRefresh();
            }
          }
        )
        .subscribe();
    }

    // Auto-poll every 5 seconds as fallback
    const interval = setInterval(() => {
      onRefresh();
    }, 5000);

    return () => {
      if (channel) supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [userId, status]);

  const isOrg = type === 'org';
  const isRejected = status === 'rejected';
  const isDeactivated = status === 'deactivated';

  return (
    <View style={styles.container}>
      <View style={styles.contentBox}>
        {isRejected ? (
          <>
            <View style={[styles.statusIconCircle, { backgroundColor: '#451A1A', borderColor: '#EF4444' }]}>
              <Text style={[styles.iconText, { color: '#EF4444' }]}>✕</Text>
            </View>
            <Text style={[styles.title, { color: '#EF4444' }]}>Join Request Declined</Text>
            <Text style={styles.description}>
              Your request to join {orgName || 'the workspace'} was not approved. Please contact your company.
            </Text>
          </>
        ) : isDeactivated ? (
          <>
            <View style={[styles.statusIconCircle, { backgroundColor: '#451A03', borderColor: '#F59E0B' }]}>
              <Text style={[styles.iconText, { color: '#F59E0B' }]}>❚❚</Text>
            </View>
            <Text style={[styles.title, { color: '#F59E0B' }]}>Workspace Inactive</Text>
            <Text style={styles.description}>
              This workspace ({orgName}) is currently paused. Please contact support.
            </Text>
          </>
        ) : isOrg ? (
          <>
            <View style={[styles.statusIconCircle, { backgroundColor: '#1E293B', borderColor: '#38BDF8' }]}>
              <Text style={[styles.iconText, { color: '#38BDF8' }]}>●</Text>
            </View>
            <Text style={styles.title}>Workspace Under Review</Text>
            <Text style={styles.description}>
              Your workspace registration for <Text style={styles.highlight}>{orgName}</Text> has been submitted for review.
            </Text>
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>What happens next?</Text>
              <Text style={styles.infoText}>
                1. Your company details are being verified.
              </Text>
              <Text style={styles.infoText}>
                2. Once verified, your workspace dashboard will unlock automatically.
              </Text>
            </View>
          </>
        ) : (
          <>
            <View style={[styles.statusIconCircle, { backgroundColor: '#1E293B', borderColor: '#38BDF8' }]}>
              <Text style={[styles.iconText, { color: '#38BDF8' }]}>●</Text>
            </View>
            <Text style={styles.title}>Account Pending Verification</Text>
            <Text style={styles.description}>
              You have requested to join <Text style={styles.highlight}>{orgName}</Text>. Your request is currently waiting for verification.
            </Text>
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>What happens next?</Text>
              <Text style={styles.infoText}>
                1. Your workspace management will review your join request.
              </Text>
              <Text style={styles.infoText}>
                2. Once verified, your app will automatically activate.
              </Text>
            </View>
          </>
        )}

        <TouchableOpacity style={styles.refreshBtn} onPress={handleCheck} disabled={checking}>
          {checking ? (
            <ActivityIndicator color="#FFF" />
          ) : (
            <Text style={styles.refreshBtnText}>Check Status</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
          <Text style={styles.logoutBtnText}>Sign Out</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    padding: 20,
  },
  contentBox: {
    backgroundColor: '#1E293B',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    borderColor: '#334155',
    borderWidth: 1,
  },
  statusIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  iconText: {
    fontSize: 22,
    fontWeight: '700',
  },
  title: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
  description: {
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 20,
  },
  highlight: {
    color: '#38BDF8',
    fontWeight: '700',
  },
  infoCard: {
    backgroundColor: '#0F172A',
    borderRadius: 12,
    padding: 16,
    width: '100%',
    marginBottom: 20,
    borderColor: '#334155',
    borderWidth: 1,
  },
  infoTitle: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 8,
  },
  infoText: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 4,
  },
  refreshBtn: {
    backgroundColor: '#0284C7',
    paddingVertical: 14,
    borderRadius: 10,
    width: '100%',
    alignItems: 'center',
    marginBottom: 12,
  },
  refreshBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  logoutBtn: {
    backgroundColor: '#334155',
    paddingVertical: 12,
    borderRadius: 10,
    width: '100%',
    alignItems: 'center',
  },
  logoutBtnText: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '600',
  },
});
