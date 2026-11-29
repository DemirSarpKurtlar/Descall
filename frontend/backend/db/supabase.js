const { createClient } = require("@supabase/supabase-js");

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment variables."
  );
}

// DB incident 29 Nov 2026: PostgREST calls go through a circuit breaker that fails fast for a
// few seconds once the database is overloaded (lib/dbLoad/dbBreaker.js). DB_BREAKER=off
// turns it off.
const { breaker, guardedFetch } = require("../lib/dbLoad/dbBreaker");
const guarded =
  String(process.env.DB_BREAKER || "").toLowerCase() !== "off" && typeof fetch === "function"
    ? { fetch: guardedFetch((...a) => fetch(...a), breaker) }
    : null;

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
  ...(guarded ? { global: guarded } : {}),
});

module.exports = supabase;
