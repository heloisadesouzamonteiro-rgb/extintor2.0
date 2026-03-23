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
      .select("id, company_id, role, is_active, name")
      .eq("id", user.id)
      .single();

    if (profileError || !profile?.company_id) {
      return Response.json({ error: "Perfil do usuario nao encontrado." }, { status: 403, headers: corsHeaders });
    }

    if (profile.is_active === false) {
      return Response.json({ error: "Usuario inativo." }, { status: 403, headers: corsHeaders });
    }

    if (!["admin", "tecnico"].includes(profile.role)) {
      return Response.json({ error: "Perfil sem permissao para cadastrar extintores." }, { status: 403, headers: corsHeaders });
    }

    const body = await req.json().catch(() => ({}));
    const payload = {
      ...(body?.payload ?? {}),
      company_id: profile.company_id,
      created_by_profile_id: profile.id,
      created_by_name: profile.name || user.email || null,
    };

    if (!payload.client_id) {
      return Response.json({ error: "Selecione o cliente." }, { status: 400, headers: corsHeaders });
    }

    if (!payload.internal_code) {
      return Response.json({ error: "Informe o patrimonio / codigo." }, { status: 400, headers: corsHeaders });
    }

    if (!payload.extinguisher_type) {
      return Response.json({ error: "Informe o tipo do extintor." }, { status: 400, headers: corsHeaders });
    }

    if (!payload.location_description) {
      return Response.json({ error: "Informe a localizacao do extintor." }, { status: 400, headers: corsHeaders });
    }

    const { data: client, error: clientError } = await adminClient
      .from("clients")
      .select("id")
      .eq("id", payload.client_id)
      .eq("company_id", profile.company_id)
      .single();

    if (clientError || !client?.id) {
      return Response.json({ error: "Cliente nao encontrado para esta empresa." }, { status: 400, headers: corsHeaders });
    }

    if (payload.unit_id) {
      const { data: unit, error: unitError } = await adminClient
        .from("units")
        .select("id")
        .eq("id", payload.unit_id)
        .eq("client_id", payload.client_id)
        .eq("company_id", profile.company_id)
        .single();

      if (unitError || !unit?.id) {
        return Response.json({ error: "Unidade nao encontrada para este cliente." }, { status: 400, headers: corsHeaders });
      }
    }

    const { data: createdExtinguisher, error: insertError } = await adminClient
      .from("extinguishers")
      .insert(payload)
      .select("id")
      .single();

    if (insertError || !createdExtinguisher?.id) {
      return Response.json({ error: insertError?.message || "Nao foi possivel cadastrar o extintor." }, { status: 400, headers: corsHeaders });
    }

    return Response.json(
      {
        success: true,
        extinguisherId: createdExtinguisher.id,
      },
      { status: 200, headers: corsHeaders },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro inesperado.";
    return Response.json({ error: message }, { status: 500, headers: corsHeaders });
  }
});
