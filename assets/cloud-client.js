(function (global) {
  const SESSION_KEY = "joons_cf_session_v1";

  function readSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function writeSession(session) {
    if (!session) localStorage.removeItem(SESSION_KEY);
    else localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  function createClient(apiUrl) {
    const base = String(apiUrl || "").replace(/\/$/, "");
    const listeners = [];

    function emit(event, session) {
      listeners.forEach((fn) => {
        try {
          fn(event, session);
        } catch {}
      });
    }

    async function api(path, options) {
      const opts = options || {};
      const headers = Object.assign({}, opts.headers || {});
      const session = readSession();
      if (session && session.token) headers.Authorization = "Bearer " + session.token;
      if (opts.json) {
        headers["Content-Type"] = "application/json";
      }
      const res = await fetch(base + path, {
        method: opts.method || "GET",
        headers,
        body: opts.json ? JSON.stringify(opts.json) : opts.body,
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = { error: text || "응답을 읽지 못했습니다" };
      }
      return { res, data };
    }

    const auth = {
      async getSession() {
        const session = readSession();
        if (!session || !session.token) return { data: { session: null } };
        try {
          const { res, data } = await api("/api/auth/me");
          if (!res.ok || !data || !data.user) {
            writeSession(null);
            return { data: { session: null } };
          }
          const next = { token: session.token, user: data.user };
          writeSession(next);
          return { data: { session: next } };
        } catch {
          return { data: { session: session.user ? session : null } };
        }
      },
      async signUp({ email, password }) {
        try {
          const { res, data } = await api("/api/auth/signup", {
            method: "POST",
            json: { email, password },
          });
          if (!res.ok) return { data: null, error: { message: (data && data.error) || "회원가입 실패" } };
          const session = { token: data.token, user: data.user };
          writeSession(session);
          emit("SIGNED_IN", session);
          return { data: { user: data.user, session }, error: null };
        } catch (e) {
          return { data: null, error: { message: e && e.message ? e.message : "Failed to fetch" } };
        }
      },
      async signInWithPassword({ email, password }) {
        try {
          const { res, data } = await api("/api/auth/login", {
            method: "POST",
            json: { email, password },
          });
          if (!res.ok) return { data: null, error: { message: (data && data.error) || "로그인 실패" } };
          const session = { token: data.token, user: data.user };
          writeSession(session);
          emit("SIGNED_IN", session);
          return { data: { user: data.user, session }, error: null };
        } catch (e) {
          return { data: null, error: { message: e && e.message ? e.message : "Failed to fetch" } };
        }
      },
      async signOut() {
        try {
          await api("/api/auth/logout", { method: "POST" });
        } catch {}
        writeSession(null);
        emit("SIGNED_OUT", null);
        return { error: null };
      },
      onAuthStateChange(cb) {
        listeners.push(cb);
        return { data: { subscription: { unsubscribe() {} } } };
      },
    };

    function from(table) {
      const state = {
        table,
        action: "select",
        filters: {},
        payload: null,
        upsert: false,
        limit: null,
      };

      const builder = {
        select() {
          state.action = "select";
          return builder;
        },
        insert(row) {
          state.action = "insert";
          state.payload = row;
          return builder;
        },
        update(row) {
          state.action = "update";
          state.payload = row;
          return builder;
        },
        upsert(rows) {
          state.action = "upsert";
          state.payload = rows;
          return builder;
        },
        delete() {
          state.action = "delete";
          return builder;
        },
        eq(key, value) {
          state.filters[key] = value;
          return builder;
        },
        order() {
          return builder;
        },
        limit(n) {
          state.limit = n;
          return builder;
        },
        then(resolve, reject) {
          return builder.execute().then(resolve, reject);
        },
        async execute() {
          try {
            if (table === "joons_projects") {
              if (state.action === "select") {
                if (state.filters.project_id) {
                  const { res, data } = await api(
                    "/api/projects/" + encodeURIComponent(state.filters.project_id)
                  );
                  if (res.status === 404) return { data: [], error: null };
                  if (!res.ok) return { data: null, error: { message: (data && data.error) || "조회 실패" } };
                  const payload = data && data.data ? data.data.payload_json : null;
                  return {
                    data: payload ? [{ id: state.filters.project_id, payload_json: payload }] : [],
                    error: null,
                  };
                }
                const { res, data } = await api("/api/projects");
                if (!res.ok) return { data: null, error: { message: (data && data.error) || "조회 실패" } };
                let rows = (data && data.data) || [];
                if (state.limit) rows = rows.slice(0, state.limit);
                return {
                  data: rows.map((r) => ({
                    id: r.project_id,
                    payload_json: r.payload_json,
                    updated_at: r.updated_at,
                  })),
                  error: null,
                };
              }
              if (state.action === "insert" || state.action === "update") {
                const payload = state.payload && state.payload.payload_json ? state.payload.payload_json : state.payload;
                const { res, data } = await api("/api/projects", { method: "PUT", json: { payload } });
                if (!res.ok) return { error: { message: (data && data.error) || "저장 실패" } };
                return { error: null };
              }
              if (state.action === "delete") {
                const { res, data } = await api(
                  "/api/projects/" + encodeURIComponent(state.filters.project_id),
                  { method: "DELETE" }
                );
                if (!res.ok) return { error: { message: (data && data.error) || "삭제 실패" } };
                return { error: null };
              }
            }

            if (table === "joons_asset_folders") {
              if (state.action === "select") {
                const { res, data } = await api("/api/folders");
                if (!res.ok) return { data: null, error: { message: (data && data.error) || "폴더 조회 실패" } };
                return { data: (data && data.data) || [], error: null };
              }
              if (state.action === "upsert") {
                const { res, data } = await api("/api/folders", {
                  method: "PUT",
                  json: { rows: state.payload || [] },
                });
                if (!res.ok) return { error: { message: (data && data.error) || "폴더 저장 실패" } };
                return { error: null };
              }
            }

            if (table === "joons_assets") {
              if (state.action === "select") {
                const { res, data } = await api("/api/assets");
                if (!res.ok) return { data: null, error: { message: (data && data.error) || "파일 조회 실패" } };
                return { data: (data && data.data) || [], error: null };
              }
              if (state.action === "upsert") {
                const { res, data } = await api("/api/assets", {
                  method: "PUT",
                  json: { rows: state.payload || [] },
                });
                if (!res.ok) return { error: { message: (data && data.error) || "파일 저장 실패" } };
                return { error: null };
              }
              if (state.action === "delete") {
                const { res, data } = await api(
                  "/api/assets/" + encodeURIComponent(state.filters.asset_id),
                  { method: "DELETE" }
                );
                if (!res.ok) return { error: { message: (data && data.error) || "파일 삭제 실패" } };
                return { error: null };
              }
            }

            return { data: null, error: { message: "지원하지 않는 요청입니다" } };
          } catch (e) {
            return { data: null, error: { message: e && e.message ? e.message : "Failed to fetch" } };
          }
        },
      };
      return builder;
    }

    const storage = {
      from() {
        return {
          async upload(path, blob) {
            try {
              const parts = String(path || "").split(".");
              const ext = parts.length > 1 ? parts.pop() : "bin";
              const prefixParts = String(path || "").split("/");
              const prefix = prefixParts.length > 1 ? prefixParts[1] : "uploads";
              const session = readSession();
              const headers = { "Content-Type": (blob && blob.type) || "application/octet-stream" };
              if (session && session.token) headers.Authorization = "Bearer " + session.token;
              const res = await fetch(
                base + "/api/upload?prefix=" + encodeURIComponent(prefix) + "&ext=" + encodeURIComponent(ext),
                { method: "POST", headers, body: blob }
              );
              const data = await res.json().catch(() => ({}));
              if (!res.ok) return { data: null, error: { message: data.error || "업로드 실패" } };
              return { data: { path: data.path, publicUrl: data.url }, error: null };
            } catch (e) {
              return { data: null, error: { message: e && e.message ? e.message : "Failed to fetch" } };
            }
          },
          getPublicUrl(path) {
            return { data: { publicUrl: path } };
          },
        };
      },
    };

    return { auth, from, storage, apiUrl: base };
  }

  global.JoonsCloud = { createClient };
})(window);
