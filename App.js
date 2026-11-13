import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ActivityIndicator, StatusBar, Alert } from 'react-native';
import { supabase } from './src/config/supabase';
import AuthScreen from './src/screens/AuthScreen';
import EmployeeDashboard from './src/screens/EmployeeDashboard';
import AdminDashboard from './src/screens/AdminDashboard';
import SuperAdminDashboard from './src/screens/SuperAdminDashboard';
import PendingApprovalScreen from './src/screens/PendingApprovalScreen';
import LeaveRequestsScreen from './src/screens/LeaveRequestsScreen';
import TeamChatScreen from './src/screens/TeamChatScreen';

export default function App() {
  const [session, setSession] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [organization, setOrganization] = useState(null);
  const [loading, setLoading] = useState(true);
  const [currentScreen, setCurrentScreen] = useState('dashboard'); // 'dashboard' | 'leaves' | 'chat'

  // Fetch full user profile & linked organization
  const fetchUserData = async (userId) => {
    try {
      const { data: profile, error: pErr } = await supabase
        .from('profiles')
        .select('*, organizations(*)')
        .eq('id', userId)
        .maybeSingle();

      if (profile) {
        setUserProfile(profile);
        setOrganization(profile.organizations);
      }
    } catch (err) {
      console.log('Error fetching user profile:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // 1. Check existing session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) {
        fetchUserData(session.user.id);
      } else {
        setLoading(false);
      }
    });

    // 2. Listen to auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) {
        fetchUserData(session.user.id);
      } else {
        setUserProfile(null);
        setOrganization(null);
        setCurrentScreen('dashboard');
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleLogout = async () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await supabase.auth.signOut();
        },
      },
    ]);
  };

  const handleOrgDeleted = async () => {
    await supabase.auth.signOut();
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
        <ActivityIndicator size="large" color="#38BDF8" />
      </View>
    );
  }

  // Not authenticated or profile not loaded yet
  if (!session || !userProfile) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
        <AuthScreen
          onAuthSuccess={(profile) => {
            setUserProfile(profile);
            setOrganization(profile.organizations);
          }}
        />
      </View>
    );
  }

  // 1. ROLE: SUPER ADMIN (SaaS Platform Owner)
  if (userProfile.role === 'superadmin') {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
        <SuperAdminDashboard
          userProfile={userProfile}
          onLogout={handleLogout}
        />
      </View>
    );
  }

  // 2. ROLE: ORGANIZATION ADMIN (Company Owner)
  if (userProfile.role === 'admin') {
    // Check Organization Approval Status
    if (organization?.status === 'pending') {
      return (
        <View style={styles.container}>
          <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
          <PendingApprovalScreen
            type="org"
            status="pending"
            orgName={organization?.name}
            userId={session?.user?.id}
            onRefresh={() => fetchUserData(session.user.id)}
            onLogout={handleLogout}
          />
        </View>
      );
    }

    if (organization?.status === 'deactivated') {
      return (
        <View style={styles.container}>
          <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
          <PendingApprovalScreen
            type="org"
            status="deactivated"
            orgName={organization?.name}
            userId={session?.user?.id}
            onRefresh={() => fetchUserData(session.user.id)}
            onLogout={handleLogout}
          />
        </View>
      );
    }

    // Sub-screens for Org Admin
    if (currentScreen === 'leaves') {
      return (
        <View style={styles.container}>
          <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
          <LeaveRequestsScreen
            userProfile={userProfile}
            onBack={() => setCurrentScreen('dashboard')}
          />
        </View>
      );
    }

    if (currentScreen === 'chat') {
      return (
        <View style={styles.container}>
          <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
          <TeamChatScreen
            userProfile={userProfile}
            organization={organization}
            onBack={() => setCurrentScreen('dashboard')}
          />
        </View>
      );
    }

    // Active Admin Dashboard
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
        <AdminDashboard
          userProfile={userProfile}
          organization={organization}
          onLogout={handleLogout}
          onNavigate={(screen) => setCurrentScreen(screen)}
          onOrgDeleted={handleOrgDeleted}
        />
      </View>
    );
  }

  // 3. ROLE: EMPLOYEE / STAFF
  if (userProfile.role === 'employee') {
    // Check Employee Approval Status by Org Admin
    if (userProfile.status === 'pending') {
      return (
        <View style={styles.container}>
          <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
          <PendingApprovalScreen
            type="employee"
            status="pending"
            orgName={organization?.name}
            userId={session?.user?.id}
            onRefresh={() => fetchUserData(session.user.id)}
            onLogout={handleLogout}
          />
        </View>
      );
    }

    if (userProfile.status === 'rejected') {
      return (
        <View style={styles.container}>
          <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
          <PendingApprovalScreen
            type="employee"
            status="rejected"
            orgName={organization?.name}
            userId={session?.user?.id}
            onRefresh={() => fetchUserData(session.user.id)}
            onLogout={handleLogout}
          />
        </View>
      );
    }

    // Sub-screens for Employee
    if (currentScreen === 'leaves') {
      return (
        <View style={styles.container}>
          <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
          <LeaveRequestsScreen
            userProfile={userProfile}
            onBack={() => setCurrentScreen('dashboard')}
          />
        </View>
      );
    }

    if (currentScreen === 'chat') {
      return (
        <View style={styles.container}>
          <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
          <TeamChatScreen
            userProfile={userProfile}
            organization={organization}
            onBack={() => setCurrentScreen('dashboard')}
          />
        </View>
      );
    }

    // Active Employee Dashboard
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
        <EmployeeDashboard
          userProfile={userProfile}
          organization={organization}
          onLogout={handleLogout}
          onNavigate={(screen) => setCurrentScreen(screen)}
        />
      </View>
    );
  }

  // Fallback
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
      <AuthScreen
        onAuthSuccess={(profile) => {
          setUserProfile(profile);
          setOrganization(profile.organizations);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#0F172A',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
