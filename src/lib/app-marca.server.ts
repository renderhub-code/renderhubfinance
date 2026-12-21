import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { apiError } from "@/lib/api-route";
import { getCompany, type GroupCompany } from "@/os/companies";

/** Resolve a marca pedida pelo aplicativo e confere, no banco, se quem chama tem a aba liberada. */
export async function marcaComAcesso(
  db: SupabaseClient<Database>, marca: string, recurso: string,
): Promise<{ marca: GroupCompany; companyId: string }> {
  const info = getCompany(marca);
  if (!info) throw apiError(404, "Marca não encontrada");
  const { data: company, error } = await db.from("companies").select("id").eq("slug", info.slug).maybeSingle();
  if (error) throw error;
  if (!company) throw apiError(403, "Sem acesso a esta marca");
  const { data: pode, error: erroAcesso } = await db.rpc("os_pode_company", { _company: company.id, _recurso: recurso, _min: 1 });
  if (erroAcesso) throw erroAcesso;
  if (!pode) throw apiError(403, "Sem acesso a esta marca");
  return { marca: info, companyId: company.id };
}
