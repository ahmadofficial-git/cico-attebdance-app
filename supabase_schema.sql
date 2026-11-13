-- ==============================================================================
-- SMART ATTENDANCE & WORKFORCE MANAGEMENT SYSTEM (CICO SAAS 3-TIER ARCHITECTURE)
-- SUPABASE POSTGRESQL PRODUCTION SCHEMA WITH ROW LEVEL SECURITY (RLS)
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. ORGANIZATIONS TABLE
CREATE TABLE IF NOT EXISTS public.organizations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    org_code TEXT UNIQUE NOT NULL, -- e.g. "CORP-9842" for employee onboarding
    admin_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    admin_plain_pwd TEXT, -- credential helper for superadmin assistance
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'deactivated')),
    office_lat DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    office_lng DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    geofence_radius INTEGER NOT NULL DEFAULT 50, -- in meters, admin adjustable
    office_start_time TIME NOT NULL DEFAULT '09:00:00',
    office_end_time TIME NOT NULL DEFAULT '18:00:00',
    auto_clockout_enabled BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. USER PROFILES TABLE (Linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    org_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('superadmin', 'admin', 'employee')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'rejected', 'deactivated')),
    plain_pwd TEXT, -- credential helper for admin assistance
    designation TEXT NOT NULL DEFAULT 'Staff', -- e.g., 'Team Lead', 'Senior Dev', 'Junior Dev', 'Peon', 'Office Boy'
    salary_type TEXT NOT NULL CHECK (salary_type IN ('hourly', 'fixed_monthly', 'fixed_daily')) DEFAULT 'hourly',
    salary_amount NUMERIC(12, 2) DEFAULT 0.00,
    hourly_rate NUMERIC(10, 2) DEFAULT 0.00,
    currency TEXT DEFAULT 'PKR',
    phone TEXT,
    avatar_url TEXT,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 4. ATTENDANCE RECORDS TABLE (With Geofence & Audit Trails)
CREATE TABLE IF NOT EXISTS public.attendance_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    date DATE NOT NULL DEFAULT CURRENT_DATE,
    
    -- Clock-In Details
    clock_in_time TIMESTAMPTZ NOT NULL DEFAULT now(),
    clock_in_lat DOUBLE PRECISION NOT NULL,
    clock_in_lng DOUBLE PRECISION NOT NULL,
    clock_in_address TEXT,
    clock_in_within_radius BOOLEAN DEFAULT true,

    -- Clock-Out Details (Always tracks location even if outside office)
    clock_out_time TIMESTAMPTZ,
    clock_out_lat DOUBLE PRECISION,
    clock_out_lng DOUBLE PRECISION,
    clock_out_address TEXT,
    clock_out_within_radius BOOLEAN,

    -- Calculation metrics
    total_hours NUMERIC(6, 2) DEFAULT 0.00,
    calculated_earnings NUMERIC(12, 2) DEFAULT 0.00,
    status TEXT CHECK (status IN ('in_progress', 'completed', 'auto_clocked_out', 'regularized')) DEFAULT 'in_progress',
    is_regularized BOOLEAN DEFAULT false,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 5. LEAVE & REGULARIZATION REQUESTS (Private 1-on-1 with Admin)
CREATE TABLE IF NOT EXISTS public.leave_and_regularization_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('leave', 'late_arrival', 'half_day', 'clockout_regularization')),
    date DATE NOT NULL DEFAULT CURRENT_DATE,
    requested_clockout_time TIMESTAMPTZ, -- for regularization when clockout was forgotten
    reason TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending',
    admin_remarks TEXT,
    reviewed_by UUID REFERENCES public.profiles(id),
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- 6. TEAM CHAT MESSAGES (Workspace internal space)
CREATE TABLE IF NOT EXISTS public.chat_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. AUDIT LOGS (Tracks profile/salary changes & transparency)
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    action TEXT NOT NULL, -- e.g. "UPDATE_SALARY", "UPDATE_DESIGNATION", "ADMIN_REGULARIZATION"
    target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    old_values JSONB,
    new_values JSONB,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- ==============================================================================
-- 8. HAVERSINE DISTANCE CALCULATION FUNCTION (Server-side GPS verification)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.calculate_distance_meters(
    lat1 DOUBLE PRECISION,
    lon1 DOUBLE PRECISION,
    lat2 DOUBLE PRECISION,
    lon2 DOUBLE PRECISION
)
RETURNS DOUBLE PRECISION AS $$
DECLARE
    R CONSTANT DOUBLE PRECISION := 6371000; -- Earth radius in meters
    dlat DOUBLE PRECISION;
    dlon DOUBLE PRECISION;
    a DOUBLE PRECISION;
    c DOUBLE PRECISION;
