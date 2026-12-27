import { cleanup, effect, List, Scroll, signal, Text, token, View } from "nsh";
import {
  act, busy, data, discard, download, error, go, narrow, openLink, pick, project, projects,
  query, refresh, route, type FileRef, type Project, type ProjectSummary, type Resource,
} from "./state";
import { Button, Card, Field, Heading, Label, Row, Section, content, row } from "./ui";

const kinds = { note: "笔记", rule: "规则", link: "链接", thread: "讨论", attachment: "文件" };
type Kind = keyof typeof kinds;
const filters = { active: "进行中", archived: "已归档", all: "全部" };
const roleName = (role: string) => role === "owner" ? "所有者" : role === "editor" ? "可编辑" : "仅查看";
const writable = (p: ProjectSummary) => !p.archived && (p.role === "owner" || p.role === "editor");
const revision = (p: ProjectSummary) => ({ id: p.id, ifVersion: p.version });
const destination = (p: ProjectSummary) => p.id + ":" + p.version;
const attach = () => route().params.attach || "";

type Draft =
  | { action: "create"; source: null }
  | { action: "edit" | "archive" | "members"; source: Project }
  | { action: "resource"; source: Project; kind: Kind; item?: Resource }
  | { action: "remove" | "move"; source: Project; item: Resource };
type Start = (draft: Draft) => void;

// The same action works in the chooser and in a newly created project.
function ProjectAction(p: { data: ProjectSummary }) {
  const pin = () => p.data.pinned ? "unpin" : "pin";
  return (
    <If when={attach()} else={
      <Button label={p.data.pinned ? "取消置顶" : "置顶"} small disabled={busy()}
        onPress={() => void act("project-" + pin(), revision(p.data))} />
    }>
      <If when={writable(p.data)}>
        <Button label="加入项目" variant="outline" disabled={busy()}
          onPress={() => void act("project-resource", {
            ...revision(p.data), kind: "thread", value: attach(), openProject: "yes",
          })} />
      </If>
    </If>
  );
}

function Library(p: { start: Start }) {
  const search = signal(route().params.q || "");
  const filter = () => route().params.state || "active";
  const find = () => query({ q: search().trim() });
  effect(() => search.set(route().params.q || ""));
  return (
    <View style={{ flex: 1 }}>
      <View style={{ ...content, paddingVertical: 16, gap: 12 }}>
        <View style={{ ...row, justifyContent: "space-between" }}>
          <Heading title="项目库" />
          <Button label="新建项目" variant="primary" onPress={() => p.start({ action: "create", source: null })} />
        </View>
        <If when={attach()}>
          <Row>
            <Label text={"将讨论 #" + attach() + " 加入项目"} bold />
            <Button label="取消" small onPress={() => go("/activity", { thread: attach() })} />
          </Row>
        </If>
        <View style={{ ...row, gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Field label="搜索项目" placeholder="搜索项目、资料或路径" hideLabel
              value={search()} onChange={(v) => search.set(v)} onSubmit={find} />
          </View>
          <Button label="搜索" variant="outline" onPress={find} />
        </View>
        <Row>
          <Each of={Object.entries(filters)}>
            {(pair) => <Button label={pair()[1]} small selected={filter() === pair()[0]}
              onPress={() => query({ state: pair()[0], q: search().trim() })} />}
          </Each>
        </Row>
      </View>
      <List each={projects()} keyExtractor={(entry) => entry.id} estimatedItemSize={140}
        style={{ flex: 1 }}
        empty={() => (
          <View style={{ ...content, paddingBottom: 12 }}>
            <If when={!projects().length && !busy()}>
              <Card>
                <Section title={route().params.q ? "没有匹配的项目" :
                  filter() === "archived" ? "还没有归档项目" : "把相关资料放在一起"} />
                <If when={route().params.q} else={
                  <Label text="在项目里整理指引、笔记、规则、链接、文件和已有的讨论。" muted />
                }>
                  <Row><Button label="清除搜索" onPress={() => query({ q: "" })} /></Row>
                </If>
              </Card>
            </If>
          </View>
        )}>
        {(entry) => (
          <View style={{ ...content, paddingBottom: 12 }}>
            <Card>
              <View style={{ ...row, gap: 8 }}>
                <Button label={entry().name} style={{ flex: 1, justifyContent: "flex-start" }}
                  onPress={() => go("/projects/" + entry().id, { ...route().params })} />
                <ProjectAction data={entry()} />
              </View>
              <If when={entry().description}><Label text={entry().description} /></If>
              <Label muted size={13} text={[
                entry().pinned ? "已置顶" : "", entry().archived ? "已归档" : "",
                roleName(entry().role), entry().resourceCount + " 条资料",
              ].filter(Boolean).join("  ·  ")} />
            </Card>
          </View>
        )}
      </List>
    </View>
  );
}

function Readable(p: { text: string }) {
  const expanded = signal(false);
  const long = () => p.text.length > 300 || p.text.split("\n").length > 5;
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ userSelect: "text", fontSize: 15, lineHeight: 24, color: token("foreground"),
        numberOfLines: long() && !expanded() ? 5 : undefined }}>{p.text}</Text>
      <If when={long()}>
        <Row><Button small label={expanded() ? "收起" : "展开全文"} onPress={() => expanded.set(!expanded())} /></Row>
      </If>
    </View>
  );
}

