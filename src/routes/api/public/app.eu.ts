import { createFileRoute } from "@tanstack/react-router";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { Eu } from "@/lib/api-schemas/app";
import { marcasDoApp } from "@/os/app-acessos";
import type { AcessoRow } from "@/os/recursos";

// Quem está no aplicativo e o que ela pode abrir: as mesmas liberações de Pessoas › Acessos.
export const Route = createFileRoute("/api/public/app/eu")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getEu",
        output: Eu,
        handler: async ({ supabase, userId }) => {
          const [perfil, papeis, acessos, empresas] = await Promise.all([
            supabase.from("profiles").select("full_name,email").eq("id", userId).maybeSingle(),
            supabase.from("user_roles").select("role").eq("user_id", userId),
            supabase.from("os_acessos").select("empresa,recurso,nivel").eq("user_id", userId),
            supabase.from("companies").select("slug").eq("active", true),
          ]);
          if (papeis.error) throw papeis.error;
          if (acessos.error) throw acessos.error;
          if (empresas.error) throw empresas.error;
          const administrador = (papeis.data ?? []).some((r) => r.role === "controller");
          return {
            nome: perfil.data?.full_name ?? null,
            email: perfil.data?.email ?? null,
            administrador,
            marcas: marcasDoApp(administrador, (acessos.data ?? []) as AcessoRow[], new Set((empresas.data ?? []).map((c) => c.slug))),
          };
        },
      }),
    ),
  },
});