BEGIN
    dlat := radians(lat2 - lat1);
    dlon := radians(lon2 - lon1);
    a := sin(dlat/2)^2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon/2)^2;
    c := 2 * atan2(sqrt(a), sqrt(1-a));
    RETURN R * c;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ==============================================================================
-- 9. SECURITY DEFINER HELPER FUNCTIONS (Avoids RLS Recursion)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles 
        WHERE id = auth.uid() AND role = 'superadmin'
    );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.get_my_org_id()
RETURNS UUID AS $$
    SELECT org_id FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$ LANGUAGE sql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.is_org_admin(check_org_id UUID)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles 
        WHERE id = auth.uid() AND role = 'admin' AND org_id = check_org_id
    );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- ==============================================================================
-- 10. ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

-- Enable RLS on all tables
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_and_regularization_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ORGANIZATIONS POLICIES
CREATE POLICY "Users can view their own organization"
    ON public.organizations FOR SELECT
    USING (public.is_super_admin() OR id = public.get_my_org_id() OR admin_id = auth.uid());

CREATE POLICY "Admins can update their own organization"
    ON public.organizations FOR UPDATE
    USING (public.is_super_admin() OR admin_id = auth.uid());

CREATE POLICY "Admins can create an organization"
    ON public.organizations FOR INSERT
    WITH CHECK (auth.uid() = admin_id);

CREATE POLICY "Admins can delete their organization"
    ON public.organizations FOR DELETE
    USING (public.is_super_admin() OR admin_id = auth.uid());

-- PROFILES POLICIES
CREATE POLICY "Users can view members of their organization"
    ON public.profiles FOR SELECT
    USING (public.is_super_admin() OR id = auth.uid() OR org_id = public.get_my_org_id());

CREATE POLICY "Users can update their own profile"
    ON public.profiles FOR UPDATE
    USING (id = auth.uid());

CREATE POLICY "Admins can update any profile in their organization"
    ON public.profiles FOR UPDATE
    USING (public.is_super_admin() OR public.is_org_admin(org_id));

CREATE POLICY "Users can insert their profile upon registration"
    ON public.profiles FOR INSERT
    WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can delete their own profile or Admin can delete members"
    ON public.profiles FOR DELETE
    USING (public.is_super_admin() OR id = auth.uid() OR public.is_org_admin(org_id));

-- ATTENDANCE POLICIES
CREATE POLICY "Employees can view their own attendance or Admin can view org"
    ON public.attendance_records FOR SELECT
    USING (public.is_super_admin() OR user_id = auth.uid() OR public.is_org_admin(org_id));

CREATE POLICY "Employees can insert their own attendance"
    ON public.attendance_records FOR INSERT
    WITH CHECK (user_id = auth.uid());

CREATE POLICY "Employees and Admin can update attendance"
    ON public.attendance_records FOR UPDATE
    USING (public.is_super_admin() OR user_id = auth.uid() OR public.is_org_admin(org_id));

-- LEAVE & REGULARIZATION POLICIES
CREATE POLICY "View leave requests (Owner or Org Admin)"
    ON public.leave_and_regularization_requests FOR SELECT
    USING (public.is_super_admin() OR user_id = auth.uid() OR public.is_org_admin(org_id));

CREATE POLICY "Submit leave requests (Owner)"
    ON public.leave_and_regularization_requests FOR INSERT
    WITH CHECK (user_id = auth.uid());

CREATE POLICY "Admin approve/reject or Owner cancel pending requests"
    ON public.leave_and_regularization_requests FOR UPDATE
    USING (public.is_super_admin() OR user_id = auth.uid() OR public.is_org_admin(org_id));

-- CHAT MESSAGES POLICIES
CREATE POLICY "View messages from same organization"
    ON public.chat_messages FOR SELECT
    USING (public.is_super_admin() OR org_id = public.get_my_org_id());

CREATE POLICY "Send messages to same organization"
    ON public.chat_messages FOR INSERT
    WITH CHECK (sender_id = auth.uid() AND org_id = public.get_my_org_id());

-- AUDIT LOGS POLICIES
CREATE POLICY "Admin can view org audit logs"
    ON public.audit_logs FOR SELECT
    USING (public.is_super_admin() OR public.is_org_admin(org_id));

CREATE POLICY "Insert audit logs"
    ON public.audit_logs FOR INSERT
    WITH CHECK (org_id = public.get_my_org_id());

-- ==============================================================================
-- 11. REALTIME CONFIGURATION
-- ==============================================================================
ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance_records;
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.leave_and_regularization_requests;
