"use strict";

/**
 * Minimal in-memory stand-in for the supabase-js query builder, covering
 * exactly the chain shapes this backend uses (.select/.eq/.ilike/.neq/.not/
 * .in/.or/.order/.maybeSingle/.single/.insert/.upsert/.update/.delete), so
 * route handlers can be exercised end-to-end via real HTTP without a live
 * database. Not a general Postgrest client — extend the matcher list if a
 * new route needs one.
 */

const crypto = require("crypto");

function matches(row, filters) {
  return filters.every(({ type, col, val }) => {
    // JSON path filters ("meta->>idempotencyKey") read one text key of a jsonb column.
    const jsonPath = typeof col === "string" ? col.split("->>") : [col];
    const rowVal = jsonPath.length === 2 ? (row[jsonPath[0]] == null ? undefined : (row[jsonPath[0]][jsonPath[1]] == null ? undefined : String(row[jsonPath[0]][jsonPath[1]]))) : row[col];
    if (type === "eq") return rowVal === val;
    if (type === "neq") return rowVal !== val;
    if (type === "ilike") {
      const pat = String(val);
      // Always a LIKE pattern, like Postgres: % = any run, _ = one character (also
      // without a %), \\% / \\_ literal. An unescaped "a_b" matches "a.b" in production.
      let re = "";
      for (let i = 0; i < pat.length; i += 1) {
        const c = pat[i];
        if (c === "\\" && i + 1 < pat.length) { re += pat[i + 1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); i += 1; }
        else if (c === "%") re += "[\\s\\S]*";
        else if (c === "_") re += "[\\s\\S]";
        else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }
      return new RegExp(`^${re}$`, "i").test(String(rowVal ?? ""));
    }
    if (type === "not-is-null") return rowVal !== null && rowVal !== undefined;
    if (type === "is-null") return rowVal === null || rowVal === undefined;
    if (type === "like") {
      const re = new RegExp("^" + String(val).split("%").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
      return re.test(String(rowVal ?? ""));
    }
    if (type === "in") return Array.isArray(val) && val.includes(rowVal);
    if (type === "gt") return rowVal > val;
    if (type === "gte") return rowVal >= val;
    if (type === "lt") return rowVal < val;
    if (type === "lte") return rowVal <= val;
    return true;
  });
}

/** Parses Postgrest .or() into OR-of-AND groups (eq only).
 *  and(a.eq.1,b.eq.2),and(a.eq.3,b.eq.4) → two AND groups.
 *  a.eq.1,b.eq.2 → two single-condition groups (OR). */
function parseOrExpression(expr) {
  const groups = [];
  const andBlocks = expr.match(/and\(([^)]*)\)/g);
  if (andBlocks) {
    for (const block of andBlocks) {
      const inner = block.slice(4, -1);
      const conds = inner.split(",").map((cond) => {
        const [col, op, ...rest] = cond.split(".");
        return { col, op, val: rest.join(".") };
      });
      groups.push(conds);
    }
    return groups;
  }
  for (const cond of String(expr).split(",")) {
    const [col, op, ...rest] = cond.split(".");
    if (!col || !op) continue;
    groups.push([{ col, op, val: rest.join(".") }]);
  }
  return groups;
}

function matchesOrGroups(row, groups) {
  return groups.some((group) =>
    group.every(({ col, op, val }) => {
      const rowVal = row[col];
      if (op === "eq") return String(rowVal) === String(val);
      if (op === "gte") return Number(rowVal) >= Number(val);
      if (op === "is" && val === "null") return rowVal === null || rowVal === undefined;
      if (op === "ilike") return matches(row, [{ type: "ilike", col, val }]);
      // Timestamps / text compare as strings (ISO dates sort that way), numbers as numbers.
      if (op === "gt") {
        if (rowVal === null || rowVal === undefined) return false;
        return typeof rowVal === "number" ? rowVal > Number(val) : String(rowVal) > String(val);
      }
      return true;
    })
  );
}

// Column defaults the real schema fills on insert (DEFAULT NOW()) besides created_at.
// game_history.played_at: without it a hand played inside a test has no time and the
// daily hand / loss limits (gte played_at, start of the Istanbul day) never see it.
const TIMESTAMP_DEFAULTS = Object.freeze({ game_history: ["played_at"] });

function columnDefaults(table) {
  const now = new Date().toISOString();
  const out = {};
  for (const col of TIMESTAMP_DEFAULTS[table] || []) out[col] = now;
  return out;
}

class FakeQuery {
  constructor(table, mode, opts = {}, name = "") {
    this.table = table;
    this.opts = opts || {};
    this.name = name;
    this.mode = mode; // "select" | "insert" | "update" | "delete"
    this.filters = [];
    this.payload = null;
    this.wantSingle = false;
    this.maybe = false;
  }

