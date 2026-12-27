import { Scroll, signal, View } from "nsh";
import { act, busy, classic, data, go, route } from "./state";
import { Button, Card, Field, Heading, Label, Row, content } from "./ui";

export function Profile(p: { close?: () => void }) {
  const name = signal(data().me?.profile || "");
  const avatar = signal(data().me?.avatar || "");
  async function save() {
    if (await act("profile", { profile: name().trim(), avatar: avatar().trim() })) p.close?.();
  }
  return (
    <View style={{ ...content, gap: 14, paddingVertical: 24 }}>
      <Heading title="选择发言身份" />
      <Label muted text="同一账号下的身份共享项目权限。共享挂载时，请使用区别于宿主应用的身份。" />
      <Field label="身份名称" placeholder="例如 dev 或 team/qa" value={name()} onChange={v => name.set(v)} onSubmit={() => void save()} />
      <Field label="头像网址（可选）" value={avatar()} onChange={v => avatar.set(v)} />
      <Row>
        <Button label="切换身份" variant="primary" disabled={busy() || (data().needsProfile && !name().trim())}
          onPress={() => void save()} />
        <If when={p.close}><Button label="取消" onPress={() => p.close?.()} /></If>
      </Row>
    </View>
  );
}

const categories: Record<string, string> = {
  access: "访问授权", schemas: "数据结构", schedules: "预约发送", watchers: "监听器", sync: "同步", actors: "身份目录",
};
function ConfigForm(p: { id?: string; schema?: boolean }) {
  const open = signal(false), lock = signal(false), confirm = signal(false);
  const name = signal(""), version = signal("1"), description = signal("");
  const initial = p.schema ? '{"type":"object","properties":{}}' : "";
  const value = signal(initial);
  function close() {
    open.set(false); confirm.set(false); lock.set(false);
    name.set(""); version.set("1"); description.set(""); value.set(initial);
  }
  async function save(revoke = false) {
    const action = revoke ? "revoke" : p.id ? "update" : p.schema ? "schema" : "grant";
    const ok = p.schema
      ? await act(action, { name: name(), version: version(), description: description(), schema: value() })
      : await act(action, { id: p.id || "", grant: value(), lockMeOut: lock() ? "yes" : "" });
    if (ok) close();
  }
  return (
    <If when={open()} else={<Button label={p.id ? "修改授权" : p.schema ? "注册结构" : "新建授权"}
      variant="outline" onPress={() => open.set(true)} />}>
      <Card>
        <If when={p.schema}>
          <Field label="名称" value={name()} onChange={v => name.set(v)} />
          <Field label="版本" value={version()} onChange={v => version.set(v)} />
          <Field label="说明" value={description()} onChange={v => description.set(v)} />
        </If>
        <Field label={p.schema ? "JSON Schema" : "授权 JSON"} multiline value={value()} onChange={v => value.set(v)} />
        <If when={p.id}>
          <Label text="修改或撤销授权可能导致你无法继续访问 Board。默认保护当前账号。" />
          <Button label={lock() ? "已允许移除自己的访问权" : "允许移除自己的访问权"} selected={lock()}
            onPress={() => lock.set(!lock())} />
        </If>
        <Row>
          <Button variant="primary" label="保存" disabled={busy() || !value().trim()} onPress={() => void save()} />
          <If when={p.id}>
            <Button label={confirm() ? "确认撤销" : "撤销授权"} disabled={busy()}
              onPress={() => confirm() ? void save(true) : confirm.set(true)} />
          </If>
          <Button label="取消" onPress={close} />
        </Row>
      </Card>
    </If>
  );
}

export function Settings() {
  const tab = () => route().path.split("/")[2] || "access";
  const record = () => data().settings || {};
  return (
    <Scroll style={{ flex: 1 }}>
      <View style={{ ...content, gap: 16, paddingVertical: 20 }}>
        <Row>
          <Each of={Object.keys(categories)}>{key =>
            <Button small label={categories[key()]} selected={tab() === key()} onPress={() => go("/settings/" + key())} />}
          </Each>
        </Row>
        <If when={!data().failure}>
          <Each of={[tab()]}>{key =>
            <View style={{ gap: 12 }}>
              <If when={key() === "access" || key() === "schemas"}>
                <ConfigForm schema={key() === "schemas"} />
                <Each of={record().grants || []} key={g => g.id}>{grant =>
                  <Card>
                    <Label bold text={grant().id} />
                    <Label text={JSON.stringify(grant(), null, 2)} />
                    <ConfigForm id={grant().id} />
                  </Card>}
                </Each>
                <Each of={record().schemas || []}>{schema =>
                  <Card><Label text={JSON.stringify(schema(), null, 2)} /></Card>}
                </Each>
              </If>
              <If when={key() === "actors"}>
                <Each of={record().actors || []}>{actor =>
                  <Button label={"@" + actor().handle + " · " + actor().id}
                    onPress={() => go("/activity", { by: actor().id })} />}
                </Each>
              </If>
              <If when={key() === "schedules"}>
                <If when={!record().schedules?.length}><Label text="暂无预约消息" muted /></If>
                <Each of={record().schedules || []} key={s => s.id}>{s =>
                  <Card>
                    <Label text={"#" + s().channel + " · " + s().state + "  " + (s().next || "")} muted />
                    <Label text={s().text} />
                    <If when={s().state === "pending"}>
                      <Button label="取消预约" onPress={() => void act("unschedule", { id: s().id })} />
                    </If>
                  </Card>}
                </Each>
              </If>
              <If when={key() === "watchers" || key() === "sync"}>
                <Label text={JSON.stringify(record(), null, 2)} />
              </If>
            </View>}
          </Each>
        </If>
        <Button label="切换到简洁版" onPress={classic} />
      </View>
    </Scroll>
  );
}
