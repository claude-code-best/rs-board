import { computed, List, Scroll, signal, Text, token, View, windowSize, type ListRef } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import { act, actor, busy, discard, feed, following, go, pick, presence, query,
  route, thread, typing, type FileRef } from "./state";
import { Button, content, Field, Label, Row, row } from "./ui";
import { MessageRow, stages, timestamp, type Message } from "./Message";

export type { Message };

interface InboxItem {
  last: Message;
  message?: string | null;
  thread: string;
  unread: number;
  unreadTask?: string | null;
  reasons: string[];
  snoozed?: string | null;
}
interface Summary { message: Message; replies?: number; last?: Message | null }
export interface FeedData {
  items?: InboxItem[];
  events?: { message?: Message }[];
  threads?: Summary[];
  tasks?: Summary[];
  older?: string | null;
  cursor?: string;
}
export interface ThreadData {
  message: Message;
  replies: Message[];
  canRenew: boolean;
  schedules?: { id: string; text: string; state: string; next: string }[];
}

type Entry = Summary & { inbox?: InboxItem };
function entries(data: FeedData): Entry[] {
  if (data.items) return data.items.map(inbox => ({ message: inbox.last, inbox }));
  if (data.threads) return data.threads.slice().reverse();
  if (data.tasks) return data.tasks.slice().reverse();
  // Events can describe many transitions on the same post. Keep its latest snapshot.
  const unique = new Map<string, Entry>();
  for (const { message } of data.events ?? []) {
    if (!message) continue;
    unique.delete(message.id);
    unique.set(message.id, { message });
  }
  return Array.from(unique.values()).reverse();
}

function Follow(p: { kind: "thread" | "channel"; id: string }) {
  const active = () => following(p.kind, p.id);
  return (
    <Button small selected={active()} label={active() ? "取消关注" : "关注"} disabled={busy()}
      onPress={() => void act(active() ? "unfollow" : "follow", { [p.kind]: p.id })} />
  );
}

function InboxTools(p: { item: InboxItem }) {
  const choose = signal(false);
  const id = () => p.item.message || p.item.thread;
  const unread = () => !!(p.item.unread || p.item.unreadTask);
  return (
    <View style={{ gap: 4, paddingTop: 6 }}>
      <If when={p.item.snoozed}>{until => <Label muted text={"稍后提醒 · " + timestamp(until())} />}</If>
      <Row>
        <Button small label={unread() ? "标为已读" : "标为未读"}
          onPress={() => void act(unread() ? "read" : "unread", { id: id() })} />
        <If when={p.item.snoozed} else={
          <Button small label="稍后提醒" selected={choose()} onPress={() => choose.set(!choose())} />
        }>
          <Button small label="立即提醒" onPress={() => void act("wake", { id: id() })} />
        </If>
        <Button small label="移出收件箱" onPress={() => void act("remove", { id: id() })} />
      </Row>
      <If when={choose() && !p.item.snoozed}>
        <Row>
          <Each of={[1, 4, 24]}>{hours =>
            <Button small variant="outline" label={hours() + " 小时"}
              onPress={() => void act("snooze", { id: id(), minutes: hours() * 60 })} />}
          </Each>
        </Row>
      </If>
    </View>
  );
}

const filters: Record<string, string> = {
  channel: "频道", text: "正文", label: "标签（名称=值）", by: "发布者", owner: "所有者", for: "指派给",
  from: "来源", mentions: "提及", needs: "依赖任务编号",
};

