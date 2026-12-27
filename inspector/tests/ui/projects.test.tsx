import { expect, open, test, type App } from "nsh/test";
import type { Command, Project, Route, Snapshot } from "../../src/model";

function project(id: string, patch: Partial<Project> = {}): Project {
  return {
    id, name: "结账改版", description: "", instructions: "", version: 3,
    archived: false, pinned: false, role: "owner", owner: "local:user:qa",
    members: {}, resources: [], resourceCount: 0, ...patch,
  };
}

function start(route: Route, read: (r: Route) => Snapshot, handlers: Record<string, unknown> = {}) {
  return open("../../App.tsx", {
    platform: "web", width: 1440, height: 960,
    host: { handlers: {
      "board.route": route,
      "board.read": (value: unknown) => ({
        me: { actor: "local:user:qa", handle: "qa" }, channels: [], ...read(value as Route),
      }),
      ...handlers,
    } },
  });
}

function commands(app: App): Command[] {
  return app.host.calls().filter(call => call.name === "board.command")
    .map(call => (call.data as { command: Command }).command);
}

const detail = { path: "/projects/proj_a", params: {} };

test("附件上传后版本冲突，刷新保留显示名称，复用附件 ID 并明确确认新版本", async () => {
  let current = project("proj_a");
  const file = { key: "chosen", name: "report.csv", size: 103 };
  const app = await start(detail, () => ({ project: current }), {
    "board.pick": file,
    "board.command": () => {
      if (current.version === 3) {
        current = project("proj_a", { version: 4, name: "结账改版二期" });
        throw new Error("project_conflict. Board uploaded attachment file_19. Refresh the project.");
      }
      return detail;
    },
  });
  await app.waitFor("＋ 文件");
  await app.press("＋ 文件");
  await app.type("显示名称", "回归报告");
  await app.press("选择文件");
  await app.press("添加资料");
  await app.waitFor("刷新并保留输入");
  expect(commands(app)[0].files).toEqual([file]);
  expect(commands(app)[0].fields.ifVersion).toBe(3);
  await app.press("刷新并保留输入");
  await app.waitFor("使用最新版本继续");
  expect(app.value("显示名称")).toBe("回归报告");
  expect(app.value("已有附件 ID")).toBe("file_19");
  expect(app.enabled("添加资料")).toBe(false);
  await app.press("使用最新版本继续");
  await app.press("添加资料");
  await app.waitFor("结账改版二期");
  expect(commands(app)).toHaveLength(2);
  expect(commands(app)[1]).toMatchObject({
    action: "project-resource", fields: { id: "proj_a", ifVersion: 4, kind: "attachment", name: "回归报告", value: "file_19" },
    files: [],
  });
});

test("搜索切换至已归档，保留关键字，查看者没有编辑或恢复入口", async () => {
  const archived = project("proj_a", { archived: true, role: "viewer" });
  const app = await start({ path: "/projects", params: {} }, (r) => {
    if (r.path === detail.path) return { project: archived };
    return { projects: r.params.state === "archived" && r.params.q === "结账" ? [archived] : [] };
  });
  await app.waitFor("搜索项目");
  await app.type("搜索项目", "结账");
  await app.press("搜索");
  await app.waitFor("没有匹配的项目");
  await app.press("已归档");
  await app.waitFor("结账改版");
  await app.press("结账改版");
  await app.waitFor("已归档，项目资料为只读。");
  for (const label of ["编辑项目", "＋ 笔记", "共享与成员", "恢复项目"]) expect(app.shows(label)).toBe(false);
  expect(app.shows("置顶")).toBe(true);
  expect(commands(app)).toHaveLength(0);
});

test("同名项目的移动操作保留源版本和选中目标的 ID 与版本", async () => {
  const note = { id: "res_1", kind: "note", name: "验收清单", value: "只下单一次" };
  const source = project("proj_a", { resources: [note], resourceCount: 1 });
  const a = project("proj_b", { name: "发布", version: 6 });
  const b = project("proj_c", { name: "发布", version: 9 });
  const viewer = project("proj_d", { name: "只读", role: "viewer" });
  const app = await start(detail, () => ({ project: source, projects: [source, a, b, viewer] }), {
    "board.command": detail,
  });
  await app.waitFor("移动 验收清单");
  await app.press("移动 验收清单");
  expect(app.shows("发布 proj_b")).toBe(true);
  expect(app.shows("只读 proj_d")).toBe(false);
  expect(app.enabled("确认移动")).toBe(false);
  await app.press("发布 proj_c");
  await app.press("确认移动");
  expect(commands(app)).toHaveLength(1);
  expect(commands(app)[0]).toMatchObject({
    action: "project-move", fields: { id: "proj_a", ifVersion: 3, resource: "res_1", destination: "proj_c:9" },
  });
});

test("并发替换附件后只修改别名，保留最新文件，来源失效则禁止保存", async () => {
  const file = { id: "res_1", kind: "attachment", name: "A.csv", value: "file_A" };
  const replacement = { ...file, name: "B.csv", value: "file_B" };
  let current = project("proj_a", { resources: [file], resourceCount: 1 });
  const app = await start(detail, () => ({ project: current }), { "board.command": detail });
  await app.waitFor("编辑 A.csv");
  await app.press("编辑 A.csv");
  await app.type("显示名称", "回归报告");

  current = { ...current, version: 4, resources: [replacement] };
  await app.host.send("changed");
  await app.waitFor("使用最新版本继续");
  expect(app.enabled("保存资料")).toBe(false);
  await app.press("使用最新版本继续");
  await app.press("保存资料");
  expect(commands(app)).toEqual([{
    action: "project-resource",
    fields: { id: "proj_a", ifVersion: 4, resource: "res_1", kind: "attachment", name: "回归报告", value: "", current: "file_B" },
    files: [],
  }]);

  await app.waitFor("编辑 B.csv");
  await app.press("编辑 B.csv");
  current = { ...current, resources: [{ id: file.id, kind: "unavailable", name: "", value: "" }] };
  await app.host.send("changed");
  expect(app.enabled("保存资料")).toBe(false);
  current = { ...current, version: 5, resources: [], resourceCount: 0 };
  await app.host.send("changed");
  expect(app.enabled("使用最新版本继续")).toBe(false);
  expect(app.enabled("保存资料")).toBe(false);
  expect(commands(app)).toHaveLength(1);
});
