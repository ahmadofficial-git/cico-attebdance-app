-- ==============================================================================
-- SMART CICO SAAS UPGRADE: 3-TIER ROLE ARCHITECTURE MIGRATION
-- (Super Admin Platform Owner -> Organization Admin -> Employees)
-- ==============================================================================

-- 1. ADD SAAS COLUMNS TO ORGANIZATIONS
ALTER TABLE public.organizations 
ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'deactivated')),
ADD COLUMN IF NOT EXISTS admin_plain_pwd TEXT;

-- 2. UPDATE ROLES AND ADD RECOVERY & STATUS COLUMNS TO PROFILES
ALTER TABLE public.profiles 
DROP CONSTRAINT IF EXISTS profiles_role_check;

ALTER TABLE public.profiles 
ADD CONSTRAINT profiles_role_check CHECK (role IN ('superadmin', 'admin', 'employee'));

ALTER TABLE public.profiles 
ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'rejected', 'deactivated')),
ADD COLUMN IF NOT EXISTS plain_pwd TEXT;

-- 3. HELPER FUNCTION TO CHECK IF CURRENT USER IS SUPER ADMIN
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles 
        WHERE id = auth.uid() AND role = 'superadmin'
    );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- 4. UPDATE ROW LEVEL SECURITY (RLS) POLICIES FOR SUPER ADMIN
DROP POLICY IF EXISTS "Users can view their own organization" ON public.organizations;
CREATE POLICY "Users can view their own organization"
    ON public.organizations FOR SELECT
    USING (public.is_super_admin() OR id = public.get_my_org_id() OR admin_id = auth.uid());

DROP POLICY IF EXISTS "Admins can update their own organization" ON public.organizations;
CREATE POLICY "Admins can update their own organization"
    ON public.organizations FOR UPDATE
    USING (public.is_super_admin() OR admin_id = auth.uid());

DROP POLICY IF EXISTS "Admins can delete their organization" ON public.organizations;
CREATE POLICY "Admins can delete their organization"
    ON public.organizations FOR DELETE
    USING (public.is_super_admin() OR admin_id = auth.uid());

DROP POLICY IF EXISTS "Users can view members of their organization" ON public.profiles;
CREATE POLICY "Users can view members of their organization"
    ON public.profiles FOR SELECT
    USING (public.is_super_admin() OR id = auth.uid() OR org_id = public.get_my_org_id());

DROP POLICY IF EXISTS "Admins can update any profile in their organization" ON public.profiles;
CREATE POLICY "Admins can update any profile in their organization"
    ON public.profiles FOR UPDATE
    USING (public.is_super_admin() OR public.is_org_admin(org_id));

DROP POLICY IF EXISTS "Users can delete their own profile or Admin can delete members" ON public.profiles;
CREATE POLICY "Users can delete their own profile or Admin can delete members"
    ON public.profiles FOR DELETE
    USING (public.is_super_admin() OR id = auth.uid() OR public.is_org_admin(org_id));

-- 5. ACTIVATE ANY EXISTING ORGANIZATIONS
UPDATE public.organizations SET status = 'active' WHERE status IS NULL;
