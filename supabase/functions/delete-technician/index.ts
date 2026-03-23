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

    const { data: adminProfile, error: profileError } = await adminClient
      .from("profiles")
      .select("company_id, role")
      .eq("id", user.id)
      .single();

    if (profileError || !adminProfile?.company_id || adminProfile.role !== "admin") {
      return Response.json({ error: "Apenas administradores podem excluir tecnicos." }, { status: 403, headers: corsHeaders });
    }

    const body = await req.json().catch(() => ({}));
    const technicianId = String(body?.technicianId ?? "").trim();

    if (!technicianId) {
      return Response.json({ error: "Tecnico nao informado." }, { status: 400, headers: corsHeaders });
    }

    const { data: technicianProfile, error: technicianError } = await adminClient
      .from("profiles")
      .select("id, role, company_id")
      .eq("id", technicianId)
      .eq("company_id", adminProfile.company_id)
      .single();

    if (technicianError || !technicianProfile) {
      return Response.json({ error: "Tecnico nao encontrado." }, { status: 404, headers: corsHeaders });
    }

    if (technicianProfile.role !== "tecnico") {
      return Response.json({ error: "O usuario informado nao e um tecnico." }, { status: 400, headers: corsHeaders });
    }

    const { error: profileDeleteError } = await adminClient
      .from("profiles")
      .delete()
      .eq("id", technicianId);

    if (profileDeleteError) {
      return Response.json({ error: profileDeleteError.message }, { status: 400, headers: corsHeaders });
    }

    const { error: authDeleteError } = await adminClient.auth.admin.deleteUser(technicianId);

    if (authDeleteError) {
      return Response.json(
        {
          success: true,
          warning: authDeleteError.message,
        },
        { status: 200, headers: corsHeaders },
      );
    }

    return Response.json({ success: true }, { status: 200, headers: corsHeaders });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro inesperado.";
    return Response.json({ error: message }, { status: 500, headers: corsHeaders });
  }
});
