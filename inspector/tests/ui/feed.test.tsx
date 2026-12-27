import { expect, open, test } from "nsh/test";
import type { Command, Route, Snapshot } from "../../src/model";
import type { Message } from "../../src/Feed";

const issue: Message = {
  id: "2", text: "重复提交产生两张订单", channel: "checkout",
  by: { actor: "demo" }, createdAt: "2026-12-01T12:00:00Z", revision: 1,
};
const review: Message = {
  ...issue, id: "6", text: "回归验收", task: { state: "waiting", needs: ["2"] },
};

function board(
  start: Route, read: (route: Route) => Snapshot, submit: (command: Command) => void, width = 1440,
) {
  return open("../../App.tsx", {
    platform: "web", width, height: 900,
    host: { handlers: {
      "board.route": start,
      "board.read": (data: unknown) => ({
        me: { actor: "demo", handle: "demo" }, channels: [{ path: "checkout" }],
        ...read(data as Route),
      }),
      "board.command": (data: unknown) => {
        const { route, command } = data as { route: Route; command: Command };
        submit(command);
        return route;
      },
    } },
  });
}

test("发帖失败保留频道和正文，确认成功才清空", async () => {
  const commands: Command[] = [];
  const app = await board({ path: "/activity", params: {} }, () => ({ feed: { events: [] } }), cmd => {
    commands.push(cmd);
    if (commands.length === 1) throw Error("暂时无法写入");
  });
  await app.waitFor("消息");
  await app.type("频道", "checkout");
  await app.type("消息", issue.text);
  // Return to a normal post without leaking a task's private form fields.
  await app.press("设置任务");
  await app.type("负责人 ID", "local:user:demo+qa");
  await app.press("改为普通消息");
  await app.submit("消息");
  expect(commands).toHaveLength(1);
  expect(app.value("频道")).toBe("checkout");
  expect(app.value("消息")).toBe(issue.text);
  await app.press("发送");
  expect(commands).toHaveLength(2);
  expect(commands[1]).toEqual({ action: "post", fields: { text: issue.text, channel: "checkout" }, files: [] });
  expect(app.value("消息")).toBe("");
});

test("从等待中的回归任务跳到前置任务，认领后提交结果", async () => {
  const commands: Command[] = [];
  const app = await board({ path: "/tasks", params: {} }, route => {
    const state = ["ready", "claimed", "completed"][commands.length];
    const fix = { ...issue, task: { state, needs: [] } };
    return {
      feed: { tasks: [{ message: review }, { message: fix }] },
      thread: route.params.thread ? {
        message: route.params.thread === issue.id ? fix : review,
        replies: [], canRenew: state === "claimed",
      } : undefined,
    };
  }, cmd => { commands.push(cmd); });
  await app.waitFor("打开讨论 回归验收");
  await app.press("打开讨论 回归验收");
  await app.waitFor("依赖 #2");
  expect(app.shows("认领任务")).toBe(false);
  await app.press("依赖 #2");
  await app.waitFor("认领任务");
  await app.press("认领任务");
  await app.waitFor("完成结果");
  await app.type("完成结果", "修复已提交");
  await app.press("完成任务");
  expect(commands).toEqual([
    { action: "task-claim", fields: { id: "2" }, files: [] },
    { action: "task-complete", fields: { id: "2", result: "修复已提交" }, files: [] },
  ]);
  expect(app.shows("完成结果")).toBe(false);
});

test("窄屏切换讨论时隔离草稿，后台刷新不会覆盖输入", async () => {
  const route = (id: string) => ({ path: "/activity", params: { thread: id } });
  const commands: Command[] = [];
  const app = await board(route(issue.id), current => ({
    thread: { message: current.params.thread === issue.id ? issue : review, replies: [], canRenew: false },
  }), cmd => { commands.push(cmd); }, 390);
  await app.waitFor("回复内容");
  await app.type("回复内容", "保留这份草稿");
  await app.host.send("changed");
  expect(app.value("回复内容")).toBe("保留这份草稿");
  await app.host.send("navigate", route(review.id));
  await app.waitFor("依赖 #2");
  expect(app.value("回复内容")).toBe("");
  await app.host.send("navigate", route(issue.id));
  await app.waitFor("转为任务");
  expect(app.value("回复内容")).toBe("保留这份草稿");
  expect(commands).toHaveLength(0);
});