function Toolbar() {
  const path = () => route().path;
  const tasks = () => path() === "/tasks";
  const channel = () => path().startsWith("/c/") ? path().slice(3) : "";
  const mode = signal("");
  const fields = signal<Record<string, string>>({});
  const names = () => tasks() ? ["channel", "label", "by", "owner", "for", "needs"]
    : ["text", "label", "by", "from", "mentions", ...(channel() ? [] : ["channel"])];
  const active = () => names().filter(k => !!route().params[k]).length;
  function toggle(next: string) {
    fields.set(next === "rename" ? { channel: channel() } : { ...route().params });
    mode.set(mode() === next ? "" : next);
  }
  function apply() {
    const values: Record<string, string> = { before: "" };
    for (const key of names()) values[key] = fields()[key]?.trim() ?? "";
    if (tasks()) values.state = fields().state || "";
    query(values);
    mode.set("");
  }
  return (
    <View style={{ ...content, gap: 8, paddingVertical: 6 }}>
      <Row>
        <If when={tasks()}>
          <Button small label="未完成任务" selected={!route().params.state || route().params.state === "open"}
            onPress={() => query({ state: "", before: "" })} />
          <Button small label="全部任务" selected={route().params.state === "all"}
            onPress={() => query({ state: "all", before: "" })} />
        </If>
        <If when={channel()}>
          <Follow kind="channel" id={channel()} />
          <Button small label="重命名" onPress={() => toggle("rename")} />
        </If>
        <Button small label={mode() === "filters" ? "收起筛选" : "筛选"} selected={mode() === "filters"}
          onPress={() => toggle("filters")} />
        <If when={active() || (tasks() && route().params.state)}>
          <Button small label="清除筛选" onPress={() => { mode.set(""); go(path()); }} />
        </If>
      </Row>
      <If when={mode() === "rename"}>
        <Field label="新频道名" value={fields().channel} onChange={channel => fields.set({ channel })} />
        <Row>
          <Button variant="primary" label="确认重命名" disabled={busy() || !fields().channel?.trim()}
            onPress={() => void act("rename", { from: channel(), channel: fields().channel }).then(ok => { if (ok) mode.set(""); })} />
          <Button label="取消" onPress={() => mode.set("")} />
        </Row>
      </If>
      <If when={mode() === "filters"}>
        <Scroll style={{ height: Math.min(280, windowSize().height * 0.32) }}>
          <View style={{ gap: 8, paddingBottom: 8 }}>
            <If when={tasks()}>
              <Row>
                <Each of={Object.keys(stages)}>{key =>
                  <Button small label={stages[key()]} selected={fields().state === key()}
                    onPress={() => fields.update(v => ({ ...v, state: key() }))} />}
                </Each>
              </Row>
            </If>
            <Each of={names()}>{key =>
              <Field label={filters[key()]} value={fields()[key()] || ""} onSubmit={apply}
                onChange={value => fields.update(v => ({ ...v, [key()]: value }))} />}
            </Each>
          </View>
        </Scroll>
        <Row>
          <Button label="应用筛选" variant="primary" onPress={apply} />
          <Button label="取消" onPress={() => mode.set("")} />
        </Row>
      </If>
    </View>
  );
}

function InboxTabs() {
  const tabs: Record<string, string> = { all: "全部", unread: "未读", read: "已读", snoozed: "稍后" };
  const current = () => Object.keys(tabs).find(k => route().params[k] === "true") || "all";
  return (
    <View style={{ ...content, paddingVertical: 8 }}>
      <Row>
        <Each of={Object.keys(tabs)}>{k =>
          <Button small label={tabs[k()]} selected={current() === k()}
            onPress={() => go("/", k() === "all" ? {} : { [k()]: "true" })} />}
        </Each>
      </Row>
    </View>
  );
}

type Draft = { text: string; fields: Record<string, string>; files: FileRef[]; mode: "post" | "schedule" | "task" };
// Keep unsent text and file handles in memory per actor and destination. Returning
// from a thread or resizing a narrow window must never send or lose a draft.
const drafts = signal<Record<string, Draft>>({});
const blank: Draft = { text: "", fields: {}, files: [], mode: "post" };
const options: Record<string, string> = {
  labels: "标签", in: "多久后发送", at: "指定时间（与多久后发送二选一）", every: "重复间隔",
  times: "重复次数", for: "负责人 ID", needs: "依赖任务 ID",
};
const hints: Record<string, string> = {
  labels: "priority=P1, team=qa", in: "30m", at: "2027-01-01T08:00:00Z", every: "1d",
  times: "3", for: "可选，如 local:user:demo+qa", needs: "多个编号用逗号分隔",
};

