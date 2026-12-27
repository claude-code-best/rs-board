// The host owns browser history, same-origin transport and short-lived File
// handles. NSH receives a Board read model, never a bearer or claim token.
export function createHost(player) {
  if (typeof document === "undefined") return { call() { throw new Error("Board requires a web host"); } };
  const meta = name => document.querySelector('meta[name="inspect-' + name + '"]')?.content;
  const token = meta("token");
  const base = meta("base") || "";
  const headers = { "x-inspect-token": token, "x-inspect-view": "workspace" };
  const files = new Map();
  let serial = 0, me, watching = false, latestRead = 0;
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const emit = (name, value) => player.hostEvent(name, value);

  function parse(href) {
    const u = new URL(href, location.origin);
    if (u.origin !== location.origin) throw new Error("无效的工作区地址");
    u.searchParams.delete("ui");
    return { path: decodeURIComponent(u.pathname), params: Object.fromEntries(u.searchParams) };
  }
  const current = () => parse((location.pathname.slice(base.length) || "/") + location.search);
  function address(route) {
    const path = route.path.startsWith("/c/") ? "/c/" + encodeURIComponent(route.path.slice(3)) : route.path;
    if (!/^\/(?:|inbox|activity|tasks|projects(?:\/[\w-]+)?|settings(?:\/[\w-]+)?|c\/[^/]+)$/.test(path))
      throw new Error("找不到这个工作区页面");
    const search = new URLSearchParams(route.params).toString();
    return path + (search ? "?" + search : "");
  }
  addEventListener("popstate", () => emit("navigate", current()));
  async function checked(path, options) {
    if (!token) throw new Error("请从 vb serve 提供的地址打开 Board。");
    const response = await fetch(base + path, { redirect: "error", ...options });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const error = detail.error || {};
      throw new Error([error.message || ("Board HTTP " + response.status), error.hint].filter(Boolean).join(" · "));
    }
    return response;
  }
  async function read(route) {
    const id = ++latestRead;
    const response = await checked(address(route), { headers });
    const data = await response.json();
    if (id === latestRead) me = data.me;
    return data;
  }
  function command({ action, fields, files: selected = [] }, next) {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.set(k, String(v));
    for (const { key } of selected) {
      const file = files.get(key);
      if (!file) throw new Error("文件选择已失效，请重新选择。");
      body.append("file", file);
    }
    body.set("action", action);
    body.set("next", next);
    body.set("token", token);
    return checked("/action", { method: "POST", headers, body });
  }
  function pick() {
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.hidden = true;
      document.body.append(input);
      input.oncancel = () => { input.remove(); resolve(null); };
      input.onchange = () => {
        const file = input.files[0];
        input.remove();
        if (!file) { resolve(null); return; }
        if (file.size > 4 * 1024 * 1024) { reject(new Error("文件不能超过 4 MiB。")); return; }
        const key = String(++serial);
        files.set(key, file);
        resolve({ key, name: file.name, size: file.size });
      };
      input.click();
    });
  }
  async function download(fields) {
    const response = await command({ action: "attachment", fields }, "/");
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.download = fields.name;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function stream(path, body) {
    const auth = { "x-inspect-token": token };
    if (me?.profile) auth["x-board-profile"] = me.profile + (me.avatar ? ";avatar=" + JSON.stringify(me.avatar) : "");
    return checked("/board/" + path, { headers: auth,
      ...(body ? { method: "POST", body: JSON.stringify(body), headers: { ...auth, "content-type": "application/json" } } : {}) })
      .then(r => r.json());
  }
  async function watch(kind) {
    let cursor, owner;
    while (document.body.isConnected) {
      const route = current();
      const thread = route.params.thread;
      const active = kind === "typing" ? !!thread :
        !route.path.startsWith("/settings") && (!route.path.startsWith("/projects") || !!thread);
      if (document.hidden || !me || !active) {
        // Keep the event cursor while hidden. A fresh cursor would skip
        // replies received in another tab while this one was suspended.
        if (!me || !active) cursor = undefined;
        await delay(900);
        continue;
      }
      if (owner !== me.actor) { owner = me.actor; cursor = undefined; }
      try {
        const params = cursor ? "after=" + encodeURIComponent(cursor) + "&wait=12" : "wait=0";
        const page = await stream(kind + "?" + params);
        if (owner !== me?.actor) continue;
        if (kind === "events") {
          emit("connected", true);
          if (!cursor || page.events?.length) emit("changed", true);
        } else if (thread === current().params.thread) {
          const names = (page.typing || []).filter(t => t.thread === thread && t.actor.id !== owner)
            .map(t => t.actor.handle + " · " + (t.status || "正在输入"));
          emit("presence", names.join("，"));
        }
        cursor = page.cursor;
        await delay(600);
      } catch {
        if (kind === "events") emit("connected", false);
        else emit("presence", "");
        await delay(5000);
      }
    }
  }
  let lastTyping = 0;
  return {
    async call(name, args) {
      switch (name) {
        case "board.route":
          if (!args) return current();
          history.pushState(null, "", base + address(args));
          return null;
        case "board.read": return read(args);
        case "board.command": {
          const response = await command({ ...args.command, fields: { ...args.command.fields, expectedActor: args.actor } }, address(args.route));
          const result = await response.json();
          return parse(result.next === "/schedules" ? "/settings/schedules" : result.next);
        }
        case "board.pick": return pick();
        case "board.drop": files.delete(args); return null;
        case "board.download": await download(args); return null;
        case "board.open": {
          const u = new URL(args);
          if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
            throw new Error("只允许打开不带凭据的 HTTP 或 HTTPS 链接。");
          window.open(u.href, "_blank", "noopener,noreferrer");
          return null;
        }
        case "board.watch":
          if (!watching) { watching = true; void watch("events"); void watch("typing"); }
          return null;
        case "board.typing":
          if (args.actor && args.actor === me?.actor && Date.now() - lastTyping > 3000) {
            lastTyping = Date.now();
            void stream("messages/" + encodeURIComponent(args.id) + "/typing", { lease: 6 }).catch(() => {});
          }
          return null;
        case "board.classic": {
          const url = new URL(location.href);
          url.searchParams.set("ui", "classic");
          location.assign(url);
          return null;
        }
        default: throw new Error("未知的 Board 操作");
      }
    }
  };
}