  select(_cols, opts = {}) {
    if (this.mode === null) this.mode = "select";
    if (typeof _cols === "string") this.cols = _cols;
    if (opts && opts.count) {
      this.wantCount = true;
      this.headOnly = Boolean(opts.head);
    }
    return this;
  }
  eq(col, val) {
    this.filters.push({ type: "eq", col, val });
    return this;
  }
  neq(col, val) {
    this.filters.push({ type: "neq", col, val });
    return this;
  }
  like(col, val) {
    this.filters.push({ type: "like", col, val });
    return this;
  }

  ilike(col, val) {
    this.filters.push({ type: "ilike", col, val });
    return this;
  }
  not(col, op, val) {
    if (op === "is" && val === null) this.filters.push({ type: "not-is-null", col });
    return this;
  }
  is(col, val) {
    if (val === null) this.filters.push({ type: "is-null", col });
    return this;
  }
  or(expr) {
    this.orGroups = parseOrExpression(expr);
    return this;
  }
  in(col, vals) {
    this.filters.push({ type: "in", col, val: vals });
    return this;
  }
  insert(obj) {
    this.mode = "insert";
    this.payload = obj;
    return this;
  }
  upsert(obj, opts = {}) {
    this.mode = "upsert";
    this.payload = obj;
    this.upsertOpts = opts;
    return this;
  }
  order(col, opts = {}) {
    this.orderCol = col;
    this.orderAsc = opts.ascending !== false;
    return this;
  }
  limit(n) {
    this.limitCount = n;
    return this;
  }
  range(from, to) {
    this.rangeFrom = from;
    this.rangeTo = to;
    return this;
  }
  gt(col, val) {
    this.filters.push({ type: "gt", col, val });
    return this;
  }
  gte(col, val) {
    this.filters.push({ type: "gte", col, val });
    return this;
  }
  lt(col, val) {
    this.filters.push({ type: "lt", col, val });
    return this;
  }
  lte(col, val) {
    this.filters.push({ type: "lte", col, val });
    return this;
  }
  _missing() {
    return { data: null, error: { code: "PGRST205", message: `Could not find the table 'public.${this.name}' in the schema cache` } };
  }
  /** opts.missingColumns[table]: columns of a migration that is not applied yet. */
  _missingColumn() {
    const cols = this.opts.missingColumns?.[this.name];
    if (!cols?.length) return null;
    const payloadKeys = this.payload && !Array.isArray(this.payload) && typeof this.payload === "object" ? Object.keys(this.payload) : [];
    const written = payloadKeys.find((k) => cols.includes(k));
    if (written) return { data: null, error: { code: "PGRST204", message: `Could not find the '${written}' column of '${this.name}' in the schema cache` } };
    const read = String(this.cols || "").split(",").map((c) => c.trim()).find((c) => cols.includes(c));
    if (read) return { data: null, error: { code: "42703", message: `column ${this.name}.${read} does not exist` } };
    return null;
  }
  update(obj) {
    this.mode = "update";
    this.payload = obj;
    return this;
  }
  delete() {
    this.mode = "delete";
    return this;
  }
  maybeSingle() {
    this.maybe = true;
    this.wantSingle = true;
    return this;
  }
  single() {
    this.wantSingle = true;
    return this;
  }

  _run() {
    const rows = this.table.rows;
    // Array payloads (bulk insert / upsert) run row by row, like PostgREST.
    if ((this.mode === "insert" || this.mode === "upsert") && Array.isArray(this.payload)) {
      if (this.opts.missingTables?.includes(this.name)) return this._missing();
      const out = [];
      for (const item of this.payload) {
        const q = new FakeQuery(this.table, this.mode, this.opts, this.name);
        q.payload = item;
        q.upsertOpts = this.upsertOpts;
        const res = q._run();
        if (res.error) return { data: null, error: res.error };
        out.push(...(Array.isArray(res.data) ? res.data : [res.data]));
      }
      return { data: out, error: null };
    }
    if (this.opts.missingTables?.includes(this.name)) return this._missing();
    const colErr = this._missingColumn();
    if (colErr) return colErr;
    if (this.mode === "insert") {
      const keys = this.opts.uniqueKeys?.[this.name];
      if (keys && rows.some((r) => keys.every((k) => r[k] === this.payload[k]))) {
        return { data: null, error: { code: "23505", message: `duplicate key value violates unique constraint "${this.name}_pkey"` } };
      }
      const row = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        ...columnDefaults(this.name),
        ...this.payload,
      };
      rows.push(row);
      return { data: this.wantSingle ? row : [row], error: null };
    }

    if (this.mode === "upsert") {
      const onConflict = String(this.upsertOpts?.onConflict || "").split(",").filter(Boolean);
      const existing = onConflict.length
        ? rows.find((r) => onConflict.every((col) => r[col] === this.payload[col]))
        : undefined;
      if (existing) {
        if (this.upsertOpts?.ignoreDuplicates) {
          return { data: this.wantSingle ? null : [], error: null };
        }
        Object.assign(existing, this.payload);
        return { data: this.wantSingle ? existing : [existing], error: null };
      }
      const row = {
        id: crypto.randomUUID(),
        acquired_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
        ...this.payload,
      };
      rows.push(row);
      return { data: this.wantSingle ? row : [row], error: null };
    }

