import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const authHeader = req.headers.get("Authorization") ?? "";

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      return Response.json({ error: "Configuracao incompleta da funcao." }, { status: 500, headers: corsHeaders });
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey);

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return Response.json({ error: "Usuario nao autenticado." }, { status: 401, headers: corsHeaders });
    }

    const body = await req.json().catch(() => ({}));
    const expectedEmail = String(body?.email ?? "").trim().toLowerCase();

    if (!expectedEmail || user.email?.toLowerCase() !== expectedEmail) {
      return Response.json({ error: "Email de confirmacao invalido." }, { status: 403, headers: corsHeaders });
    }

    const { data: adminProfile, error: profileError } = await adminClient
      .from("profiles")
      .select("id, company_id, role")
      .eq("id", user.id)
      .single();

    if (profileError || !adminProfile?.company_id) {
      return Response.json({ error: "Perfil do administrador nao encontrado." }, { status: 403, headers: corsHeaders });
    }

    if (adminProfile.role !== "admin") {
      return Response.json({ error: "Apenas administradores podem limpar a base." }, { status: 403, headers: corsHeaders });
    }

    const companyId = adminProfile.company_id;

    const { data: technicianProfiles, error: techniciansError } = await adminClient
      .from("profiles")
      .select("id")
      .eq("company_id", companyId)
      .eq("role", "tecnico");

    if (techniciansError) {
      return Response.json({ error: techniciansError.message }, { status: 400, headers: corsHeaders });
    }

    const technicianIds = (technicianProfiles ?? []).map((item) => item.id);

    const results: Record<string, number> = {};

    results.notification_dispatch_log = await deleteByCompany(adminClient, "notification_dispatch_log", companyId);
    results.maintenance_reports = await deleteByCompany(adminClient, "maintenance_reports", companyId);
    results.inspections = await deleteByCompany(adminClient, "inspections", companyId);
    results.extinguishers = await deleteByCompany(adminClient, "extinguishers", companyId);
    results.units = await deleteByCompany(adminClient, "units", companyId);
    results.clients = await deleteByCompany(adminClient, "clients", companyId);

    if (technicianIds.length > 0) {
      const { error: profileDeleteError, count } = await adminClient
        .from("profiles")
        .delete({ count: "exact" })
        .in("id", technicianIds);

      if (profileDeleteError) {
        return Response.json({ error: profileDeleteError.message }, { status: 400, headers: corsHeaders });
      }

      results.technician_profiles = count ?? technicianIds.length;

      let deletedAuthUsers = 0;
      for (const technicianId of technicianIds) {
        const { error } = await adminClient.auth.admin.deleteUser(technicianId);
        if (!error) {
          deletedAuthUsers += 1;
        }
      }
      results.technician_auth_users = deletedAuthUsers;
    } else {
      results.technician_profiles = 0;
      results.technician_auth_users = 0;
    }

    return Response.json(
      {
        success: true,
        companyId,
        results,
      },
      { status: 200, headers: corsHeaders },
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : typeof error === "object" && error !== null
          ? JSON.stringify(error)
          : "Erro inesperado.";
    return Response.json({ error: message }, { status: 500, headers: corsHeaders });
  }
});

async function deleteByCompany(adminClient: ReturnType<typeof createClient>, table: string, companyId: string) {
  const { error, count } = await adminClient
    .from(table)
    .delete({ count: "exact" })
    .eq("company_id", companyId);

  if (error) {
    throw new Error(`${table}: ${error.message}`);
  }

  return count ?? 0;
}
