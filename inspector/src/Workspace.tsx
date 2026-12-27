import { Canvas, Path2D, Scroll, Text, View, effect, keymap, signal, token, untracked, windowSize } from "nsh";
import { Button as Press } from "nsh/base";
import { Feed, Thread } from "./Feed";
import { Projects } from "./Projects";
import { Profile, Settings } from "./Settings";
import { Button, Field, Label, Row, hover, row } from "./ui";
import { act, busy, compact, connect, connected, data, drawer, error, go, loading, narrow, notice, query, refresh, route } from "./state";

const icons = {
  inbox: "M3 13L6 5H18L21 13V19H3Z M3 13H8L10 16H14L16 13H21",
  activity: "M2 12H7L10 4L14 20L17 12H22",
  tasks: "M3 6L5 8L9 4 M12 6H21 M3 13L5 15L9 11 M12 13H21 M4 20H21",
  projects: "M3 6H10L12 8H21V19H3Z M3 10H21",
  settings: "M3 7H8 M12 7H21 M3 17H13 M17 17H21 M8 5H12V9H8Z M13 15H17V19H13Z",
  channel: "M10 4L6 20 M18 4L14 20 M4 9H21 M3 15H20",
  menu: "M4 6H20 M4 12H20 M4 18H20",
  add: "M5 12H19 M12 5V19",
  close: "M6 6L18 18 M6 18L18 6",
  refresh: "M20 10A8 8 0 1 0 19 16 M20 4V10H14",
};
type IconKey = keyof typeof icons;
function Icon(p: { name: IconKey }) {
  return <Canvas style={{ width: 20, height: 20, pointerEvents: "none" }}
    draw={c => {
      c.scale(20 / 24, 20 / 24);
      c.strokeStyle = token("foreground"); c.lineWidth = 1.8;
      c.lineCap = "round"; c.lineJoin = "round";
      c.stroke(new Path2D(icons[p.name]));
    }} />;
}

const links = [
  { path: "/", title: "收件箱", icon: "inbox" },
  { path: "/activity", title: "动态", icon: "activity" },
  { path: "/tasks", title: "任务", icon: "tasks" },
  { path: "/projects", title: "项目", icon: "projects" },
] as const;
const profile = signal(false), collapsed = signal(false);
const isProject = () => route().path === "/projects" || route().path.startsWith("/projects/");
const settings = () => route().path.startsWith("/settings");
const subject = () => route().path.startsWith("/c/") ? route().path.slice(3) : "";
const active = () => isProject() ? "/projects" : settings() ? "/settings/access"
  : route().path === "/inbox" ? "/" : route().path;
const title = () => profile() ? "发言身份" : subject() ? "#" + subject() : settings() ? "设置"
  : links.find(item => item.path === active())?.title || "Board";
const fullThread = () => !!route().params.thread && windowSize().width < 1100;

function Tool(p: { name: IconKey; label: string; onPress: () => void }) {
  return (
    <Press class={hover} accessibilityLabel={p.label} onPress={p.onPress}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 10 }}>
      <Icon name={p.name} />
    </Press>
  );
}

function Link(p: { path: string; title: string; icon: IconKey; badge?: string }) {
  const current = () => active() === p.path && !profile();
  return (
    <Press class={hover} accessibilityLabel={p.title} selected={current()}
      onPress={() => { profile.set(false); go(p.path); }}
      style={{ ...row, gap: 12, height: 44, paddingHorizontal: 12, borderRadius: 10,
        ...(current() ? { backgroundColor: token("accent") } : {}) }}>
      <Icon name={p.icon} />
      <Text style={{ flex: 1, numberOfLines: 1, fontSize: 15, fontWeight: current() ? 600 : 400,
        color: token("foreground") }}>{p.title}</Text>
      <If when={p.badge}><Label text={p.badge || ""} bold size={13} /></If>
    </Press>
  );
}

