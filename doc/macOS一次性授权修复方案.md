# macOS「一次授权」修复方案（方案 + 审查）

分支：`feat/macos-helper-one-time-auth`（从 `pro` 切出）

## 1. 根因

`4bf18b1` 的方向是对的：用一次系统授权拉起常驻 root helper，后续内核启停都走本地 Unix socket。但实际没有生效，「每次启动内核弹密码框」有两个互相叠加的根因：

### 根因 A：helper 根本活不下来（主要）

`src-tauri/src/macos_helper.rs:117-126`：

```applescript
do shell script "/usr/bin/nohup <exe> --macos-helper <socket> <uid> <core> >/dev/null 2>&1 &" with administrator privileges
```

`do shell script ... with administrator privileges` 运行在 Authorization Services 的临时上下文里。该上下文结束时，macOS 会回收同一 session/进程组中的后台子进程；`nohup` 只忽略 SIGHUP，**不会创建新 session**，所以 helper 在授权完成后很快被回收。外部实测也印证了这一点（osascript 管理上下文退出会清理后台进程，`nohup` 无效，`setsid` 有效）。

结果：`is_alive()` 每次都失败 → 每次 `start_core` / `stop_core` 都重新走 osascript → **每次都弹密码框**。AppleScript 对完全相同的脚本文本有约 5 分钟凭据缓存，短时间连续测试可能碰巧不弹，容易误判为已修好。

### 根因 B：并发调用没有去重

`ensure_helper`（`macos_helper.rs:107-145`）的 `is_alive → osascript → wait` 全程没有锁；Tauri command 可并发调用；前端 `views/index/index.vue:853` 的防重入只对 Windows 生效，macOS 下自动启动与手动点击可并发进入 `runEasyTierCore`。多个调用同时看到 `is_alive=false` 就会各自弹一次授权框。

### 根因 C：helper 静默死亡无人知晓

`serve()`（`macos_helper.rs:194-220`）在删除陈旧 socket、bind、chmod/chown 任一步失败时直接返回 Err；`run_macos_helper`（`:183-192`）只 `eprintln!`，而 helper 的 stdout/stderr 已被重定向到 `/dev/null`。此后每次操作都重新授权，且用户和开发者都看不到原因。前端又把错误吞掉（`shellUtil.ts:313-317` 统一返回 403，`:511-514` 返回 false），用户反复点击进一步放大 A/B。

## 2. 附带的确定性缺陷

1. `expected_core` 在 helper 启动时写死（`ensure_managed_core`，`macos_helper.rs:147-151`）。内核升级替换 `resource/current` 后，`start_core_as_root` 的路径校验必然失败（`lib.rs:349-359` 的 rename 使旧路径不再存在）。
2. `serve()` 无条件 `remove_file(existing socket)`（`macos_helper.rs:199-202`），不判断该 socket 是否属于活着的 helper。并发首启时第二个 helper 会删掉第一个的 socket，第一个变成不可达的僵尸。
3. socket 路径无协议版本标识（`macos_helper.rs:62-64`）。升级后残留的旧 helper 会被误认为可用，随后协议/路径不匹配而失败。
4. `uid == 0` 时 `run_macos_helper` 直接 return（`macos_helper.rs:185-188`），App 以 root 运行时每次授权后必然 5s 超时，反复弹框。
5. 单线程 `handle`（`macos_helper.rs:213-218`）：一个只连接不发请求的客户端最多阻塞 2s，这期间 `is_alive` 的 ping 可能误判 helper 死亡。
6. `stop_core_as_root` 用 `ps -p <pid> -o command=` 校验（`macos_helper.rs:315-325`），非 tty 下可能被按 80 列截断。当前机器实测未截断，但改用 `-ww` 是零成本加固。
7. 握手窗口 5s（`macos_helper.rs:138-144`）偏短；失败时无任何诊断信息。

## 3. 方案

### 方案 A（推荐）：保留 helper 架构，修正脱离方式 + 并发 + 健壮性

1. **Rust 内真正 detach，去掉 `nohup`/`&`**
   - 新增 `--macos-helper-spawn <socket> <uid> <data_dir>` 入口，在 `main.rs` 最前面处理（此时 Tauri 尚未初始化，单线程）。
   - spawn 入口先构造好 exec 参数，再 `fork()`；子进程 `setsid()` 创建新 session、把 stdio 重定向到日志文件、`execv` 自身为 `--macos-helper ...`；父进程立即退出。
   - AppleScript 改为**同步**执行 `<exe> --macos-helper-spawn ...`，脚本文本固定，不再 `nohup`/`&`。父进程快速退出，`do shell script` 立即返回；子进程已在新 session，不会被授权上下文回收。

