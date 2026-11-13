-- ==============================================================================
-- ALLOW EMPLOYEE REGISTRATION CODE LOOKUP
-- ==============================================================================

-- 1. Create secure RPC function for Org Code verification
CREATE OR REPLACE FUNCTION public.lookup_organization_by_code(lookup_code TEXT)
RETURNS TABLE (
    id UUID,
    name TEXT,
    org_code TEXT,
    status TEXT
) AS $$
    SELECT id, name, org_code, status
    FROM public.organizations
    WHERE upper(trim(organizations.org_code)) = upper(trim(lookup_code))
    LIMIT 1;
$$ LANGUAGE sql SECURITY DEFINER STABLE;

GRANT EXECUTE ON FUNCTION public.lookup_organization_by_code(TEXT) TO anon, authenticated;

-- 2. Also allow direct SELECT on organizations for anon and authenticated users
DROP POLICY IF EXISTS "Allow public lookup of organizations by org_code" ON public.organizations;
CREATE POLICY "Allow public lookup of organizations by org_code"
    ON public.organizations FOR SELECT
    TO anon, authenticated
    USING (true);