function ResourceRow(p: { data: Project; item: Resource; start: Start }) {
  const kind = () => p.item.kind as Kind;
  const name = () => p.item.name || "来源不可用";
  const available = () => p.item.kind !== "unavailable";
  return (
    <Card>
      <View style={{ ...row, gap: 10 }}>
        <Label text={kinds[kind()] || "不可用"} size={13} muted />
        <View style={{ flex: 1 }}>
          <If when={kind() === "thread"}>
            <Button label={"#" + p.item.value + " · " + name()} selected={route().params.thread === p.item.value}
              style={{ justifyContent: "flex-start" }}
              onPress={() => query({ thread: p.item.value, message: "", after: "" })} />
          </If>
          <If when={kind() === "attachment"}>
            <Button label={"下载 · " + name()} variant="outline" style={{ justifyContent: "flex-start" }}
              onPress={() => download(p.item.value, p.item.sourceName || name())} />
          </If>
          <If when={kind() === "link"}>
            <Button label={name() + " ↗"} style={{ justifyContent: "flex-start" }}
              onPress={() => openLink(p.item.value)} />
          </If>
          <If when={kind() === "rule" || kind() === "note"}><Label text={name()} bold /></If>
          <If when={!available()}><Label text="来源已删除或无权查看" muted /></If>
        </View>
      </View>
      <If when={kind() === "rule" && p.item.globs?.length}>
        <Label text={p.item.globs?.join("  ·  ") || ""} muted size={13} />
      </If>
      <If when={kind() === "link" || kind() === "note" || kind() === "rule"}>
        <Readable text={p.item.value} />
      </If>
      <If when={writable(p.data)}>
        <Row>
          <If when={available()}>
            <Button label="编辑" accessibilityLabel={"编辑 " + name()} small
              onPress={() => p.start({
                action: "resource", source: p.data, item: p.item, kind: kind(),
              })} />
            <Button label="移动" accessibilityLabel={"移动 " + name()} small
              onPress={() => p.start({ action: "move", source: p.data, item: p.item })} />
          </If>
          <Button label="移除" accessibilityLabel={"移除 " + name()} small
            onPress={() => p.start({ action: "remove", source: p.data, item: p.item })} />
        </Row>
      </If>
    </Card>
  );
}

