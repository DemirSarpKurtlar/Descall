-- Supabase advisor "function_search_path_mutable" (security audit 28 Nov 2026): pin the
-- search_path of the three functions it listed so a caller's search_path cannot redirect
-- their unqualified names. Behaviour is unchanged: they only use public objects.
ALTER FUNCTION public.admin_audit_append_only() SET search_path = public, pg_temp;
ALTER FUNCTION public.access_ban_touch(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.subscription_events_append_only() SET search_path = public, pg_temp;
