import { computed, signal, Text, token, View, type TextStyle } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { act, actor, busy, download, go, query, route, thread } from "./state";
import { Button, Field, Label, Row, row } from "./ui";

interface Task {
  state: string;
  needs: string[];
  for?: string | null;
  result?: string | null;
  reason?: string | null;
  revisionReason?: string;
  retryReason?: string;
  claim?: { actor: string; until: string } | null;
  blocked?: { reason: string } | null;
}

export interface Message {
  id: string;
  text: string;
  channel: string;
  re?: string | null;
  by: { actor: string };
  author?: { name?: string | null; handle?: string; via?: { name?: string } | null } | null;
  createdAt: string;
  editedAt?: string | null;
  deleted?: boolean;
  revision: number;
  attachments?: { id: string; name: string; size: number }[];
  task?: Task;
  labels?: Record<string, string>;
  reactions?: Record<string, string[]>;
}

export const stages: Record<string, string> = {
  waiting: "等待前置任务", ready: "可认领", claimed: "进行中", completed: "已完成",
  blocked: "已阻塞", failed: "失败", canceled: "已取消",
};

const faces: Record<string, string> = {
  thumbs_up: "👍", thumbs_down: "👎", eyes: "👀", check: "✅", heart: "❤️", clap: "👏",
  smile: "😊", laugh: "😂", rocket: "🚀", thinking: "🤔", wave: "👋", fire: "🔥",
};

function author(m: Message) {
  const name = m.author?.name || m.author?.handle || m.by.actor;
  return m.author?.via?.name ? name + " · " + m.author.via.name : name;
}

export function timestamp(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  const two = (n: number) => String(n).padStart(2, "0");
  return two(date.getMonth() + 1) + "/" + two(date.getDate()) + " " + two(date.getHours()) + ":" + two(date.getMinutes());
}

// Render only Board's four text delimiters. An unmatched delimiter stays visible.
function spans(source: string) {
  const parts: { text: string; style: TextStyle }[] = [];
  const marker = /(```|`|\*\*|~~)/g;
  let start = 0, match;
  while ((match = marker.exec(source))) {
    const tag = match[0], end = source.indexOf(tag, marker.lastIndex);
    if (end < 0) continue;
    if (start < match.index) parts.push({ text: source.slice(start, match.index), style: {} });
    const style: TextStyle = tag === "**" ? { fontWeight: 700 }
      : tag === "~~" ? { textDecorationLine: "line-through" }
      : { fontFamily: "monospace", backgroundColor: token("accent") };
    parts.push({ text: source.slice(marker.lastIndex, end), style });
    marker.lastIndex = start = end + tag.length;
  }
  if (start < source.length) parts.push({ text: source.slice(start), style: {} });
  return parts;
}

function Body(p: { message: Message; preview?: boolean }) {
  const parts = computed(() => spans(p.message.deleted ? "消息已删除" : p.message.text || "查看附件"));
  return (
    <Text style={{ color: token(p.message.deleted ? "muted-foreground" : "foreground"),
      userSelect: p.preview ? "none" : "text", fontSize: 16, lineHeight: 27, numberOfLines: p.preview ? 4 : 0 }}>
      <Each of={parts()}>{part => <Text style={part().style}>{part().text}</Text>}</Each>
    </Text>
  );
}

