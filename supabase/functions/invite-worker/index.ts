// Edge Function: invite-worker
//
// Da acceso al Portal de la trabajadora a una persona del personal de la
// empresa del administrador que llama. La app la invoca con
// supabaseClient.functions.invoke('invite-worker', { body: { email, employeeId, displayName } }).
//
// Reglas que esta función garantiza:
// - Solo un ADMIN activo puede llamarla.
// - La persona debe existir y estar activa en el estado de la empresa.
// - Una cuenta de administración o jefatura (con membresía) nunca se convierte
//   en cuenta de trabajadora, y una cuenta de trabajadora de otra empresa no se
//   reutiliza.
// - Nunca borra usuarios de auth.users. Si la persona ya tenía otra cuenta
//   del portal, esa fila se reemplaza por la nueva.
// - La trabajadora queda en public.worker_accounts, no en company_memberships:
//   así no recibe ningún permiso de miembro de la empresa (migración
//   20261222120000_worker_portal.sql).

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Método no permitido." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Función mal configurada (faltan variables de entorno)." }, 500);
    }
    const admin = createClient(supabaseUrl, serviceRoleKey);

    // 1. Quién llama.
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!jwt) return jsonResponse({ error: "No autenticado." }, 401);
    const { data: callerData, error: callerError } = await admin.auth.getUser(jwt);
    if (callerError || !callerData?.user) {
      return jsonResponse({ error: "Sesión inválida o expirada." }, 401);
    }
    const callerId = callerData.user.id;

    // 2. Debe ser ADMIN activo.
    const { data: callerMembership, error: membershipError } = await admin
      .from("company_memberships")
      .select("company_id, role, active")
      .eq("user_id", callerId)
      .eq("active", true)
      .maybeSingle();
    if (membershipError) {
      return jsonResponse({ error: `No se pudo verificar tu permiso: ${membershipError.message}` }, 500);
    }
    if (!callerMembership || callerMembership.role !== "ADMIN") {
      return jsonResponse({ error: "Solo un administrador puede dar acceso al portal." }, 403);
    }
    const companyId = callerMembership.company_id as string;

    // 3. Entrada.
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const email = String(body.email || "").trim().toLowerCase();
    const employeeId = String(body.employeeId || "").trim();
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return jsonResponse({ error: "Escribe un correo válido." }, 400);
    }
    if (!employeeId || employeeId.length > 80) {
      return jsonResponse({ error: "Elige a la persona." }, 400);
    }

    // 4. La persona debe estar activa en el estado de la empresa.
    const { data: stateRow, error: stateError } = await admin
      .from("app_state")
      .select("data")
      .eq("company_id", companyId)
      .eq("key", "main")
      .maybeSingle();
    if (stateError) {
      return jsonResponse({ error: `No se pudo leer el personal: ${stateError.message}` }, 500);
    }
    const employees = Array.isArray(stateRow?.data?.employees) ? stateRow.data.employees : [];
    const employee = employees.find((e: Record<string, unknown>) => String(e?.id) === employeeId);
    if (!employee || employee.active === false) {
      return jsonResponse({ error: "Esa persona no está activa en Personal." }, 400);
    }
    const displayName = String(body.displayName || employee.name || "").trim().slice(0, 120) || "Trabajadora";

    // 5. Invitar o encontrar la cuenta existente.
    let targetUserId: string | null = null;
    let invited = true;
    const invite = await admin.auth.admin.inviteUserByEmail(email, {
      data: { display_name: displayName },
    });
    if (invite.error) {
      const alreadyExists = /already registered|already exists|already been registered/i.test(
        invite.error.message || "",
      );
      if (!alreadyExists) {
        return jsonResponse({ error: `No se pudo invitar a ${email}: ${invite.error.message}` }, 400);
      }
      invited = false;
      const { data: list, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (listError) {
        return jsonResponse(
          { error: `Ese correo ya está registrado, pero no se pudo verificar la cuenta: ${listError.message}` },
          400,
        );
      }
      const existing = list.users.find((u) => (u.email || "").toLowerCase() === email);
      if (!existing) {
        return jsonResponse({ error: "Ese correo ya está registrado, pero no se encontró la cuenta." }, 400);
      }
      targetUserId = existing.id;
    } else {
      targetUserId = invite.data.user?.id ?? null;
    }
    if (!targetUserId) {
      return jsonResponse({ error: "No se pudo determinar la cuenta." }, 400);
    }

    // 6. Una cuenta con membresía (administración o jefatura) no puede ser del portal.
    const { data: membership, error: memberError } = await admin
      .from("company_memberships")
      .select("company_id")
      .eq("user_id", targetUserId)
      .maybeSingle();
    if (memberError) {
      return jsonResponse({ error: `No se pudo verificar la cuenta: ${memberError.message}` }, 400);
    }
    if (membership) {
      return jsonResponse(
        { error: "Ese correo es de una cuenta de administración o jefatura. Usa otro correo para el portal." },
        400,
      );
    }

    // 7. Una cuenta del portal de otra empresa no se reutiliza.
    const { data: account, error: accountError } = await admin
      .from("worker_accounts")
      .select("company_id, employee_id")
      .eq("user_id", targetUserId)
      .maybeSingle();
    if (accountError) {
      return jsonResponse({ error: `No se pudo verificar el portal: ${accountError.message}` }, 400);
    }
    if (account && account.company_id !== companyId) {
      return jsonResponse({ error: "Ese correo ya pertenece al portal de otra empresa." }, 400);
    }

    // 8. Reemplazar el acceso anterior de la persona (si tenía otro correo) y guardar.
    const { error: clearError } = await admin
      .from("worker_accounts")
      .delete()
      .eq("company_id", companyId)
      .eq("employee_id", employeeId)
      .neq("user_id", targetUserId);
    if (clearError) {
      return jsonResponse({ error: `No se pudo reemplazar el acceso anterior: ${clearError.message}` }, 400);
    }
    const { error: saveError } = await admin.from("worker_accounts").upsert(
      {
        user_id: targetUserId,
        company_id: companyId,
        employee_id: employeeId,
        email,
        display_name: displayName,
        active: true,
        invited_at: new Date().toISOString(),
        invited_by: callerId,
      },
      { onConflict: "user_id" },
    );
    if (saveError) {
      return jsonResponse({ error: `No se pudo guardar el acceso: ${saveError.message}` }, 400);
    }

    return jsonResponse({ ok: true, invited, userId: targetUserId }, 200);
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Error inesperado." }, 500);
  }
});
