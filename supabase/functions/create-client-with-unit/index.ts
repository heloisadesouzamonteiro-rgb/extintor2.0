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

    const { data: profile, error: profileError } = await adminClient
      .from("profiles")
      .select("company_id, role, is_active")
      .eq("id", user.id)
      .single();

    if (profileError || !profile?.company_id) {
      return Response.json({ error: "Perfil do usuario nao encontrado." }, { status: 403, headers: corsHeaders });
    }

    if (profile.is_active === false) {
      return Response.json({ error: "Usuario inativo." }, { status: 403, headers: corsHeaders });
    }

    if (!["admin", "tecnico"].includes(profile.role)) {
      return Response.json({ error: "Perfil sem permissao para cadastrar clientes." }, { status: 403, headers: corsHeaders });
    }

    const body = await req.json().catch(() => ({}));
    const client = body?.client ?? {};
    const unit = body?.unit ?? {};

    const clientPayload = {
      company_id: profile.company_id,
      name: String(client?.name ?? "").trim(),
      document: String(client?.document ?? "").trim() || null,
      email: String(client?.email ?? "").trim() || null,
      phone: String(client?.phone ?? "").trim() || null,
      contact_name: String(client?.contact_name ?? "").trim() || null,
      city: String(client?.city ?? "").trim() || null,
      state: String(client?.state ?? "").trim() || null,
      zip_code: String(client?.zip_code ?? "").trim() || null,
      address: String(client?.address ?? "").trim() || null,
      notes: String(client?.notes ?? "").trim() || null,
      is_active: true,
    };

    if (!clientPayload.name) {
      return Response.json({ error: "Informe o nome do cliente." }, { status: 400, headers: corsHeaders });
    }

    const { data: createdClient, error: clientError } = await adminClient
      .from("clients")
      .insert(clientPayload)
      .select("id")
      .single();

    if (clientError || !createdClient?.id) {
      return Response.json({ error: clientError?.message || "Nao foi possivel cadastrar o cliente." }, { status: 400, headers: corsHeaders });
    }

    const unitPayload = {
      company_id: profile.company_id,
      client_id: createdClient.id,
      name: String(unit?.name ?? "").trim(),
      address: String(unit?.address ?? "").trim() || clientPayload.address,
      city: String(unit?.city ?? "").trim() || clientPayload.city,
      state: String(unit?.state ?? "").trim() || clientPayload.state,
      notes: String(unit?.notes ?? "").trim() || null,
      is_active: true,
    };

    if (!unitPayload.name) {
      await adminClient.from("clients").delete().eq("id", createdClient.id);
      return Response.json({ error: "Informe o nome da unidade." }, { status: 400, headers: corsHeaders });
    }

    const { data: createdUnit, error: unitError } = await adminClient
      .from("units")
      .insert(unitPayload)
      .select("id")
      .single();

    if (unitError || !createdUnit?.id) {
      await adminClient.from("clients").delete().eq("id", createdClient.id);
      return Response.json({ error: unitError?.message || "Nao foi possivel cadastrar a unidade inicial." }, { status: 400, headers: corsHeaders });
    }

    return Response.json(
      {
        success: true,
        clientId: createdClient.id,
        unitId: createdUnit.id,
      },
      { status: 200, headers: corsHeaders },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro inesperado.";
    return Response.json({ error: message }, { status: 500, headers: corsHeaders });
  }
});