function TaskPanel(p: { id: string; task: Task }) {
  const state = () => p.task.state;
  const open = signal(false);
  const result = signal(""), reason = signal("");
  const assignee = signal(""), needs = signal("");
  function manage() {
    if (!open()) {
      assignee.set(p.task.for || "");
      needs.set(p.task.needs.join(", "));
    }
    open.set(!open());
  }
  async function run(op: string, fields?: Record<string, string>) {
    if (await act("task-" + op, { id: p.id, ...fields }) && op !== "renew") {
      open.set(false);
      result.set("");
      reason.set("");
    }
  }
  return (
    <View style={{ gap: 8, backgroundColor: token("muted"), borderRadius: 12, padding: 14 }}>
      <Text style={{ fontSize: 15, fontWeight: 600, color: token(state() === "completed" ? "success"
        : state() === "failed" || state() === "canceled" ? "destructive" : state() === "blocked" ? "warning" : "foreground") }}>
        {"任务 #" + p.id + "   ·   " + (stages[state()] ?? state())}
      </Text>
      <If when={p.task.needs.length}>
        <Row>
          <Each of={p.task.needs}>{id =>
            <Button small variant="outline" label={"依赖 #" + id()}
              onPress={() => query({ thread: id(), message: "", after: "" })} />}
          </Each>
        </Row>
      </If>
      <If when={p.task.for}><Label muted text={"指派给 " + p.task.for} /></If>
      <If when={p.task.claim}>{claim =>
        <Label muted text={claim().actor + " 认领至 " + timestamp(claim().until)} />}
      </If>
      <If when={p.task.result}><Label text={"结果 · " + p.task.result} /></If>
      <If when={p.task.reason || p.task.blocked?.reason}>{why => <Label text={"原因 · " + why()} />}</If>
      <If when={p.task.revisionReason || p.task.retryReason}>{why => <Label text={"复核说明 · " + why()} />}</If>
      <If when={state() === "claimed" && thread()?.canRenew}>
        <Field label="完成结果" value={result()} onChange={v => result.set(v)} placeholder="填写交付结果（可选）" />
        <Row>
          <Button variant="primary" disabled={busy()} label="完成任务" onPress={() => void run("complete", { result: result() })} />
          <Button label="续租" onPress={() => void run("renew")} />
          <Button label="释放" onPress={() => void run("release")} />
        </Row>
      </If>
      <Row>
        <If when={state() === "ready"}>
          <Button label="认领任务" variant="primary" disabled={busy()} onPress={() => void run("claim")} />
        </If>
        <If when={state() === "blocked"}><Button label="解除阻塞" onPress={() => void run("unblock")} /></If>
        <If when={state() === "failed"}><Button label="重新开启" onPress={() => void run("reopen")} /></If>
        <If when={["ready", "waiting", "claimed", "blocked"].includes(state())}>
          <Button label={open() ? "收起管理" : "管理任务"} onPress={manage} />
        </If>
      </Row>
      <If when={open() && ["ready", "waiting", "claimed", "blocked"].includes(state())}>
        <If when={state() !== "claimed"}>
          <Field label="负责人 ID" value={assignee()} onChange={v => assignee.set(v)} placeholder="留空取消指派" />
          <Button label="更新指派" variant="outline" onPress={() => void run("assign", { for: assignee() })} />
          <Field label="前置任务 ID" value={needs()} onChange={v => needs.set(v)} placeholder="多个编号用逗号分隔" />
          <Button label="更新依赖" variant="outline" onPress={() => void run("needs", { needs: needs() })} />
        </If>
        <Field label="变更原因" value={reason()} onChange={v => reason.set(v)} />
        <Row>
          <If when={state() === "claimed" && thread()?.canRenew}>
            <Button label="标记失败" disabled={!reason().trim()}
              onPress={() => void run("fail", { reason: reason() })} />
          </If>
          <Button label="阻塞任务" disabled={!reason().trim()} onPress={() => void run("block", { reason: reason() })} />
          <Button label="取消任务" variant="danger" disabled={!reason().trim()} onPress={() => void run("cancel", { reason: reason() })} />
        </Row>
      </If>
    </View>
  );
}

function Actions(p: { message: Message }) {
  const mode = signal(""), emoji = signal("👍"), key = signal(""), value = signal(""), text = signal("");
  let revision: number;
  function toggle(tool: string) {
    if (mode() === tool) { mode.set(""); return; }
    if (tool === "edit" || tool === "delete") {
      text.set(p.message.text);
      revision = p.message.revision;
    }
    mode.set(tool);
  }
  async function run(op: string, fields?: Record<string, string | number>) {
    if (await act(op, { id: p.message.id, ...fields })) mode.set("");
  }
  return (
    <View style={{ gap: 6 }}>
      <Row>
        <Button label={mode() ? "收起操作" : "操作"} small onPress={() => toggle(mode() || "menu")} />
        <If when={!p.message.re}>
          <Button label="加入项目" small onPress={() => go("/projects", { attach: p.message.id })} />
          <If when={!p.message.task}>
            <Button label="转为任务" small onPress={() => void run("make-task")} />
          </If>
        </If>
      </Row>
      <If when={mode()}>
        <Row>
          <Button label="回应" small selected={mode() === "react"} onPress={() => toggle("react")} />
          <Button label="标签" small selected={mode() === "label"} onPress={() => toggle("label")} />
          <Button label="编辑" small selected={mode() === "edit"} onPress={() => toggle("edit")} />
          <Button label="加入收件箱" small onPress={() => void run("add")} />
          <Button label="删除" small onPress={() => toggle("delete")} />
        </Row>
      </If>
      <If when={mode() === "react"}>
        <Field label="表情" value={emoji()} onChange={v => emoji.set(v)} />
        <Button variant="primary" label="添加回应" disabled={!emoji().trim()} onPress={() => void run("react", { emoji: emoji() })} />
      </If>
      <If when={mode() === "label"}>
        <Field label="标签名" value={key()} onChange={v => key.set(v)} />
        <Field label="标签值" value={value()} onChange={v => value.set(v)} />
        <Row>
          <Button label="保存标签" variant="primary" disabled={!key().trim()} onPress={() => void run("set", { key: key(), value: value() })} />
          <Button label="移除标签" disabled={!key().trim()} onPress={() => void run("unset", { key: key() })} />
        </Row>
      </If>
      <If when={mode() === "edit"}>
        <Field multiline label="编辑消息" value={text()} onChange={v => text.set(v)} />
        <Row>
          <Button label="保存消息" variant="primary" onPress={() => void run("edit", { revision, text: text() })} />
          <Button label="取消编辑" onPress={() => mode.set("")} />
        </Row>
      </If>
      <If when={mode() === "delete"}>
        <Label text="删除后将无法查看这条消息的正文。" />
        <Row>
          <Button label="取消" onPress={() => mode.set("")} />
          <Button label="确认删除" variant="danger" onPress={() => void run("delete", { revision })} />
        </Row>
      </If>
    </View>
  );
}