2. **`ensure_helper` 加 single-flight 锁**
   - 模块级 `Mutex`，锁住 `is_alive → osascript → wait` 全过程（含用户名义下的授权弹窗），保证一批并发调用最多弹一次。
   - 前端把 `startAction` 的防重入改为所有平台生效（`index.vue:853`），减少无意义并发。

3. **helper 参数改为传 `data_dir`，不再写死内核路径**
   - helper 保存规范化后的 data_dir，每次 start/stop 时重新计算并 canonicalize `resource/current/easytier-core`，支持内核升级后直接可用。

4. **socket 路径加版本**：`/private/var/run/easytier-manager-pro-v2-<uid>.sock`，避免复用旧协议/旧版本 helper。

5. **`serve()` 竞态保护**：bind 前先尝试连接；已有存活 helper 则直接退出，不删除别人的 socket；只有连接失败（陈旧文件）才 unlink。

6. **helper 每连接一个线程**：避免慢客户端阻塞 ping 导致误判死亡。

7. **可观测性**：helper 日志写到 `<data_dir>/logs/macos-helper.log`（root 创建、chmod 0644 并 chown 给当前用户）；`ensure_helper` 超时把日志尾部带进错误信息。前端展示真实错误（不再静默吞掉）。

8. **其余加固**：`stop_core_as_root` 用 `ps -ww`；允许 `uid == 0`；握手窗口延长到 10s。

### 方案 B（可选增强）：launchd LaunchDaemon

一次授权写入 `/Library/LaunchDaemons/easytier-manager-pro.helper.plist` 并 `launchctl bootstrap system`，配置 `RunAtLoad` + `KeepAlive`。真正做到「一次授权、永久有效」，跨 App 重启与系统重启，崩溃自动拉起。

代价：写入 `/Library`、需要卸载/升级逻辑、ad-hoc 签名兼容性需真机验证。**先落地 A；如果用户要的是「跨重启也只授权一次」，再追加 B。**

## 4. 审查（对方案 A 的自审）

| 风险 | 结论 |
| --- | --- |
| `fork()` 在多线程进程不安全 | spawn 入口位于 `main()` 最前面，Tauri 未初始化、进程单线程；exec 参数在 fork 前构造，fork 后只调用 `setsid`/`open`/`dup2`/`execv` 等 async-signal-safe 调用。 |
| `setsid()` 失败 | 子进程 pid != 父进程 pgid，正常必然成功；仍检查返回值，失败时回退直接 exec（不比现状差）。 |
| `do shell script` 仍等待 | 父进程 fork 后立即退出；子进程 stdio 已指向日志文件，不持有 osascript 的管道。 |
| 新 session 是否真不被回收 | 外部实测与生产代码注释均印证：`setsid` 可存活，`nohup` 不可。仍需真机最终确认。 |
| 并发弹框 | single-flight 锁 + 前端防重入，双保险。 |
| 内核升级 | 改为按 data_dir 实时计算 core 路径，已覆盖。 |
| socket 竞态 | serve 先连接探测；旧协议 socket 用 v2 路径隔离。 |
| 安全性 | socket 仍 0600 且属当前用户；helper 仍只执行受管内核；所有路径经 AppleScript argv + `quoted form` 传递，无注入面。 |
| 跨系统重启 | 方案 A 仍需重启后授权一次（与 `4bf18b1` 文档一致）。要「永久一次」需方案 B。 |

## 5. 验证计划

1. `cargo check` / `cargo clippy`（macOS target）、`pnpm ts:check` 通过。
2. 本地非提权验证：直接运行 `--macos-helper` 和 `--macos-helper-spawn`，用脚本模拟 ping/start/stop，确认 socket 通信、日志、detach 行为（spawn 父进程立即退出、子进程存活）。
3. 真机验证（需用户配合）：启动内核弹一次框 → 停止 → 再启动，确认不再弹框；内核升级后启动仍正常；`ps -ww` 停止校验通过；日志中无 helper 退出记录。