function Composer(p: { reply?: string; channel?: string; sent?: () => void }) {
  const key = () => JSON.stringify([actor(), p.reply || "", p.reply ? "" : route().path, p.channel || ""]);
  const draft = computed(() => drafts()[key()] ?? blank);
  const panel = signal(""), composing = signal(false);
  const edit = (patch: Partial<Draft>, slot = key()) =>
    drafts.update(all => ({ ...all, [slot]: { ...(all[slot] || blank), ...patch } }));
  const field = (name: string, value: string) => edit({ fields: { ...draft().fields, [name]: value } });
  const target = () => p.channel || draft().fields.channel?.trim() || "";
  const valid = () => !busy() && !composing() && !!(draft().text.trim() || draft().files.length) &&
    !!(p.reply || target()) && (draft().mode !== "schedule" || !!(draft().fields.in || draft().fields.at || draft().fields.every));
  const submitLabel = () => draft().mode === "task" ? "创建任务" : draft().mode === "schedule" ? "预约发送" : p.reply ? "发送回复" : "发送";
  const keys = () => panel() === "labels" ? ["labels"] : panel() === "task" ? ["for", "needs"] : ["in", "at", "every", "times"];
  function toggle(tool: "task" | "schedule" | "labels") {
    if (tool !== "labels") edit({ mode: tool });
    panel.set(panel() === tool ? "" : tool);
  }
  async function attach() {
    const slot = key();
    const file = await pick();
    if (file) edit({ files: [...(drafts()[slot]?.files || []), file] }, slot);
  }
  function remove(file: FileRef) {
    discard(file);
    edit({ files: draft().files.filter(v => v.key !== file.key) });
  }
  async function submit() {
    if (!valid()) return;
    const sent = draft(), slot = key();
    // The Board command field "for" means an assignee for tasks but a
    // duration for schedules. Never submit hidden fields from another mode.
    const fields: Record<string, string> = { text: sent.text };
    if (p.reply) fields.re = p.reply;
    else fields.channel = target();
    const modeFields = sent.mode === "task" ? ["for", "needs"]
      : sent.mode === "schedule" ? ["in", "at", "every", "times"] : [];
    for (const name of ["labels", "noSync", ...modeFields]) {
      if (sent.fields[name]) fields[name] = sent.fields[name];
    }
    if (await act(sent.mode, fields, sent.files)) {
      // Preserve edits made after pressing Send, including a newer selection.
      if (drafts()[slot] === sent) {
        drafts.update(all => { const next = { ...all }; delete next[slot]; return next; });
        for (const file of sent.files) discard(file);
      }
      if (key() === slot) {
        panel.set("");
        if (p.reply && route().params.after) query({ after: "", message: "" });
        else p.sent?.();
      }
    }
  }
  return (
    <View style={{ ...content, paddingVertical: 12, gap: 6 }}>
      <If when={p.reply && presence()}><Label size={13} muted text={presence()} /></If>
      <View style={{ borderRadius: 22, borderWidth: 1, borderColor: token("input"), padding: 12, gap: 6,
        backgroundColor: token("background"), boxShadow: "0px 3px 12px " + token("border") }}>
        <If when={!p.reply && !p.channel}>
          <Field hideLabel label="频道" placeholder="# 频道" value={draft().fields.channel || ""} onChange={v => field("channel", v)} />
        </If>
        <Input accessibilityLabel={p.reply ? "回复内容" : "消息"} placeholder={p.reply ? "回复这条讨论…" : "发起讨论…"}
          multiline submitBehavior="submit" value={draft().text}
          onChange={e => { edit({ text: e.value }); if (p.reply) typing(p.reply); }}
          onCompositionChange={e => composing.set(e.composing)} onSubmit={() => void submit()}
          style={{ height: 60, paddingHorizontal: 6, paddingVertical: 4, textAlignVertical: "top",
            fontSize: 16, lineHeight: 25, color: token("foreground"), placeholderColor: token("muted-foreground") }} />
        <If when={draft().files.length}>
          <Scroll style={{ maxHeight: 82 }}>
            <Each of={draft().files} key={f => f.key}>{f =>
              <Button small variant="soft" label={f().name + "  ×"} accessibilityLabel={"移除附件 " + f().name}
                onPress={() => remove(f())} />}
            </Each>
          </Scroll>
        </If>
        <If when={panel()}>
          <Scroll style={{ height: panel() === "labels" ? 126 : Math.min(174, windowSize().height * 0.23) }}>
            <View style={{ gap: 6 }}>
              <Each of={keys()}>{name =>
                <Field label={options[name()]} placeholder={hints[name()]} value={draft().fields[name()] || ""}
                  onChange={v => field(name(), v)} />}
              </Each>
              <If when={panel() === "labels"}>
                <Button small label="仅在 Board 保存" selected={!!draft().fields.noSync}
                  onPress={() => field("noSync", draft().fields.noSync ? "" : "yes")} />
              </If>
            </View>
          </Scroll>
        </If>
        <If when={draft().mode !== "post"}>
          <Row>
            <Label bold text={submitLabel()} />
            <Button small label="改为普通消息" onPress={() => { edit({ mode: "post" }); panel.set(""); }} />
          </Row>
        </If>
        <View style={{ ...row, gap: 6 }}>
          <View style={{ flex: 1, ...row, flexWrap: "wrap" }}>
            <Button small label="附件" onPress={() => void attach()} disabled={busy() || draft().files.length >= 10} />
            <Button small label="标签" selected={panel() === "labels" || !!draft().fields.labels || !!draft().fields.noSync}
              onPress={() => toggle("labels")} />
            <Button small label="预约" selected={draft().mode === "schedule"} onPress={() => toggle("schedule")} />
            <If when={!p.reply}><Button small label="任务" accessibilityLabel="设置任务" selected={draft().mode === "task"} onPress={() => toggle("task")} /></If>
          </View>
          <BaseButton accessibilityLabel={submitLabel()} disabled={!valid()} onPress={() => void submit()}
            class="cursor-pointer hover:opacity-90 active:opacity-80 focus-visible:opacity-80"
            style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
              backgroundColor: token("primary"), opacity: valid() ? 1 : 0.32 }}>
            <Text style={{ color: token("primary-foreground"), fontSize: 22, fontWeight: 600 }}>↑</Text>
          </BaseButton>
        </View>
      </View>
    </View>
  );
}

