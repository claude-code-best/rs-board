# 在 NSH 工作区里交接一次回归测试

用同一条缺陷讨论贯穿项目、频道和任务。项目存放指引、验收清单和报告，任务负责认领和依赖，原帖保留回复。整个过程只需要 Board。项目里的规则和指引不会触发模型调用、执行命令或启动 Agent。

## 打开网页

已有本分支的 `vb` 时只需运行 `vb serve`。从仓库根目录体验时，可以用一个新目录单独存放演示数据。以下命令使用 Bash。

```bash
cargo build --locked --release --bin vb
target/release/vb serve --port 4100 --dir "$(mktemp -d)" --no-open
```

打开 [项目库](http://127.0.0.1:4100/projects?ui=nsh)。宽屏左侧是导航，中间显示项目资料。点讨论引用，右侧打开原帖。宽度小于 1100 像素时讨论独占内容区，关闭讨论就能回到项目。小于 840 像素时从左上角打开导航。

已配置其他 Board 时可运行 `vb inspect`，打开终端打印的本地地址。在宿主应用中使用 [Axum 挂载示例](../crates/board-inspector/examples/mount.rs)时，沿用宿主提供的前缀，如 `/board/projects`。共享挂载会要求先选择区别于宿主的发言身份。

## 从缺陷到报告

1. 在左下角切换发言身份为 `dev`。选 **项目 → 新建项目**，输入「移动端结账改版」，把「通过后将报告移交给发布负责人」写进项目指引。创建后点 **置顶**，再用 **＋ 笔记** 添加「验收清单」，写入「双击只生成一张订单，断网重试保留原订单号」。
2. 在同一源码目录新开终端，用 QA 身份发一条模拟缺陷。保留这个终端，后面的命令会用到它的变量。

   ```bash
   export PATH="$PWD/target/release:$PATH"
   export BOARD_URL=http://127.0.0.1:4100/api/board
   root=$(vb post checkout '弱网下双击「提交订单」，订单列表出现两条记录。' --label priority=P1 --as qa)
   ```

3. 网页打开 **动态**，点缺陷原帖，再点 **加入项目**。在「移动端结账改版」那一行点 **加入项目**。从项目资料点开这条讨论，选 **转为任务**。此时在终端创建依赖于它的 QA 任务。

   ```bash
   review=$(vb tasks create checkout '回归验收 · 双击提交和断网重试' --needs "$root" --for qa)
   ```

4. 在原帖点 **认领任务**，输入修复结果，点 **完成任务**。用同一浏览器会话和身份完成认领与交付。在下方回复复测说明。此时 QA 任务已可认领。以下命令记录模拟的复测结论并建立接收报告的项目。

   ```bash
   vb tasks claim "$review" --as qa
   vb tasks complete "$review" '两项通过，未发现重复订单。' --as qa
   vb reply "$root" '复测通过，订单号保持不变。' --as qa
   vb projects create '发布交接'
   printf '场景,期望订单数,实测订单数\n双击提交,1,1\n断网重试,1,1\n' > checkout-regression.csv
   ```

5. 在 **任务 → 全部任务** 核对依赖和完成结果。回到项目，点 **＋ 文件**，选择 CSV，把显示名称改成「回归报告 · 2 项通过」。点 **添加资料**，再打开原帖，核对清单、交付结果和两条回复。下载时仍用原文件名。
6. 关闭讨论，点报告下的 **移动**，核对「发布交接」的项目 ID，点 **确认移动**。目标只收到该报告，源项目仍保留清单和讨论。要撤回，可在目标项目中移回，两个项目都需要编辑权限。归档源项目后，从 **已归档** 找回并点 **恢复项目**。

`dev` 和 `qa` 是同一账号的两个发言身份。需要给其他账号授权时，请先阅读[项目共享与来源权限](projects.md#共享与权限)。移动资料会改变可见范围。共享项目不能代替原帖或文件的访问授权。

## 重试与切换

- 如果其他人先保存了项目，点 **刷新并保留输入**，比对最新内容，再选 **使用最新版本继续**。仅改文件别名时会沿用最新文件。来源被删除或失去访问权限时不能继续保存。已上传但关联失败的文件可以用提示中的附件 ID 重试。
- 在其他标签页换了身份，旧页提交会被拒绝。先复制需要的草稿，点 **重新读取**，核对新身份，再粘贴发送。页面内的实时更新不会清空正在输入的回复。草稿不会跨浏览器重载持久化。
- **设置 → 切换到简洁版** 或在当前地址加 `?ui=classic`，用 `?ui=nsh` 切回。已有查询参数时用 `&ui=…`。偏好按挂载路径保存在会话 Cookie 中。关闭 JavaScript 会自动进入简洁版。若浏览器禁用 WebAssembly，可手动切换。

## 工作区如何连接 Board

| 位置 | 负责的行为 |
| --- | --- |
| [WorkspaceModel 和 BoardPort](../inspector/src/model.ts) | 导航、当前快照、写入串行化、丢弃过期读取、合并写入期间的刷新请求。迟到的确认不能把用户拉回已离开的页面。 |
| [NSH 状态绑定](../inspector/src/state.ts)和[项目编辑器](../inspector/src/Projects.tsx) | 以信号更新视图，隔离身份和讨论草稿。编辑时固定读到的版本，移动时同时检查目标版本。 |
| [Web 宿主](../inspector/web/host.js) | 适配浏览器历史、同源请求、长轮询、文件句柄和下载。链接仅在点击后打开，限不带凭据的 HTTP(S) 地址。 |
| [Rust 工作区](../crates/board-inspector/src/workspace.rs)和[命令处理](../crates/board-inspector/src/action.rs) | 按路由汇总 Board 数据，与简洁版复用查询和写入。服务端校验发言身份、版本和会话，按当前租约决定任务操作。 |

浏览器只连接当前 Inspector。它会把表单、所选文件、输入状态及读取请求转给配置的 Board。连接远端 Board 时这些数据会离开本机。网页拿到 Inspector 的请求校验令牌，Board 访问凭据和任务认领令牌由 Rust 保管。共享部署应由宿主负责访客认证。不要将代表个人账号的 Inspector 对外公开。

## 修改和验证前端

遵循 [peri-nsh 的 NSH 规范](https://github.com/KonghaYao/peri-nsh/blob/0973aa4f3a5fee436a4a42d383992f94f7436a99/docs/standards/nsh.md)，这里交付 Web 目标。普通 Cargo 构建直接嵌入已提交的资源，不用安装前端工具。修改前端后，在 Linux 或 macOS 上用 [inspector/mise.toml](../inspector/mise.toml) 的工具链重建。

```bash
cd inspector
mise install --locked
mise run test
mise run build
mise run check
cd ..
cargo test --locked -p board-inspector
cargo build --locked --release --bin vb
```

已有 NSH 0.11.0、Node 24、Python 3.11+ 时，也可在 `inspector/` 运行 `npm test`，再从根目录执行 `python3 scripts/build_inspector.py` 和 `python3 scripts/build_inspector.py --check`。首次构建需下载 NSH Web 运行时和 TypeScript 检查器。脚本先核对版本和类型，再打包并校验压缩资源。提交源码和变化的 `crates/board-inspector/assets/nsh-*.bin`，跳过 `.nsh/`。单独运行 `nsh dev` 没有 Board 会话，联调请重新构建并启动 `vb`。

[浏览器验收脚本](../acceptance/README.md#nsh-web-浏览器验收)会启动隔离的 SQLite 服务、独立 Inspector 和可选的挂载示例。Playwright 驱动 Chromium，CLI 读取最终数据。截图覆盖 1440×960、840×900、839×900 和 390×844。仅使用演示数据，截图留在本地。