function Details(p: { data: Project; start: Start }) {
  const owner = () => p.data.role === "owner";
  return (
    <List each={p.data.resources} keyExtractor={(item) => item.id} estimatedItemSize={148}
      style={{ flex: 1 }} header={() => (
        <View style={{ ...content, paddingTop: 20, paddingBottom: 16, gap: 16 }}>
          <View style={{ ...row, justifyContent: "space-between" }}>
            <Button label="返回项目列表" small onPress={() => go("/projects", {
              q: route().params.q || "", state: route().params.state || "", attach: attach(),
            })} />
            <ProjectAction data={p.data} />
          </View>
          <View style={{ gap: 6 }}>
            <Heading title={p.data.name} />
            <Label muted size={13} text={roleName(p.data.role) + "  ·  " + p.data.id} />
            <If when={p.data.description}><Readable text={p.data.description} /></If>
            <If when={p.data.archived}><Label text="已归档，项目资料为只读。" bold /></If>
            <If when={attach()}><Label text={"待关联的讨论 #" + attach()} muted /></If>
            <Row>
              <If when={writable(p.data)}>
                <Button small label="编辑项目" onPress={() => p.start({ action: "edit", source: p.data })} />
              </If>
              <If when={owner()} else={<Label text={"所有者 · " + p.data.owner} muted />}>
                <Button small label="共享与成员" onPress={() => p.start({ action: "members", source: p.data })} />
                <If when={p.data.archived} else={
                  <Button small label="归档项目" onPress={() => p.start({ action: "archive", source: p.data })} />
                }>
                  <Button small label="恢复项目" disabled={busy()} onPress={() => void act("project-restore", revision(p.data))} />
                </If>
              </If>
            </Row>
          </View>
          <If when={p.data.instructions}>
            <View style={{ gap: 6, padding: 16, borderRadius: 12, backgroundColor: token("muted") }}>
              <Label text="项目指引" bold size={14} />
              <Readable text={p.data.instructions} />
            </View>
          </If>
          <Section title={"项目资料 · " + p.data.resources.length} />
          <If when={writable(p.data)}>
            <Row>
              <Each of={Object.keys(kinds) as Kind[]}>
                {(kind) => <Button small variant="outline" label={"＋ " + kinds[kind()]}
                  onPress={() => p.start({ action: "resource", source: p.data, kind: kind() })} />}
              </Each>
            </Row>
          </If>
          <If when={!p.data.resources.length}><Label text="暂无项目资料" muted /></If>
        </View>
      )}>
      {(item) => (
        <Each of={[item()]} key={(resource) => resource.id}>
          {(resource) => (
            <View style={{ ...content, paddingBottom: 12 }}>
              <ResourceRow data={p.data} item={resource()} start={p.start} />
            </View>
          )}
        </Each>
      )}
    </List>
  );
}

function MoveTargets(p: { source: Project; choice: string; choose: (value: string) => void }) {
  const targets = () => projects().filter((item) => writable(item) && item.id !== p.source.id);
  return (
    <View style={{ gap: 12 }}>
      <Label text="目标项目的成员将能看到这条资料。原讨论和附件仍受 Board 权限限制。" />
      <If when={data().moveFailure}>
        <Label text="无法获取目标项目，请刷新重试。原资料未移动。" />
      </If>
      <If when={!data().moveFailure && !targets().length}><Label text="没有其他可编辑的项目，请先创建项目。" muted /></If>
      <Each of={targets()} key={(entry) => entry.id}>
        {(entry) => (
          <Card>
            <Button label={entry().name} accessibilityLabel={entry().name + " " + entry().id}
              variant="outline" selected={p.choice === destination(entry())}
              onPress={() => p.choose(destination(entry()))} />
            <Label text={entry().id} muted size={13} />
          </Card>
        )}
      </Each>
      <If when={p.choice && !targets().some((item) => destination(item) === p.choice)}>
        <Label text="目标项目已变更，请重新选择。" bold />
      </If>
    </View>
  );
}