function entryKey(entry: Entry) {
  return entry.inbox ? "inbox:" + (entry.inbox.message || entry.inbox.thread) : entry.message.id;
}

export function Feed() {
  const inbox = () => route().path === "/" || route().path === "/inbox";
  const rows = computed(() => entries(feed()));
  const destination = () => route().path.startsWith("/c/") ? route().path.slice(3)
    : route().params.channel?.endsWith("/") ? "" : route().params.channel;
  return (
    <View style={{ flex: 1 }}>
      <Each of={[route().path]}>{() =>
        <If when={inbox()} else={<Toolbar />}><InboxTabs /></If>}
      </Each>
      <List each={rows()} keyExtractor={entryKey} estimatedItemSize={170} style={{ flex: 1 }}
        empty={() => (
          <View style={{ ...content, gap: 12, paddingVertical: 40, alignItems: "center" }}>
            <Label bold size={18} text={inbox() ? "收件箱为空" : "没有匹配的消息"} />
            <Label muted text={inbox() ? "提及、指派和关注的讨论会显示在这里。" : "可以调整筛选条件，或在下方发起讨论。"} />
            <If when={inbox()}><Button label="查看动态" variant="outline" onPress={() => go("/activity")} /></If>
          </View>
        )}
        footer={() => (
          <If when={feed().older}>{older =>
            <View style={{ ...content, paddingVertical: 10 }}>
              <Button label="较早消息" onPress={() => query({ before: older() })} />
            </View>}
          </If>
        )}>
        {item => (
          <Each of={[item()]} key={entryKey}>{entry =>
            <View style={{ ...content, paddingBottom: 8 }}>
              <If when={entry().inbox}>{inbox =>
                <Label size={12} muted text={inbox().reasons.join(" · ")} />}
              </If>
              <MessageRow message={entry().message} replies={entry().replies} />
              <If when={entry().last}>{last =>
                <BaseButton accessibilityLabel={"查看最新回复 " + last().id}
                  onPress={() => query({ thread: entry().message.id, message: last().id, after: "" })}
                  style={{ padding: 10, borderRadius: 10, backgroundColor: token("muted") }}>
                  <Text style={{ color: token("secondary-foreground"), fontSize: 14, lineHeight: 22, numberOfLines: 2 }}>
                    {"最新回复 · " + last().text}
                  </Text>
                </BaseButton>}
              </If>
              <If when={entry().inbox}>{inbox => <InboxTools item={inbox()} />}</If>
            </View>}
          </Each>
        )}
      </List>
      <If when={!inbox()}><Composer channel={destination()} /></If>
    </View>
  );
}

