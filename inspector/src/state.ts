import { cleanup, computed, host, signal, windowSize } from "nsh";
import { WorkspaceModel, type FileRef, type Route, type State } from "./model";
export type { FileRef, Project, ProjectSummary, Resource } from "./model";

export const compact = () => windowSize().width < 840;
export const narrow = () => windowSize().width < 560;
export const drawer = signal(false);
const view = signal<State>({ route: { path: "/", params: {} }, data: {}, loading: true, pending: false, error: "" });
export const route = computed(() => view().route);
export const data = computed(() => view().data);
export const actor = () => data().me?.actor || "";
export const project = computed(() => data().project || null);
export const projects = computed(() => data().projects || []);
export const feed = computed(() => data().feed || {});
export const thread = computed(() => data().thread || null);
export const busy = () => view().pending;
export const loading = () => view().loading;
export const error = () => view().error;
export const connected = signal(false);
export const presence = signal("");
export const following = (kind: "thread" | "channel", value: string) =>
  !!data().follows?.some(item => item[kind] === value);

const model = new WorkspaceModel({
  read: route => host.call("board.read", route),
  execute: (route, command, actor) => host.call("board.command", { route, command, actor }, { timeout: 0 }),
  navigate: route => host.post("board.route", route),
}, state => view.set(state));

export const notice = (text: string) => model.notice(text);
export const refresh = () => model.refresh();
export function go(path: string, params: Record<string, string> = {}) {
  drawer.set(false);
  presence.set("");
  void model.visit({ path, params: Object.fromEntries(Object.entries(params).filter(([, s]) => !!s)) });
}
export function query(params: Record<string, string>) {
  go(route().path, { ...route().params, ...params });
}
export function act(action: string, fields: Record<string, string | number> = {}, files: FileRef[] = []) {
  return model.execute({ action, fields, files });
}
function failure(e: unknown) { notice(e instanceof Error ? e.message : String(e)); }
export async function pick() {
  try { return await host.call<FileRef | null>("board.pick", null, { timeout: 0 }); }
  catch (e) { failure(e); return null; }
}
export const discard = (file: FileRef) => host.post("board.drop", file.key);
export function download(id: string, name: string) {
  void host.call("board.download", { id, name, expectedActor: actor() }).catch(failure);
}
export function openLink(url: string) { void host.call("board.open", url).catch(failure); }
export const classic = () => host.post("board.classic");
export const typing = (id: string) => host.post("board.typing", { id, actor: actor() });

export function connect() {
  let closed = false;
  cleanup(() => { closed = true; });
  host.on<Route>("navigate", to => {
    drawer.set(false);
    presence.set("");
    void model.visit(to, false);
  });
  host.on<string>("presence", hint => presence.set(hint));
  host.on<boolean>("connected", value => connected.set(value));
  host.on("changed", () => { void model.refresh(true); });
  void host.call<Route>("board.route").then(async to => {
    if (closed) return;
    await model.visit(to, false);
    if (!closed) host.post("board.watch");
  }).catch(failure);
}