function Members(p: {
  source: Project; principal: string; role: string;
  select: (id: string, role: string) => void;
}) {
  return (
    <View style={{ gap: 12 }}>
      <Label text={"所有者 · " + p.source.owner} />
      <Label text="共享适用于整个 Board 账号，包括该账号的所有身份。讨论和文件仍受来源权限限制。" muted />
      <Each of={Object.entries(p.source.members)} key={(entry) => entry[0]}>
        {(entry) => (
          <Card>
            <Label text={entry()[0]} bold />
            <Row>
              <Label text={roleName(entry()[1])} muted />
              <Button label="调整权限" small onPress={() => p.select(entry()[0], entry()[1])} />
              <Button label="移除成员" small onPress={() => p.select(entry()[0], "remove")} />
            </Row>
          </Card>
        )}
      </Each>
      <If when={p.role === "remove"} else={
        <View style={{ gap: 10 }}>
          <Field label="账号 ID" placeholder="tailscale:user:lee@example.org" value={p.principal}
            onChange={(v) => p.select(v, p.role)} />
          <Row>
            <Button label="仅查看" selected={p.role === "viewer"} onPress={() => p.select(p.principal, "viewer")} />
            <Button label="可编辑" selected={p.role === "editor"} onPress={() => p.select(p.principal, "editor")} />
          </Row>
        </View>
      }>
        <Label text={"移除 " + p.principal + " 后，该账号将失去项目访问权限。"} />
      </If>
    </View>
  );
}