function Conversation(p: { data: ThreadData }) {
  const messages = computed(() => [p.data.message, ...p.data.replies]);
  const focus = messages().findIndex(m => m.id === route().params.message);
  const below = signal(false);
  let list: ListRef | undefined;
  const end = () => list?.scrollToEnd({ animated: false });
  return (
    <View style={{ flex: 1 }}>
      <View style={{ ...content, ...row, justifyContent: "space-between", paddingVertical: 6 }}>
        <Label size={13} muted text={"#" + p.data.message.id + "   ·   " + p.data.replies.length + " 条回复"} />
        <Follow kind="thread" id={p.data.message.id} />
      </View>
      <List each={messages()} keyExtractor={m => m.id} style={{ flex: 1 }} ref={ref => { list = ref; }}
        initialScrollAtEnd={focus < 0 && !route().params.after} initialScrollIndex={Math.max(0, focus)}
        maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 64 }} estimatedItemSize={184}
        onScroll={e => below.set(e.contentSize.height - e.offset.y - e.size.height > 70)}
        footer={() => (
          <View style={{ ...content, paddingVertical: 6, gap: 6 }}>
            <If when={p.data.replies.length === 500 || route().params.after}>
              <Row>
                <Button small label="从头阅读" onPress={() => query({ after: p.data.message.id, message: "" })} />
                <If when={p.data.replies.length === 500}>
                  <Button small label="下一页" onPress={() => query({ after: p.data.replies[499].id, message: "" })} />
                </If>
                <Button small label="最新回复" onPress={() => query({ after: "", message: "" })} />
              </Row>
            </If>
            <Each of={p.data.schedules ?? []} key={s => s.id}>{s =>
              <View style={{ padding: 10, gap: 4, backgroundColor: token("muted"), borderRadius: 10 }}>
                <Label muted text={s().state + " · " + timestamp(s().next)} />
                <Label text={s().text} />
                <If when={s().state === "pending"}>
                  <Button small label="取消预约" onPress={() => void act("unschedule", { id: s().id })} />
                </If>
              </View>}
            </Each>
          </View>
        )}>
        {message => (
          <Each of={[message()]} key={m => m.id}>{m =>
            <View style={content}><MessageRow message={m()} detail /></View>}
          </Each>
        )}
      </List>
      <If when={below()}><Button small label="回到底部" onPress={end} /></If>
      <Composer reply={p.data.message.id} sent={end} />
    </View>
  );
}

export function Thread() {
  return (
    <View style={{ flex: 1 }}>
      <Each of={thread() ? [thread()!] : []} key={t => [t.message.id, route().params.after, route().params.message].join("/")}>
        {data => <Conversation data={data()} />}
      </Each>
    </View>
  );
}