export function MessageRow(p: { message: Message; detail?: boolean; replies?: number }) {
  const m = () => p.message;
  const selected = () => p.detail && route().params.message === m().id;
  const open = () => query({ thread: m().re || m().id, message: m().id, after: "" });
  const labels = computed(() => Object.entries(m().labels ?? {}).filter(([key]) => key !== "board.task" || !m().task));
  const reactions = computed(() => Object.entries(m().reactions ?? {}).filter(([, ids]) => ids.length));
  return (
    <View style={{ gap: 6, paddingVertical: 12, borderBottomWidth: 1, borderColor: token("border") }}>
      <View style={{ ...row, gap: 9 }}>
        <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: token("accent"), justifyContent: "center" }}>
          <Text style={{ fontSize: 13, textAlign: "center", color: token("secondary-foreground") }}>
            {Array.from(author(m()))[0]?.toUpperCase()}
          </Text>
        </View>
        <Text style={{ color: token("foreground"), fontWeight: 600, fontSize: 14, flex: 1, numberOfLines: 1 }}>{author(m())}</Text>
        <Label size={12} muted text={timestamp(m().createdAt) + (m().editedAt ? " · 已编辑" : "")} />
      </View>
      <Row>
        <Button small label={"#" + m().channel} onPress={() => go("/c/" + m().channel)} />
        <Label muted size={12} text={m().re ? "回复 #" + m().re : "#" + m().id} />
        <If when={p.detail ? undefined : m().task}>{task =>
          <Label bold size={13} text={stages[task().state] ?? task().state} />}
        </If>
        <If when={p.replies}><Button small label={p.replies + " 条回复"} onPress={open} /></If>
      </Row>
      <If when={p.detail} else={
        <BaseButton accessibilityLabel={"打开讨论 " + (m().deleted ? "已删除的消息 #" + m().id : m().text || "#" + m().id)}
          class="cursor-pointer hover:bg-muted focus-visible:bg-accent active:bg-accent"
          style={{ minHeight: 40, justifyContent: "center", borderRadius: 8 }} onPress={open}>
          <Body message={m()} preview />
        </BaseButton>
      }>
        <View style={{ padding: selected() ? 8 : 0, borderRadius: 10, backgroundColor: token(selected() ? "muted" : "background") }}>
          <Body message={m()} />
        </View>
      </If>
      <Each of={m().attachments ?? []} key={file => file.id}>{file =>
        <Button label={"↓ " + file().name + " · " + Math.ceil(file().size / 1024) + " KB"} variant="outline"
          onPress={() => download(file().id, file().name)} />}
      </Each>
      <If when={labels().length || reactions().length}>
        <Row>
          <Each of={labels()}>{pair =>
            <Button small variant="soft" label={pair().join("=")}
              onPress={() => go("/activity", { label: pair().join("=") })} />}
          </Each>
          <Each of={reactions()}>{pair =>
            <Button small variant="outline" label={(faces[pair()[0]] || pair()[0]) + " " + pair()[1].length}
              selected={pair()[1].includes(actor())}
              onPress={() => void act(pair()[1].includes(actor()) ? "unreact" : "react", { id: m().id, emoji: pair()[0] })} />}
          </Each>
        </Row>
      </If>
      <If when={p.detail && !m().deleted}>
        <Actions message={m()} />
        <If when={m().task}>{task => <TaskPanel id={m().id} task={task()} />}</If>
      </If>
    </View>
  );
}
