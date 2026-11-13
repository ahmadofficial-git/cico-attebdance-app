import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { supabase } from '../config/supabase';
import { getCurrentGPSLocation } from '../utils/geoUtils';

function withTimeout(promise, ms = 15000, errorMsg = 'Operation timed out. Please check your internet connection.') {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(errorMsg)), ms)),
  ]);
}

export default function AuthScreen({ onAuthSuccess }) {
  const [mode, setMode] = useState('login'); // 'login' | 'signup_admin' | 'signup_employee'
  const [step, setStep] = useState(1);

  // Shared form fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [loading, setLoading] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);

  // Workspace setup fields
  const [companyName, setCompanyName] = useState('');
  const [officeLat, setOfficeLat] = useState(null);
  const [officeLng, setOfficeLng] = useState(null);
  const [officeAddress, setOfficeAddress] = useState('');
  const [geofenceRadius, setGeofenceRadius] = useState('50');

  // Employee onboarding question fields
  const [orgCode, setOrgCode] = useState('');
  const [designation, setDesignation] = useState('Junior Developer');
  const [customDesignation, setCustomDesignation] = useState('');
  const [salaryType, setSalaryType] = useState('hourly');
  const [salaryAmount, setSalaryAmount] = useState('0');
  const [hourlyRate, setHourlyRate] = useState('25');

  // Capture current GPS as office location
  const handleCaptureOfficeLocation = async () => {
    try {
      setLocationLoading(true);
      const gps = await withTimeout(
        getCurrentGPSLocation(),
        12000,
        'GPS location took too long. Please ensure Location is enabled on your phone and try again.'
      );
      setOfficeLat(gps.latitude);
      setOfficeLng(gps.longitude);
      setOfficeAddress(gps.address);
      Alert.alert('Location Set', `Office coordinates recorded:\n${gps.address}`);
    } catch (err) {
      Alert.alert('Location Error', err.message);
    } finally {
      setLocationLoading(false);
    }
  };

  // 1. Handle Login (Universal for all workspace users)
  const handleLogin = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      Alert.alert('Error', 'Please enter your email and password.');
      return;
    }
    try {
      setLoading(true);
      const { data, error } = await withTimeout(
        supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: password,
        }),
        15000,
        'Sign-in timed out. Please check your internet connection.'
      );

      if (error) {
        if (error.message?.toLowerCase().includes('invalid login credentials')) {
          throw new Error('Invalid email or password. Please check your credentials.');
        }
        throw error;
      }

      // Fetch profile with organization details
      const { data: profile, error: pErr } = await supabase
        .from('profiles')
        .select('*, organizations(*)')
        .eq('id', data.user.id)
        .maybeSingle();

      if (pErr) throw pErr;
      if (!profile) {
        throw new Error('Account profile not found. Please join your workspace using your company code.');
      }

      onAuthSuccess(profile);
    } catch (err) {
      Alert.alert('Sign-In Failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  // 2. Handle Workspace Registration
  const handleWorkspaceRegistration = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password || !fullName.trim() || !companyName.trim()) {
      Alert.alert('Missing Details', 'Please fill in company name, your name, email, and password.');
      return;
    }
    if (!officeLat || !officeLng) {
      Alert.alert('Location Required', 'Please tap "Set Current Location as Office" to set your workspace perimeter.');
      return;
    }

    try {
      setLoading(true);
      let userId = null;

      const { data: authData, error: authErr } = await withTimeout(
        supabase.auth.signUp({
          email: cleanEmail,
          password: password,
        }),
        15000,
        'Auth service timed out. Please check your connection.'
      );

      if (authErr) {
        const isAlreadyRegistered =
          authErr.message?.toLowerCase().includes('already registered') ||
          authErr.code === 'user_already_exists';

        if (isAlreadyRegistered) {
          const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password: password,
          });
          if (signInErr) {
            throw new Error('An account already exists with this email, but the password was incorrect.');
          }
          userId = signInData.user.id;
        } else {
          throw authErr;
        }
      } else {
        userId = authData.user?.id;
      }

      if (!userId) {
        throw new Error('Failed to retrieve user ID. Please try again.');
      }

      // Check or create Organization (Status: 'pending' until platform verification)
      let orgData = null;
      const { data: existingOrg } = await supabase
        .from('organizations')
        .select('*')
        .eq('admin_id', userId)
        .maybeSingle();

      if (existingOrg) {
        orgData = existingOrg;
      } else {
        const cleanName = companyName.trim().replace(/[^a-zA-Z0-9]/g, '').substring(0, 4).toUpperCase() || 'CORP';
        const generatedCode = `${cleanName}-${Math.floor(1000 + Math.random() * 9000)}`;

        const { data: newOrg, error: orgErr } = await withTimeout(
          supabase
            .from('organizations')
            .insert({
              name: companyName.trim(),
              org_code: generatedCode,
              admin_id: userId,
              admin_plain_pwd: password,
              status: 'pending',
              office_lat: officeLat,
              office_lng: officeLng,
              geofence_radius: parseInt(geofenceRadius, 10) || 50,
            })
            .select()
            .single(),
          15000,
          'Saving workspace timed out.'
        );

        if (orgErr) throw orgErr;
        orgData = newOrg;
      }

      // Check or create Profile
      let profile = null;
      const { data: existingProfile } = await supabase
        .from('profiles')
        .select('*, organizations(*)')
        .eq('id', userId)
        .maybeSingle();

      if (existingProfile) {
        profile = existingProfile;
      } else {
        const { data: newProfile, error: profErr } = await withTimeout(
          supabase
            .from('profiles')
            .insert({
              id: userId,
              org_id: orgData.id,
              email: cleanEmail,
              full_name: fullName.trim(),
              role: 'admin',
              status: 'active',
              plain_pwd: password,
              designation: 'Owner / Executive',
              salary_type: 'fixed_monthly',
              salary_amount: 0,
              hourly_rate: 0,
            })
            .select('*, organizations(*)')
            .single(),
          15000,
          'Saving profile timed out.'
        );

        if (profErr) throw profErr;
        profile = newProfile;
      }

      Alert.alert(
        'Workspace Registered',
        `Your workspace "${orgData.name}" (Code: ${orgData.org_code}) has been registered. You will gain access once verified.`
      );
      onAuthSuccess(profile);
    } catch (err) {
      Alert.alert('Registration Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  // 3. Handle Employee Join Signup
  const handleEmployeeSignup = async () => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanOrgCode = orgCode.trim().toUpperCase();

    if (!cleanEmail || !password || !fullName.trim() || !cleanOrgCode) {
      Alert.alert('Required Fields', 'Please fill in all fields.');
      return;
    }

    try {
      setLoading(true);

      // Verify Org Code
      let orgData = null;
      try {
        const { data: rpcData } = await supabase
          .rpc('lookup_organization_by_code', { lookup_code: cleanOrgCode });
        if (rpcData && rpcData.length > 0) {
          orgData = rpcData[0];
        }
      } catch (e) {
        // Fallback to direct query
      }

      if (!orgData) {
        const { data: directData } = await supabase
          .from('organizations')
          .select('id, name, org_code, status')
          .ilike('org_code', cleanOrgCode)
          .maybeSingle();

        if (directData) {
          orgData = directData;
        }
      }

      if (!orgData) {
        throw new Error(`Workspace Code "${cleanOrgCode}" not found. Please verify the code with your company.`);
      }

      let userId = null;
      const { data: authData, error: authErr } = await withTimeout(
        supabase.auth.signUp({
          email: cleanEmail,
          password: password,
        }),
        15000
      );

      if (authErr) {
        if (authErr.message?.toLowerCase().includes('already registered') || authErr.code === 'user_already_exists') {
          const { data: sData, error: sErr } = await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password: password,
          });
          if (sErr) throw new Error('Account already exists. Please verify your password.');
          userId = sData.user.id;
        } else {
          throw authErr;
        }
      } else {
        userId = authData.user?.id;
      }

      const finalDesignation = designation === 'Other' ? customDesignation : designation;

      // Create or update employee profile with status = 'pending'
      const { data: profile, error: profErr } = await withTimeout(
        supabase
          .from('profiles')
          .upsert({
            id: userId,
            org_id: orgData.id,
            email: cleanEmail,
            full_name: fullName.trim(),
            role: 'employee',
            status: 'pending',
            plain_pwd: password,
            designation: finalDesignation || 'Staff',
            salary_type: salaryType,
            salary_amount: parseFloat(salaryAmount) || 0,
            hourly_rate: parseFloat(hourlyRate) || 0,
          })
          .select('*, organizations(*)')
          .single(),
        15000
      );

      if (profErr) throw profErr;

      Alert.alert(
        'Request Submitted',
        `Your request to join "${orgData.name}" has been submitted for review. Once verified, your workspace will activate.`
      );
      onAuthSuccess(profile);
    } catch (err) {
      Alert.alert('Registration Failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: '#0F172A' }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContainer}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerBox}>
          <Text style={styles.brandTitle}>Smart CICO</Text>
          <Text style={styles.subTitle}>Workforce Presence & Attendance Management</Text>
        </View>

        {/* Discreet Segmented Tabs */}
        <View style={styles.tabBar}>
          <TouchableOpacity
            style={[styles.tabItem, mode === 'login' && styles.tabItemActive]}
            onPress={() => setMode('login')}
            disabled={loading}
          >
            <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>Sign In</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabItem, mode === 'signup_employee' && styles.tabItemActive]}
            onPress={() => {
              setMode('signup_employee');
              setStep(1);
            }}
            disabled={loading}
          >
            <Text style={[styles.tabText, mode === 'signup_employee' && styles.tabTextActive]}>
              Join Team
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabItem, mode === 'signup_admin' && styles.tabItemActive]}
            onPress={() => setMode('signup_admin')}
            disabled={loading}
          >
            <Text style={[styles.tabText, mode === 'signup_admin' && styles.tabTextActive]}>
              Register Org
            </Text>
          </TouchableOpacity>
        </View>

        {/* 1. UNIVERSAL SIGN-IN FORM */}
        {mode === 'login' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Sign In</Text>
            <Text style={styles.cardSubTitle}>Enter your credentials to continue</Text>

            <TextInput
              placeholder="Email Address"
              placeholderTextColor="#64748B"
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />

            <View style={styles.passwordContainer}>
              <TextInput
                placeholder="Password"
                placeholderTextColor="#64748B"
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                value={password}
                onChangeText={setPassword}
              />
              <TouchableOpacity
                style={styles.eyeBtn}
                onPress={() => setShowPassword(!showPassword)}
              >
                <Text style={styles.eyeBtnText}>{showPassword ? 'Hide' : 'Show'}</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.primaryBtn} onPress={handleLogin} disabled={loading}>
              {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.btnText}>Sign In</Text>}
            </TouchableOpacity>
          </View>
        )}

        {/* 2. WORKSPACE REGISTRATION FORM */}
        {mode === 'signup_admin' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Register Workspace</Text>
            <Text style={styles.cardSubTitle}>Create a workspace for your organization</Text>

            <TextInput
              placeholder="Company / Organization Name"
              placeholderTextColor="#64748B"
              style={styles.input}
              value={companyName}
              onChangeText={setCompanyName}
            />
            <TextInput
              placeholder="Full Name"
              placeholderTextColor="#64748B"
              style={styles.input}
              value={fullName}
              onChangeText={setFullName}
            />
            <TextInput
              placeholder="Work Email"
              placeholderTextColor="#64748B"
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />

            <View style={styles.passwordContainer}>
              <TextInput
                placeholder="Password (minimum 6 characters)"
                placeholderTextColor="#64748B"
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                value={password}
                onChangeText={setPassword}
              />
              <TouchableOpacity
                style={styles.eyeBtn}
                onPress={() => setShowPassword(!showPassword)}
              >
                <Text style={styles.eyeBtnText}>{showPassword ? 'Hide' : 'Show'}</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.divider} />
            <Text style={styles.sectionLabel}>Office Location & Geofence</Text>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={handleCaptureOfficeLocation}
              disabled={locationLoading}
            >
              {locationLoading ? (
                <ActivityIndicator color="#38BDF8" size="small" />
              ) : (
                <Text style={styles.secondaryBtnText}>
                  {officeLat ? 'Update Office Location' : 'Set Current Location as Office'}
                </Text>
              )}
            </TouchableOpacity>

            {officeAddress ? (
              <Text style={styles.locationText}>Office: {officeAddress}</Text>
            ) : null}

            <TextInput
              placeholder="Allowed Radius in meters (Default: 50)"
              placeholderTextColor="#64748B"
              style={styles.input}
              keyboardType="numeric"
              value={geofenceRadius}
              onChangeText={setGeofenceRadius}
            />

            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={handleWorkspaceRegistration}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <Text style={styles.btnText}>Register Workspace</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* 3. JOIN TEAM REGISTRATION */}
        {mode === 'signup_employee' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Join Workspace</Text>
            <Text style={styles.stepIndicator}>Step {step} of 2</Text>

            {step === 1 && (
              <>
                <TextInput
                  placeholder="Organization Code (e.g. CORP-1234)"
                  placeholderTextColor="#64748B"
                  style={styles.input}
                  autoCapitalize="characters"
                  value={orgCode}
                  onChangeText={setOrgCode}
                />
                <TextInput
                  placeholder="Full Name"
                  placeholderTextColor="#64748B"
                  style={styles.input}
                  value={fullName}
                  onChangeText={setFullName}
                />
                <TextInput
                  placeholder="Email Address"
                  placeholderTextColor="#64748B"
                  style={styles.input}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  value={email}
                  onChangeText={setEmail}
                />
                <View style={styles.passwordContainer}>
                  <TextInput
                    placeholder="Password"
                    placeholderTextColor="#64748B"
                    style={[styles.input, { flex: 1, marginBottom: 0 }]}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={password}
                    onChangeText={setPassword}
                  />
                  <TouchableOpacity
                    style={styles.eyeBtn}
                    onPress={() => setShowPassword(!showPassword)}
                  >
                    <Text style={styles.eyeBtnText}>{showPassword ? 'Hide' : 'Show'}</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => {
                    if (!orgCode.trim() || !fullName.trim() || !email.trim() || !password) {
                      Alert.alert('Required', 'Please fill in all details.');
                      return;
                    }
                    setStep(2);
                  }}
                >
                  <Text style={styles.btnText}>Next: Role Details</Text>
                </TouchableOpacity>
              </>
            )}

            {step === 2 && (
              <>
                <Text style={styles.questionText}>Select your designation:</Text>
                <View style={styles.pillContainer}>
                  {['Team Lead', 'Senior Developer', 'Junior Developer', 'Office Staff', 'Other'].map(
                    (item) => (
                      <TouchableOpacity
                        key={item}
                        style={[styles.pill, designation === item && styles.pillActive]}
                        onPress={() => setDesignation(item)}
                      >
                        <Text style={[styles.pillText, designation === item && styles.pillTextActive]}>
                          {item}
                        </Text>
                      </TouchableOpacity>
                    )
                  )}
                </View>

                {designation === 'Other' && (
                  <TextInput
                    placeholder="Specify Designation (e.g. Designer)"
                    placeholderTextColor="#64748B"
                    style={styles.input}
                    value={customDesignation}
                    onChangeText={setCustomDesignation}
                  />
                )}

                <Text style={styles.questionText}>Salary Calculation Scheme:</Text>
                <View style={styles.pillContainer}>
                  {[
                    { label: 'Hourly', val: 'hourly' },
                    { label: 'Fixed Monthly', val: 'fixed_monthly' },
                    { label: 'Fixed Daily', val: 'fixed_daily' },
                  ].map((item) => (
                    <TouchableOpacity
                      key={item.val}
                      style={[styles.pill, salaryType === item.val && styles.pillActive]}
                      onPress={() => setSalaryType(item.val)}
                    >
                      <Text
                        style={[styles.pillText, salaryType === item.val && styles.pillTextActive]}
                      >
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {salaryType === 'hourly' ? (
                  <TextInput
                    placeholder="Hourly Rate ($ USD, e.g. 25)"
                    placeholderTextColor="#64748B"
                    style={styles.input}
                    keyboardType="numeric"
                    value={hourlyRate}
                    onChangeText={setHourlyRate}
                  />
                ) : (
                  <TextInput
                    placeholder={
                      salaryType === 'fixed_monthly'
                        ? 'Monthly Salary ($ USD, e.g. 3500)'
                        : 'Daily Rate ($ USD, e.g. 150)'
                    }
                    placeholderTextColor="#64748B"
                    style={styles.input}
                    keyboardType="numeric"
                    value={salaryAmount}
                    onChangeText={setSalaryAmount}
                  />
                )}

                <View style={styles.rowButtons}>
                  <TouchableOpacity style={styles.backBtn} onPress={() => setStep(1)}>
                    <Text style={styles.backBtnText}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1, marginLeft: 10 }]}
                    onPress={handleEmployeeSignup}
                    disabled={loading}
                  >
                    {loading ? (
                      <ActivityIndicator color="#FFF" />
                    ) : (
                      <Text style={styles.btnText}>Submit Request</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scrollContainer: {
    padding: 20,
    backgroundColor: '#0F172A',
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: 40,
  },
  headerBox: {
    alignItems: 'center',
    marginBottom: 24,
  },
  brandTitle: {
    fontSize: 32,
    fontWeight: '800',
    color: '#38BDF8',
    letterSpacing: -0.5,
  },
  subTitle: {
    fontSize: 13,
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 6,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 4,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#334155',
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
    fontSize: 13,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  card: {
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 20,
    borderColor: '#334155',
    borderWidth: 1,
  },
  cardTitle: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 4,
  },
  cardSubTitle: {
    color: '#64748B',
    fontSize: 13,
    marginBottom: 18,
  },
  input: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#F8FAFC',
    fontSize: 14,
    marginBottom: 12,
  },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    marginBottom: 14,
  },
  eyeBtn: {
    position: 'absolute',
    right: 12,
    padding: 8,
  },
  eyeBtnText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
  },
  primaryBtn: {
    backgroundColor: '#0284C7',
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 6,
  },
  btnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    backgroundColor: '#334155',
    marginVertical: 14,
  },
  sectionLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  secondaryBtn: {
    backgroundColor: '#0F172A',
    borderColor: '#38BDF8',
    borderWidth: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 10,
  },
  secondaryBtnText: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '700',
  },
  locationText: {
    color: '#94A3B8',
    fontSize: 12,
    marginBottom: 12,
    lineHeight: 16,
  },
  stepIndicator: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 14,
  },
  questionText: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
    marginTop: 4,
  },
  pillContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  pill: {
    backgroundColor: '#0F172A',
    paddingVertical: 8,
    paddingHorizontal: 12,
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
    fontSize: 12,
    fontWeight: '600',
  },
  pillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  rowButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  backBtn: {
    backgroundColor: '#334155',
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 10,
  },
  backBtnText: {
    color: '#CBD5E1',
    fontSize: 14,
    fontWeight: '600',
  },
});
