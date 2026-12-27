import assert from "node:assert/strict";
import test from "node:test";
import { WorkspaceModel } from "../src/model.ts";

const inbox = { path: "/", params: {} };
const project = { path: "/projects/p1", params: {} };
const send = { action: "post", fields: { text: "review" }, files: [] };
const dev = { me: { actor: "dev" } };

function setup() {
  const ui = { visits: [], writes: [], reads: [] };
  const port = {
    navigate(to) { ui.visits.push(to); },
    read(route) {
      const job = Promise.withResolvers();
      ui.reads.push({ ...job, route });
      return job.promise;
    },
    execute(route, command, actor) {
      const job = Promise.withResolvers();
      ui.writes.push({ ...job, route, command, actor });
      return job.promise;
    },
  };
  ui.model = new WorkspaceModel(port, state => { ui.state = state; });
  ui.load = async () => {
    const task = ui.model.visit(inbox, false);
    ui.reads[0].resolve(dev);
    await task;
  };
  return ui;
}

test("a late response cannot replace a new page or leave loading stuck", async () => {
  const ui = setup();
  const first = ui.model.visit(inbox, false);
  const second = ui.model.visit(project);
  assert.equal(await ui.model.execute(send), false);
  assert.equal(ui.writes.length, 0);
  ui.reads[1].resolve(dev);
  await second;
  ui.reads[0].resolve({ me: { actor: "other" } });
  await first;
  assert.equal(ui.state.loading, false);
  assert.equal(ui.state.route, project);
  assert.equal(ui.state.data, dev);
});

test("submit once, bind the visible actor and stay on the page opened during the write", async () => {
  const ui = setup();
  await ui.load();
  const task = ui.model.execute(send);
  assert.equal(await ui.model.execute(send), false);
  assert.equal(ui.writes.length, 1);
  assert.equal(ui.writes[0].actor, "dev");
  const opened = ui.model.visit(project);
  ui.reads[1].resolve(dev);
  await opened;
  ui.writes[0].resolve({ path: "/c/checkout", params: {} });
  await Promise.resolve();
  assert.equal(ui.reads[2].route, project);
  ui.reads[2].resolve(dev);
  assert.equal(await task, true);
  assert.deepEqual(ui.visits, [project]);
  assert.equal(ui.state.pending, false);
});

test("coalesce notifications while saving and retain the write error on refresh", async () => {
  const ui = setup();
  await ui.load();
  const task = ui.model.execute(send);
  await ui.model.refresh(true);
  await ui.model.refresh(true);
  assert.equal(ui.reads.length, 1);
  ui.writes[0].reject(new Error("version conflict"));
  assert.equal(await task, false);
  assert.equal(ui.reads.length, 2);
  ui.reads[1].resolve({ ...dev, unread: 3 });
  await Promise.resolve();
  assert.equal(ui.state.data.unread, 3);
  assert.equal(ui.state.error, "version conflict");
});

test("background reads cannot swap a draft into a different identity", async () => {
  const ui = setup();
  await ui.load();
  const task = ui.model.refresh(true);
  ui.reads[1].resolve({ me: { actor: "qa" } });
  await task;
  assert.equal(ui.state.data, dev);
  assert.match(ui.state.error, /切换身份/);
});
