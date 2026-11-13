import { supabase } from '../config/supabase';

export const superAdminService = {
  /**
   * Fetch all organizations with admin contact & credentials helper
   */
  async getAllOrganizations() {
    // 1. Fetch all organizations
    const { data: orgs, error: orgErr } = await supabase
      .from('organizations')
      .select('*')
      .order('created_at', { ascending: false });

    if (orgErr) throw orgErr;
    if (!orgs || orgs.length === 0) return [];

    // 2. Fetch admin profiles for these organizations
    const adminIds = orgs.map((o) => o.admin_id).filter(Boolean);
    const { data: admins } = await supabase
      .from('profiles')
      .select('id, full_name, email, plain_pwd')
      .in('id', adminIds);

    const adminMap = (admins || []).reduce((acc, a) => {
      acc[a.id] = a;
      return acc;
    }, {});

    // 3. Attach admin details to each organization
    return orgs.map((org) => ({
      ...org,
      admin: adminMap[org.admin_id] || { full_name: 'Owner', email: 'N/A', plain_pwd: org.admin_plain_pwd },
    }));
  },

  /**
   * Approve/Activate or Deactivate an organization
   */
  async updateOrganizationStatus(orgId, status) {
    const { data, error } = await supabase
      .from('organizations')
      .update({
        status,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orgId)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * Permanently delete an organization and all its data
   */
  async deleteOrganization(orgId) {
    const { error } = await supabase
      .from('organizations')
      .delete()
      .eq('id', orgId);

    if (error) throw error;
    return true;
  },

  /**
   * Fetch platform-wide statistics for SaaS overview
   */
  async getPlatformStats() {
    const { data: orgs, error: orgErr } = await supabase
      .from('organizations')
      .select('id, status');

    if (orgErr) throw orgErr;

    const { count: employeeCount, error: empErr } = await supabase
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .eq('role', 'employee');

    if (empErr) throw empErr;

    const totalOrgs = orgs?.length || 0;
    const pendingOrgs = orgs?.filter((o) => o.status === 'pending').length || 0;
    const activeOrgs = orgs?.filter((o) => o.status === 'active').length || 0;

    return {
      totalOrgs,
      pendingOrgs,
      activeOrgs,
      totalEmployees: employeeCount || 0,
    };
  },
};
