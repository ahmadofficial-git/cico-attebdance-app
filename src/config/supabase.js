import { createClient } from '@supabase/supabase-js';
import AsyncStorageModule from '@react-native-async-storage/async-storage';

// Safe AsyncStorage resolver across ESM and CommonJS
const AsyncStorage = AsyncStorageModule?.default || AsyncStorageModule;

export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
