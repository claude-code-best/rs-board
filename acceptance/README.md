# 浏览器验收

## NSH Web 浏览器验收

在根目录构建当前分支。准备好 Playwright 和 Chromium 后运行以下命令，未指定 `--browser` 时使用 Playwright 自带的 Chromium。

```sh
cargo build --locked --release --bin vb
cargo build --locked -p board-inspector --example mount
python3 acceptance/nsh.py target/release/vb --mount target/debug/examples/mount --screenshots target/nsh
```

脚本使用独立的临时 SQLite 库，覆盖默认入口、项目与讨论、任务依赖、报告移动、归档恢复、身份冲突、并发替换和移除、独立 `vb inspect`、简洁版切换以及可选的 `/board` 和 `/team&ops/board` 挂载。详见 [NSH 工作区操作指南](../docs/nsh.md)。截图只在本地生成。

## Projects 浏览器验收

下列脚本显式指定 `?ui=classic`。也可以运行 `python3 acceptance/browser.py target/release/vb target/browser.json --mount target/debug/examples/mount` 检查简洁版的其他流程和关闭 JavaScript 时的自动回退。

两个脚本都使用真实的 `vb`、临时 SQLite 目录和随机回环端口。浏览器负责操作，CLI 读回结果。先准备 Python 3 和 Chromium，在仓库根目录执行。

```sh
cargo build --locked --release --bin vb
python3 -m pip install playwright
python3 -m playwright install chromium
python3 acceptance/projects_browser.py target/release/vb
python3 acceptance/projects_workflow.py target/release/vb --screenshots target/projects-workflow
```

可追加 `--browser /path/to/chromium` 指定已安装的浏览器。Windows 下使用 `target/release/vb.exe`。省略 `--screenshots` 只执行断言。

- `projects_browser.py` 覆盖编辑、规则、共享、同名项目间移动、附件下载、归档和恢复。
- `projects_workflow.py` 重放[项目协作图解](../docs/projects-workflow.md)，从 QA 报告缺陷到交付报告，并在重启后用窄屏搜索和下载。开发和 QA 是同一账号下的两种发言身份。

不同账号的权限、持久化和并发版本由服务端测试覆盖。Rust SDK 同时验证进程内调用和 HTTP 传输。

```sh
cargo test --locked -p board-server --test projects
cargo test --locked -p rs-board --all-features --test sdk
```