function Sidebar() {
  const search = signal(""), channel = signal(""), creating = signal(false);
  const find = () => { profile.set(false); go("/activity", { text: search().trim() }); };
  async function create() {
    if (channel().trim() && await act("channel", { channel: channel().trim() })) {
      creating.set(false); channel.set(""); drawer.set(false); profile.set(false);
    }
  }
  return (
    <View style={{ backgroundColor: token("muted"), width: compact() ? Math.min(windowSize().width - 42, 312) : 246,
      height: "100%", paddingHorizontal: 12, borderRightColor: token("border"), borderRightWidth: 1 }}>
      <View style={{ ...row, height: 66, paddingLeft: 12, justifyContent: "space-between" }}>
        <Text style={{ fontSize: 22, color: token("foreground"), fontWeight: 750 }}>Board</Text>
        <Tool name={compact() ? "close" : "menu"} label={compact() ? "关闭导航" : "折叠导航"}
          onPress={() => compact() ? drawer.set(false) : collapsed.set(true)} />
      </View>
      <Field label="搜索消息" hideLabel placeholder="搜索消息…" value={search()} onChange={v => search.set(v)} onSubmit={find} />
      <Scroll style={{ flex: 1 }}>
        <View style={{ gap: 3, paddingTop: 15, paddingBottom: 16 }}>
          <Each of={links}>{item =>
            <Link path={item().path} title={item().title} icon={item().icon}
              badge={item().path === "/" && data().unread ? String(data().unread) : ""} />}
          </Each>
          <View style={{ ...row, justifyContent: "space-between", paddingLeft: 12, marginTop: 18 }}>
            <Label text="频道" size={13} muted bold />
            <Tool name={creating() ? "close" : "add"} label={creating() ? "取消新建" : "新建频道"}
              onPress={() => creating.set(!creating())} />
          </View>
          <If when={creating()}>
            <Field label="频道名称" placeholder="名称或路径" autoFocus value={channel()}
              onChange={v => channel.set(v)} onSubmit={() => void create()} />
            <Button label="创建频道" variant="primary" disabled={busy() || !channel().trim()} onPress={() => void create()} />
          </If>
          <Each of={data().channels || []} key={c => c.path}>{c =>
            <Link icon="channel" title={c().path} path={"/c/" + c().path}
              badge={data().unreadChannels?.includes(c().path) ? "●" : ""} />}
          </Each>
        </View>
      </Scroll>
      <View style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: token("border") }}>
        <Link icon="settings" title="设置" path="/settings/access" />
        <Press accessibilityLabel="切换身份" class={hover} onPress={() => { profile.set(true); drawer.set(false); }}
          style={{ ...row, paddingHorizontal: 12, gap: 10, height: 52, borderRadius: 10 }}>
          <View style={{ width: 30, height: 30, alignItems: "center", justifyContent: "center",
            backgroundColor: token("accent"), borderRadius: 15 }}>
            <Label text={(data().me?.profile || data().me?.handle || "B").slice(0, 1).toUpperCase()} bold size={14} />
          </View>
          <Text style={{ flex: 1, fontSize: 14, numberOfLines: 1, color: token("foreground") }}>
            {data().me?.handle || data().me?.profile || "本地身份"}
          </Text>
        </Press>
      </View>
    </View>
  );
}

const closeThread = () => query({ thread: "", message: "", after: "" });

function Top(p: { thread?: boolean }) {
  return (
    <View style={{ ...row, height: 58, gap: 6, paddingHorizontal: 12,
      borderBottomWidth: 1, borderBottomColor: token("border") }}>
      <If when={(compact() || collapsed()) && (!p.thread || fullThread())}>
        <Tool name="menu" label="打开导航" onPress={() => compact() ? drawer.set(true) : collapsed.set(false)} />
      </If>
      <Text style={{ flex: 1, marginLeft: 8, fontSize: 17, fontWeight: 600, color: token("foreground"), numberOfLines: 1 }}>
        {p.thread ? "讨论  #" + route().params.thread : title()}
      </Text>
      <If when={!narrow() && (loading() || busy())}>
        <Label muted size={13} text={busy() ? "正在保存…" : "正在加载…"} />
      </If>
      <If when={!narrow() && !loading() && !busy() && (p.thread || (!isProject() && !settings() && !route().params.thread))}>
        <Label size={12} muted text={connected() ? "● 实时" : "连接中…"} />
      </If>
      <Tool name="refresh" label={p.thread ? "刷新讨论" : "刷新"} onPress={() => void refresh()} />
      <If when={p.thread}><Tool name="close" label="关闭讨论" onPress={closeThread} /></If>
    </View>
  );
}

export function Workspace() {
  untracked(connect);
  effect(() => { if (!compact()) drawer.set(false); });
  keymap.bind("escape", () => {
    if (drawer()) drawer.set(false);
    else if (profile()) profile.set(false);
    else if (route().params.thread) closeThread();
  }, { when: "always" });
  return (
    <View style={{ flex: 1, backgroundColor: token("background") }}>
      <View accessibilityElementsHidden={drawer()} style={{ flex: 1, ...row }}>
        <If when={!data().needsProfile && !compact() && !collapsed()}><Sidebar /></If>
        <View style={{ flex: 1, height: "100%" }}>
          <If when={error() || data().failure}>
            <View style={{ padding: 12, backgroundColor: token("muted") }}>
              <Row>
                <Text style={{ color: token("destructive"), flexShrink: 1, userSelect: "text" }}>{error() || data().failure}</Text>
                <Button label="重新读取" small onPress={() => void refresh()} />
                <If when={error()}><Button label="关闭提示" small onPress={() => notice("")} /></If>
              </Row>
            </View>
          </If>
          <Each of={[data().me?.actor || ""]}>{() =>
          <If when={data().needsProfile || profile()} else={
            <View style={{ ...row, flex: 1 }}>
              <View accessibilityElementsHidden={fullThread()}
                style={{ flex: 1, height: "100%", flexDirection: "column", display: fullThread() ? "none" : "flex" }}>
                <Top />
                <If when={isProject()} else={
                  <If when={settings()} else={<Feed />}><Settings /></If>
                }><Projects /></If>
              </View>
              <If when={route().params.thread}>
                <View style={{ height: "100%", width: fullThread() ? "100%" : "39%",
                  borderLeftWidth: 1, borderLeftColor: token("border") }}>
                  <Top thread />
                  <If when={data().threadFailure}><Label text={data().threadFailure || ""} /></If>
                  <Thread />
                </View>
              </If>
            </View>
          }>
            <Scroll style={{ flex: 1 }}>
              <Profile close={data().needsProfile ? undefined : () => profile.set(false)} />
            </Scroll>
          </If>}
          </Each>
        </View>
      </View>
      <If when={compact() && drawer()}>
        <View style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }}>
          <Press accessibilityLabel="收起导航" onPress={() => drawer.set(false)}
            style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundColor: token("overlay") }} />
          <Sidebar />
        </View>
      </If>
    </View>
  );
}