// Each editor owns one immutable snapshot. A refresh may reveal a conflict,
// but never silently advances the version sent with the user's draft.
function Editor(p: { draft: Draft; close: () => void }) {
  const draft = p.draft;
  const source = draft.source;
  const op = draft.action;
  const item = "item" in draft ? draft.item : undefined;
  const kind = op === "resource" ? draft.kind : undefined;
  const alias = kind === "thread" || kind === "attachment";
  const version = signal(source?.version ?? 0);
  const current = () => project()?.id === source?.id ? project() : null;
  const latest = () => current()?.resources.find((r) => r.id === item?.id);
  const unavailable = () => {
    if (!item) return false;
    const live = latest();
    return !live || (op !== "remove" && live.kind !== item.kind) || (kind === "attachment" && !live.value);
  };
  const stale = () => !!current() && current()?.version !== version();
  const name = signal(kind ? (alias ? item?.customName : item?.name) || "" : source?.name || "");
  const description = signal(source?.description || "");
  const instructions = signal(source?.instructions || "");
  const value = signal(kind === "attachment" ? "" : item?.value || "");
  const globs = signal(item?.globs?.join("\n") || "");
  const principal = signal("");
  const role = signal("viewer");
  const choice = signal("");
  const file = signal<FileRef | null>(null);
  const picking = signal(false);
  const failed = signal(false);
  const uploaded = signal("");
  let closed = false;
  function replaceFile(next: FileRef | null) {
    const old = file();
    if (old) discard(old);
    file.set(next);
  }
  cleanup(() => {
    closed = true;
    const old = file();
    if (old) discard(old);
  });
  async function chooseFile() {
    if (picking()) return;
    picking.set(true);
    try {
      const next = await pick();
      if (next && closed) discard(next);
      else if (next) replaceFile(next);
    } finally {
      if (!closed) picking.set(false);
    }
  }

  const valid = () => {
    if (busy() || picking() || stale()) return false;
    const live = current();
    if (source && (!live || (op !== "members" && !writable(live)))) return false;
    if (unavailable()) return false;
    if (op === "move") return projects().some((target) =>
      target.id !== source?.id && writable(target) && destination(target) === choice());
    if (op === "members") return !!principal().trim();
    if (op === "archive" || op === "remove") return true;
    if (!alias && !name().trim()) return false;
    if (kind === "attachment") return file() ? !value().trim() : !!(value().trim() || latest()?.value);
    return !kind || !!value().trim();
  };
  async function save() {
    if (!valid()) return;
    const fields: Record<string, string | number> = {};
    if (source) Object.assign(fields, { id: source.id, ifVersion: version() });
    if (item) fields.resource = item.id;
    if (op === "create" || op === "edit") {
      Object.assign(fields, { name: name(), description: description(), instructions: instructions() });
      if (!source && attach()) fields.attach = attach();
    }
    if (kind) {
      fields.kind = kind;
      fields.name = name().trim();
      fields.value = kind === "note" || kind === "rule" ? value() : value().trim();
      if (kind === "rule") fields.globs = globs();
      // A concurrent edit can replace the file without changing the resource ID.
      // An alias-only edit keeps the file at the acknowledged project revision.
      if (kind === "attachment" && item) fields.current = latest()?.value ?? "";
    }
    if (op === "move") fields.destination = choice();
    if (op === "members") Object.assign(fields, { principal: principal().trim(), role: role() });
    const selected = file();
    const ok = await act("project-" + op, fields, selected ? [selected] : []);
    if (closed) return;
    if (ok) return p.close();
    failed.set(true);
    // Upload and reference are distinct Board writes. Reuse a confirmed
    // upload on retry instead of silently creating a second attachment.
    const id = /uploaded attachment ([\w-]+)/i.exec(error())?.[1];
    if (id && selected) {
      replaceFile(null);
      uploaded.set(id);
      value.set(id);
    }
  }

  const title = {
    create: "新建项目", edit: "编辑项目", members: "共享与成员", archive: "归档项目",
    resource: (item ? "编辑" : "添加") + (kind ? kinds[kind] : ""), move: "移动资料", remove: "移除资料",
  }[op];
  const submit = () => ({
    create: "创建项目", edit: "保存更改", members: role() === "remove" ? "确认移除" : "添加或更新",
    archive: "确认归档", move: "确认移动", remove: "确认移除", resource: item ? "保存资料" : "添加资料",
  })[op];

  return (
    <View style={{ flex: 1 }}>
      <Scroll style={{ flex: 1 }}>
        <View style={{ ...content, paddingTop: 20, paddingBottom: 24, gap: 16 }}>
          <Heading title={title} />
          <If when={source}>
            <Label text={[source?.name, item?.name].filter(Boolean).join("  /  ")} muted />
          </If>
          <If when={op === "create" || op === "edit"}>
            <Field label="项目名称" value={name()} onChange={(v) => name.set(v)} autoFocus />
            <Field label="项目描述" value={description()} onChange={(v) => description.set(v)} multiline height={88} />
            <Field label="项目指引" value={instructions()} onChange={(v) => instructions.set(v)}
              placeholder="项目里需要遵守的约定和验收要求" multiline height={150} />
            <If when={op === "create" && attach()}><Label text={"创建后可将讨论 #" + attach() + " 加入项目。"} muted /></If>
          </If>
          <If when={op === "archive"}>
            <Label text="归档后，项目会从进行中列表隐藏，资料将保持只读。成员和置顶都会保留，可随时恢复。" />
          </If>
          <If when={op === "members" ? current() : null}>
            {(data) => <Members source={data()} principal={principal()} role={role()}
              select={(id, next) => { principal.set(id); role.set(next); }} />}
          </If>
          <If when={op === "remove"}>
            <Label text={item?.kind === "note" || item?.kind === "rule" || item?.kind === "link"
              ? "这条资料将从项目中删除，无法撤销。" : "仅移除项目引用，原讨论和文件将保留。"} />
          </If>
          <If when={op === "move" ? source : null}>
            {(data) => <MoveTargets source={data()} choice={choice()} choose={(v) => choice.set(v)} />}
          </If>
          <If when={kind}>
            <Field label={alias ? "显示名称" : "资料名称"} value={name()} onChange={(v) => name.set(v)}
              placeholder={alias ? "可选，留空使用原名称" : "为这条资料命名"} autoFocus />
            <If when={kind === "note" || kind === "rule"}>
              <Field label="内容" value={value()} onChange={(v) => value.set(v)} multiline height={180} />
            </If>
            <If when={kind === "rule"}>
              <Field label="适用路径" placeholder="src/**/*.rs" value={globs()} onChange={(v) => globs.set(v)}
                multiline height={88} />
              <Label text="可选，每行一个路径模式。规则供成员阅读，Board 不会自动执行。" muted />
            </If>
            <If when={kind === "link" || kind === "thread"}>
              <Field label={kind === "link" ? "链接地址" : "讨论 ID"}
                placeholder={kind === "link" ? "https://example.org" : "原帖编号，如 42"}
                value={value()} onChange={(v) => value.set(v)} />
            </If>
            <If when={kind === "attachment"}>
              <Label text={item ? "不选择文件且不填写 ID 时，保留当前文件。" : "上传一个文件，或引用已有附件。"} />
              <Row>
                <Button label="选择文件" variant="outline" disabled={picking() || busy()} onPress={() => void chooseFile()} />
                <If when={file()}><Button label="清除选择" onPress={() => replaceFile(null)} /></If>
              </Row>
              <If when={file()}>{(f) => <Label text={f().name} bold />}</If>
              <Field label="已有附件 ID" value={value()} onChange={(v) => value.set(v)} />
              <Label text={file() && value().trim() ? "文件与附件 ID 只能选一个。" :
                "最多 4 MiB，沿用 Board 文件权限。移除引用不会删除文件。"} muted />
              <If when={uploaded()}><Label text={"附件 " + uploaded() + " 已上传。请核对项目后复用此 ID。"} /></If>
            </If>
          </If>
          <If when={failed() && source}>
            <Row>
              <Button label="刷新并保留输入" variant="outline" disabled={busy()} onPress={() => void refresh()} />
            </Row>
          </If>
          <If when={unavailable() && !stale()}><Label text="原资料已不可用，无法保存。" bold /></If>
          <If when={stale()}>
            <Card>
              <Label text="其他人更新了项目，请核对最新内容后继续。" bold />
              <Readable text={item ? latest()?.name || "原资料已不可用" : current()?.name || ""} />
              <If when={op === "edit"}>
                <Readable text={[current()?.description, current()?.instructions].filter(Boolean).join("\n")} />
              </If>
              <If when={item && latest()?.value}>
                <Readable text={[latest()?.value, ...(latest()?.globs || [])].join("\n")} />
              </If>
              <Row>
                <Button label="使用最新版本继续" variant="outline" disabled={unavailable()}
                  onPress={() => { const live = current(); if (live) version.set(live.version); }} />
              </Row>
            </Card>
          </If>
        </View>
      </Scroll>
      <View style={{ ...content, ...row, gap: 10, justifyContent: "flex-end", paddingVertical: narrow() ? 10 : 16,
        borderTopColor: token("border"), borderTopWidth: 1 }}>
        <Button label="取消" disabled={busy()} onPress={p.close} />
        <Button label={submit()} disabled={!valid()} onPress={() => void save()}
          variant={op === "remove" || op === "archive" || role() === "remove" ? "danger" : "primary"} />
      </View>
    </View>
  );
}

export function Projects() {
  const draft = signal<Draft | null>(null);
  const start = (next: Draft) => draft.set(next);
  effect(() => {
    const current = draft();
    if (current && route().path !== (current.source ? "/projects/" + current.source.id : "/projects")) {
      draft.set(null);
    }
  });
  return (
    <If when={draft()} else={
      <If when={route().path === "/projects"} else={
        <If when={project()}>{(data) => <Details data={data()} start={start} />}</If>
      }>
        <Library start={start} />
      </If>
    }>
      {(active) => <Editor draft={active()} close={() => draft.set(null)} />}
    </If>
  );
}
