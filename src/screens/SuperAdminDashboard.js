import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Platform,
  StatusBar,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { superAdminService } from '../services/superAdminService';

export default function SuperAdminDashboard({ userProfile, onLogout }) {
  const [tab, setTab] = useState('pending'); // 'pending' | 'all' | 'stats'
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const [organizations, setOrganizations] = useState([]);
  const [stats, setStats] = useState({
    totalOrgs: 0,
    pendingOrgs: 0,
    activeOrgs: 0,
    totalEmployees: 0,
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [allOrgs, statData] = await Promise.all([
        superAdminService.getAllOrganizations(),
        superAdminService.getPlatformStats(),
      ]);
      setOrganizations(allOrgs);
      setStats(statData);
    } catch (err) {
      console.log('Error loading SuperAdmin data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Approve an organization
  const handleApproveOrg = async (org) => {
    try {
      setActionLoading(true);
      await superAdminService.updateOrganizationStatus(org.id, 'active');
      Alert.alert('Organization Approved!', `"${org.name}" is now ACTIVE. The Organization Admin can now log in and manage their team.`);
      loadData();
    } catch (err) {
      Alert.alert('Approval Failed', err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Toggle Deactivation
  const handleToggleStatus = async (org) => {
    const nextStatus = org.status === 'active' ? 'deactivated' : 'active';
    const actionLabel = nextStatus === 'active' ? 'Activate' : 'Deactivate';

    Alert.alert(
      `${actionLabel} Organization`,
      `Are you sure you want to ${actionLabel.toLowerCase()} "${org.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: actionLabel,
          style: nextStatus === 'active' ? 'default' : 'destructive',
          onPress: async () => {
            try {
              setActionLoading(true);
              await superAdminService.updateOrganizationStatus(org.id, nextStatus);
              Alert.alert('Status Updated', `"${org.name}" is now ${nextStatus.toUpperCase()}.`);
              loadData();
            } catch (err) {
              Alert.alert('Error', err.message);
            } finally {
              setActionLoading(false);
            }
          },
        },
      ]
    );
  };

  // Delete Organization permanently
  const handleDeleteOrg = (org) => {
    Alert.alert(
      'Delete Organization',
      `Permanently delete "${org.name}" and all associated staff accounts and attendance history?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Forever',
          style: 'destructive',
          onPress: async () => {
            try {
              setActionLoading(true);
              await superAdminService.deleteOrganization(org.id);
              Alert.alert('Deleted', `"${org.name}" has been removed from platform.`);
              loadData();
            } catch (err) {
              Alert.alert('Delete Failed', err.message);
            } finally {
              setActionLoading(false);
            }
          },
        },
      ]
    );
  };

  // Copy helper
  const copyToClipboard = async (text, label) => {
    await Clipboard.setStringAsync(text);
    Alert.alert('Copied', `${label} copied to clipboard: ${text}`);
  };

  const pendingOrgs = organizations.filter((o) => o.status === 'pending');
  const activeOrgs = organizations.filter((o) => o.status === 'active');
  const deactivatedOrgs = organizations.filter((o) => o.status === 'deactivated');

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={styles.topHeader}>
        <View>
          <Text style={styles.title}>SaaS Platform Owner</Text>
          <Text style={styles.subTitle}>Master Administration & Organization Approval</Text>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
          <Text style={styles.logoutBtnText}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      {/* KPI Cards Row */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiBox}>
          <Text style={styles.kpiVal}>{stats.totalOrgs}</Text>
          <Text style={styles.kpiLabel}>Total Orgs</Text>
        </View>
        <View style={[styles.kpiBox, { borderColor: '#F59E0B' }]}>
          <Text style={[styles.kpiVal, { color: '#F59E0B' }]}>{stats.pendingOrgs}</Text>
          <Text style={styles.kpiLabel}>Pending Review</Text>
        </View>
        <View style={[styles.kpiBox, { borderColor: '#10B981' }]}>
          <Text style={[styles.kpiVal, { color: '#10B981' }]}>{stats.activeOrgs}</Text>
          <Text style={styles.kpiLabel}>Active Workspaces</Text>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabItem, tab === 'pending' && styles.tabItemActive]}
          onPress={() => setTab('pending')}
        >
          <Text style={[styles.tabText, tab === 'pending' && styles.tabTextActive]}>
            Pending Review ({pendingOrgs.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabItem, tab === 'all' && styles.tabItemActive]}
          onPress={() => setTab('all')}
        >
          <Text style={[styles.tabText, tab === 'all' && styles.tabTextActive]}>
            All Orgs ({organizations.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadData} tintColor="#38BDF8" />}
      >
        {loading && !refreshing ? (
          <ActivityIndicator color="#38BDF8" size="large" style={{ marginTop: 40 }} />
        ) : tab === 'pending' ? (
          // PENDING APPROVAL TAB
          <View style={styles.section}>
            <Text style={styles.sectionHeader}>Organizations Awaiting Approval</Text>
            {pendingOrgs.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>No Pending Organizations</Text>
                <Text style={styles.emptySub}>All registered organizations have been reviewed.</Text>
              </View>
            ) : (
              pendingOrgs.map((org) => (
                <View key={org.id} style={styles.orgCardPending}>
                  <View style={styles.cardTopRow}>
                    <View>
                      <Text style={styles.orgName}>{org.name}</Text>
                      <TouchableOpacity
                        style={styles.codeRow}
                        onPress={() => copyToClipboard(org.org_code, 'Org Code')}
                      >
                        <Text style={styles.codeText}>Code: {org.org_code}</Text>
                        <Text style={styles.copyPill}>Copy</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={styles.pendingBadge}>
                      <Text style={styles.pendingBadgeText}>PENDING APPROVAL</Text>
                    </View>
                  </View>

                  <View style={styles.detailsBox}>
                    <Text style={styles.detailLabel}>Admin Name: <Text style={styles.detailVal}>{org.admin?.full_name || 'Owner'}</Text></Text>
                    <Text style={styles.detailLabel}>Admin Email: <Text style={styles.detailVal}>{org.admin?.email}</Text></Text>
                    {/* Password Recovery Assistance for Super Admin */}
                    <Text style={styles.detailLabel}>
                      Admin Password: <Text style={styles.detailSecret}>{org.admin_plain_pwd || org.admin?.plain_pwd || 'Encrypted'}</Text>
                    </Text>
                    <Text style={styles.detailLabel}>
                      Office Radius: <Text style={styles.detailVal}>{org.geofence_radius}m</Text>
                    </Text>
                  </View>

                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      style={styles.approveBtn}
                      onPress={() => handleApproveOrg(org)}
                      disabled={actionLoading}
                    >
                      <Text style={styles.approveBtnText}>Approve & Activate</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.declineBtn}
                      onPress={() => handleDeleteOrg(org)}
                      disabled={actionLoading}
                    >
                      <Text style={styles.declineBtnText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        ) : (
          // ALL ORGANIZATIONS TAB
          <View style={styles.section}>
            <Text style={styles.sectionHeader}>All Platform Organizations</Text>
            {organizations.map((org) => (
              <View key={org.id} style={styles.orgCard}>
                <View style={styles.cardTopRow}>
                  <View>
                    <Text style={styles.orgName}>{org.name}</Text>
                    <TouchableOpacity
                      style={styles.codeRow}
                      onPress={() => copyToClipboard(org.org_code, 'Org Code')}
                    >
                      <Text style={styles.codeText}>Code: {org.org_code}</Text>
                      <Text style={styles.copyPill}>Copy</Text>
                    </TouchableOpacity>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      org.status === 'active' && styles.statusActive,
                      org.status === 'pending' && styles.statusPending,
                      org.status === 'deactivated' && styles.statusDeactivated,
                    ]}
                  >
                    <Text style={styles.statusPillText}>{org.status.toUpperCase()}</Text>
                  </View>
                </View>

                <View style={styles.detailsBox}>
                  <Text style={styles.detailLabel}>Admin: <Text style={styles.detailVal}>{org.admin?.full_name} ({org.admin?.email})</Text></Text>
                  <Text style={styles.detailLabel}>
                    Admin Password: <Text style={styles.detailSecret}>{org.admin_plain_pwd || org.admin?.plain_pwd || 'Encrypted'}</Text>
                  </Text>
                </View>

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={[
                      styles.toggleStatusBtn,
                      org.status === 'active' ? styles.btnDeactivate : styles.btnActivate,
                    ]}
                    onPress={() => handleToggleStatus(org)}
                    disabled={actionLoading}
                  >
                    <Text style={styles.toggleBtnText}>
                      {org.status === 'active' ? '⏸ Deactivate' : '▶ Activate'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.deleteMiniBtn}
                    onPress={() => handleDeleteOrg(org)}
                    disabled={actionLoading}
                  >
                    <Text style={styles.deleteMiniBtnText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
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
    marginBottom: 16,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '800',
  },
  subTitle: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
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
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  kpiBox: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 12,
    borderColor: '#334155',
    borderWidth: 1,
    alignItems: 'center',
  },
  kpiVal: {
    color: '#38BDF8',
    fontSize: 20,
    fontWeight: '800',
  },
  kpiLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
    textAlign: 'center',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#1E293B',
    borderRadius: 10,
    padding: 4,
    marginBottom: 16,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
  },
  tabItemActive: {
    backgroundColor: '#0284C7',
  },
  tabText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  section: {
    marginBottom: 30,
  },
  sectionHeader: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 12,
  },
  emptyBox: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    borderColor: '#334155',
    borderWidth: 1,
  },
  emptyTitle: {
    color: '#10B981',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  emptySub: {
    color: '#64748B',
    fontSize: 12,
  },
  orgCardPending: {
    backgroundColor: '#1E293B',
    borderRadius: 14,
    padding: 16,
    borderColor: '#F59E0B',
    borderWidth: 1.5,
    marginBottom: 12,
  },
  orgCard: {
    backgroundColor: '#1E293B',
    borderRadius: 14,
    padding: 16,
    borderColor: '#334155',
    borderWidth: 1,
    marginBottom: 12,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  orgName: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '800',
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  codeText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
  },
  copyPill: {
    color: '#94A3B8',
    fontSize: 10,
    backgroundColor: '#0F172A',
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
    marginLeft: 6,
  },
  pendingBadge: {
    backgroundColor: '#78350F',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  pendingBadgeText: {
    color: '#FDE68A',
    fontSize: 10,
    fontWeight: '800',
  },
  statusPill: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  statusActive: {
    backgroundColor: '#064E3B',
  },
  statusPending: {
    backgroundColor: '#78350F',
  },
  statusDeactivated: {
    backgroundColor: '#451A1A',
  },
  statusPillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  detailsBox: {
    backgroundColor: '#0F172A',
    borderRadius: 10,
    padding: 10,
    marginVertical: 10,
    gap: 4,
  },
  detailLabel: {
    color: '#94A3B8',
    fontSize: 12,
  },
  detailVal: {
    color: '#F8FAFC',
    fontWeight: '600',
  },
  detailSecret: {
    color: '#38BDF8',
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  approveBtn: {
    flex: 2,
    backgroundColor: '#10B981',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  approveBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  declineBtn: {
    flex: 1,
    backgroundColor: '#7F1D1D',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  declineBtnText: {
    color: '#FCA5A5',
    fontWeight: '600',
    fontSize: 13,
  },
  toggleStatusBtn: {
    flex: 2,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnActivate: {
    backgroundColor: '#0284C7',
  },
  btnDeactivate: {
    backgroundColor: '#78350F',
  },
  toggleBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 12,
  },
  deleteMiniBtn: {
    flex: 1,
    backgroundColor: '#334155',
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
  },
  deleteMiniBtnText: {
    color: '#F87171',
    fontWeight: '600',
    fontSize: 12,
  },
});