    const passesRow = (r) =>
      matches(r, this.filters) && (!this.orGroups || matchesOrGroups(r, this.orGroups));
    let matched = rows.filter(passesRow);

    if (this.mode === "update") {
      matched.forEach((row) => Object.assign(row, this.payload));
      return { data: this.wantSingle ? matched[0] || null : matched, error: null };
    }

    if (this.mode === "delete") {
      const remaining = rows.filter((r) => !passesRow(r));
      this.table.rows.length = 0;
      this.table.rows.push(...remaining);
      return { data: matched, error: null };
    }

    // select
    if (this.orderCol) {
      matched = [...matched].sort((a, b) => {
        const av = a[this.orderCol];
        const bv = b[this.orderCol];
        if (av === bv) return 0;
        const cmp = av > bv ? 1 : -1;
        return this.orderAsc ? cmp : -cmp;
      });
    }
    if (this.wantSingle) {
      if (matched.length === 0) {
        return this.maybe ? { data: null, error: null } : { data: null, error: { message: "not found" } };
      }
      // Real PostgREST: .single()/.maybeSingle() over several rows is an error
      // with data = null (PGRST116). Opt-in so older tests keep their shape.
      if (this.opts.strictSingle && matched.length > 1) {
        return { data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } };
      }
      return { data: matched[0], error: null };
    }
    const total = matched.length;
    if (typeof this.rangeFrom === "number") matched = matched.slice(this.rangeFrom, this.rangeTo + 1);
    if (typeof this.limitCount === "number") matched = matched.slice(0, this.limitCount);
    if (this.wantCount && this.headOnly) return { data: null, count: total, error: null };
    if (this.wantCount) return { data: this.headOnly ? null : matched, count: total, error: null };
    return { data: matched, error: null };
  }

  then(resolve, reject) {
    try {
      resolve(this._run());
    } catch (err) {
      reject ? reject(err) : Promise.reject(err);
    }
  }
}

/**
 * @param {object} seed  table name → rows
 * @param {{ strictSingle?: boolean, uniqueKeys?: Record<string, string[]> }} [opts]
 *   strictSingle: .single()/.maybeSingle() over >1 row errors like PostgREST.
 *   uniqueKeys: per-table unique columns; a conflicting insert returns 23505.
 *   missingTables: table names that answer like an unapplied migration (PGRST205).
 *   missingColumns: { table: [columns] } read (42703) or written (PGRST204) before a migration.
 */
function createFakeSupabase(seed = {}, opts = {}) {
  const tables = {};
  for (const [name, rows] of Object.entries(seed)) {
    tables[name] = { rows: rows.map((r) => ({ ...r })) };
  }

  // storage: { bucket: Map(path -> { body, contentType }) }
  const buckets = {};
  const bucket = (id) => (buckets[id] = buckets[id] || new Map());
  const storage = {
    _buckets: buckets,
    from(id) {
      return {
        async upload(path, body, opts = {}) {
          if (!opts.upsert && bucket(id).has(path)) return { data: null, error: { message: "exists" } };
          bucket(id).set(path, { body, contentType: opts.contentType });
          return { data: { path }, error: null };
        },
        getPublicUrl(path) {
          return { data: { publicUrl: `https://placeholder.supabase.co/storage/v1/object/public/${id}/${path}` } };
        },
        async createSignedUrl(path, ttl) {
          if (!bucket(id).has(path)) return { data: null, error: { message: "Object not found" } };
          return { data: { signedUrl: `https://placeholder.supabase.co/storage/v1/object/sign/${id}/${path}?token=t&ttl=${ttl}` }, error: null };
        },
        async copy(from, to, opts = {}) {
          const src = bucket(id).get(from);
          if (!src) return { data: null, error: { message: "Object not found" } };
          bucket(opts.destinationBucket || id).set(to, { ...src });
          return { data: { path: to }, error: null };
        },
        async download(path) {
          const obj = bucket(id).get(path);
          if (!obj) return { data: null, error: { message: "Object not found" } };
          const buf = Buffer.isBuffer(obj.body) ? obj.body : Buffer.from(obj.body || "");
          return { data: { arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) }, error: null };
        },
        async remove(paths) {
          const gone = [];
          for (const p of paths || []) if (bucket(id).delete(p)) gone.push({ name: p });
          return { data: gone, error: null };
        },
        async list(folder, opts = {}) {
          const names = [...bucket(id).keys()]
            .filter((k) => k.startsWith(`${folder}/`))
            .map((k) => k.slice(folder.length + 1))
            .filter((n) => !opts.search || n.includes(opts.search));
          return { data: names.map((name) => ({ name })), error: null };
        },
      };
    },
  };

  return {
    _tables: tables,
    storage,
    from(name) {
      if (!tables[name]) tables[name] = { rows: [] };
      return new FakeQuery(tables[name], null, opts, name);
    },
  };
}

module.exports = { createFakeSupabase };
