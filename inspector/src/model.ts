import type { FeedData, ThreadData } from "./Feed";

export interface Resource {
  id: string; kind: string; name: string; value: string;
  customName?: string; sourceName?: string; globs?: string[];
}
export interface ProjectSummary {
  id: string; name: string; description: string; owner: string; role: string;
  pinned: boolean; archived: boolean; version: number; resourceCount: number;
}
export interface Project extends ProjectSummary {
  instructions: string; members: Record<string, string>; resources: Resource[];
}
export type FileRef = { key: string; name: string; size: number };
export type Route = { path: string; params: Record<string, string> };
export type Command = { action: string; fields: Record<string, string | number>; files: FileRef[] };
export type Settings = {
  schedules?: {id: string; text: string; state: string; channel: string; next: string}[];
  actors?: { id: string; handle: string }[];
  schemas?: { name: string; version: number }[];
  grants?: { id: string }[];
};
export interface Snapshot {
  needsProfile?: boolean;
  me?: { actor: string; handle: string; profile?: string; avatar?: string };
  follows?: { thread?: string; channel?: string }[];
  channels?: { path: string }[];
  unread?: number;
  unreadChannels?: string[];
  project?: Project;
  projects?: ProjectSummary[];
  feed?: FeedData;
  thread?: ThreadData;
  settings?: Settings;
  failure?: string;
  threadFailure?: string;
  moveFailure?: string;
}

// Host operations translate platform details, not view state. One user action
// may update several panels. Publish the resulting snapshot in one transition.
export interface BoardPort {
  read(route: Route): Promise<Snapshot>;
  execute(route: Route, command: Command, actor: string): Promise<Route>;
  navigate(route: Route): void;
}
export type State = { route: Route; data: Snapshot; pending: boolean; loading: boolean; error: string };
const message = (e: unknown) => e instanceof Error ? e.message : String(e);

export class WorkspaceModel {
  private dirty = false;
  private generation = 0;
  private page = 0;
  private state: State = { route: { path: "/", params: {} }, data: {}, pending: false, loading: true, error: "" };
  private port: BoardPort;
  private publish: (state: State) => void;

  constructor(port: BoardPort, publish: (state: State) => void) {
    this.port = port;
    this.publish = publish;
  }

  private update(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.publish(this.state);
  }

  notice(error: string) { this.update({ error }); }

  async visit(to: Route, history = true) {
    ++this.page;
    if (history) this.port.navigate(to);
    // A change in the thread pane keeps the parent page and its editor alive.
    const same = to.path === this.state.route.path;
    const data = same ? { ...this.state.data } : {
      channels: this.state.data.channels, me: this.state.data.me, unread: this.state.data.unread,
    };
    if (this.state.route.params.thread !== to.params.thread) {
      delete data.thread;
      delete data.threadFailure;
    }
    this.update({ route: to, data, loading: true, error: "" });
    await this.refresh();
  }

  async refresh(silent = false) {
    if (silent && (this.state.pending || this.state.loading)) {
      this.dirty = true;
      return;
    }
    this.dirty = false;
    const request = ++this.generation;
    try {
      const data = await this.port.read(this.state.route);
      if (request !== this.generation) return;
      if (silent && data.me?.actor !== this.state.data.me?.actor) {
        this.notice("其他标签页已切换身份。请先保留草稿，再重新读取。");
        return;
      }
      this.update({ data, loading: false, ...(!silent ? { error: "" } : {}) });
    } catch (e) {
      if (request === this.generation) this.update({ loading: false, error: message(e) });
    } finally {
      if (request === this.generation) this.drain();
    }
  }

  private drain() {
    if (this.dirty && !this.state.pending && !this.state.loading) void this.refresh(true);
  }

  async execute(command: Command): Promise<boolean> {
    if (this.state.pending) return false;
    if (this.state.loading) {
      this.notice("正在加载，请稍后重试。");
      return false;
    }
    const page = this.page;
    const from = this.state.route;
    ++this.generation;
    this.update({ pending: true, error: "" });
    try {
      const next = await this.port.execute(from, command, this.state.data.me?.actor || "");
      // A late acknowledgement cannot take the user back to a page they left.
      if (page !== this.page || JSON.stringify(next) === JSON.stringify(from)) await this.refresh();
      else await this.visit(next);
      return true;
    } catch (e) {
      this.notice(message(e));
      return false;
    } finally {
      this.update({ pending: false });
      this.drain();
    }
  }
}
