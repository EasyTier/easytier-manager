# Changelog


## EasyTier 管理器 Pro v3.9.0
# 更新日志

本次更新主要围绕运行状态展示、Windows 服务管理体验以及 macOS 授权机制进行改进，进一步完善服务操作反馈与配置管理体验。同时修复了 macOS 内核启动、配置兼容性及部分界面显示问题，提升应用的稳定性与易用性。

## ✨ 功能增强

### 运行方式展示与服务操作体验

- 新增统一的运行方式说明浮层组件，并在相关页面复用，方便用户了解不同运行方式的区别。
- 优化运行方式徽章，采用带语义色标识的标签样式，并支持悬停查看详细说明。
- 工作台整合运行状态胶囊，统一展示运行状态、运行方式及相关操作状态。
- 补充服务启停过程中的进度反馈，并在不可操作时提供相应的禁用提示。
- 配置页面新增可折叠的 Windows 提示栏，减少提示信息对页面的占用。
- 优化 Windows 服务与实例启停操作，增加操作进度通知，提升操作过程的可感知性。
- 复用 Windows 进程扫描结果，避免重复扫描和不必要的状态校验。

### macOS 授权机制与稳定性

by @leyteris in [#55](https://github.com/EasyTier/easytier-manager/pull/55)

- 修复 macOS Root Helper 在系统授权上下文结束后无法正常驻留的问题，避免重复触发授权。
- 优化 Helper 启动与并发控制机制，减少同时执行多个启停操作时重复弹出授权窗口的情况。
- 优化本地 Unix Socket 管理，增加协议版本标识及存活检测，避免误删除正在运行的 Helper。
- 调整内核路径解析方式，兼容内核升级后的路径变化。
- 增加 Helper 独立日志记录，便于排查授权、启动及通信异常。
- 优化 Helper 请求处理机制，避免单个请求阻塞其他状态检测操作。

> 注意：macOS Helper 在应用退出后仍可继续运行，但系统重启后需要重新进行授权。

### 修复核心进程启停状态与错误反馈

- 统一启停防重入校验，配置锁定并快照目标配置避免状态串台
- 停止失败时返回真实原因并恢复状态轮询，不再静默吞错
- 终止进程改为返回详细结果，运行失败直接抛出错误
- 后台线程执行 CLI 与进程启动，避免阻塞 macOS 主线程
- 启动前检查同配置重复实例并探测秒退，减少误报启动成功
- 网卡自动跃点按配置隔离记录，避免跨配置误恢复
- 收紧 helper 套接字权限并校验 uid 解析失败场景

## 🛠️ 问题修复与稳定性优化

### macOS 与配置处理

- 修复 macOS 下内核启动失败时统一返回 403、无法显示真实错误原因的问题。
- 修复配置中 `proxy_network` 或 `peer` 字段未设置时可能导致应用崩溃的问题。
- 修复隐藏临时配置文件可能触发 Tauri 文件系统路径访问限制的问题。
- 优化配置表单中 `relay_all_peer_rpc` 标签的布局，避免文字换行显示异常。

### 构建与 CI 优化

- 更新 macOS 本地构建工作流的分支触发配置。
- 调整 Windows CI 工作流，支持指定功能分支触发构建。

---

感谢所有参与本次更新的贡献者，以及提交问题反馈和改进建议的用户！

**Full Changelog**: https://github.com/EasyTier/easytier-manager/compare/v3.8.0...v3.9.0




2026年12月8日23:58:06
fix: 修复核心进程启停状态与错误反馈

- 统一启停防重入校验，配置锁定并快照目标配置避免状态串台
- 停止失败时返回真实原因并恢复状态轮询，不再静默吞错
- 终止进程改为返回详细结果，运行失败直接抛出错误
- 后台线程执行 CLI 与进程启动，避免阻塞 macOS 主线程
- 启动前检查同配置重复实例并探测秒退，减少误报启动成功
- 网卡自动跃点按配置隔离记录，避免跨配置误恢复
- 收紧 helper 套接字权限并校验 uid 解析失败场景


主要改动

第一批：通用运行/停止逻辑 & Windows 机制

1. 工作台启停状态机与快照复用（src/views/index/index.vue）
   - 配置锁定与快照：<ElSelect> 在 isStarting || isStopping 期间禁用；startAction / stopAction 入口校验并快照
     targetConfig，避免未选配置或操作期间切换配置导致状态串台；清理合并残留注释代码。
   - 合并 Windows 重复全量扫描：updateRunningList() 在 Windows 下单次采集 WindowsSnapshot 并同时用于 refreshRulistRunningCoreInstances({ windowsSnapshot: snapshot })，且 startAction 成功后移除 .finally() 里冗余的
     currentNodeKeyChange()（单次启动的 PowerShell CIM 全量扫描由 5 次降至 2 次）。
   - 隔离启动后刷新异常：startAction 全程包裹在 try/catch/finally 中确保 isStarting 必定复位；启动成功后的 updateRunningList()异常独立捕获，不再把已成功启动的内核误报为启动失败或误恢复自动跃点。
   - 修复 stopAction 停止失败与 stopped 误报：
     - 改用 killProcessDetailed()，停止失败时立即关闭 stopNotice 并弹出包含真实原因的错误通知，重新同步状态并在进程仍存活时恢复轮询（不再静默吞错或把界面停死）。
     - Windows 下 state.mode === 'stopped' 时按「当前配置未运行」清理状态并提示，不再误报 runtime.unknownBlocked。
     - 仅在安全守卫校验通过后才 bumpLoopsGeneration()，避免误停 service 模式的只读轮询；停止成功后增加短暂等待（100ms/200ms）再刷新，减少进程表尚未回收造成的回弹。
   - 网卡自动跃点按配置隔离：disabledAutoMetricAdapter 改为按 configFileName 映射的 disabledAutoMetricAdapters，避免停止配置 B 时误恢复配置 A 依赖的网卡自动跃点。
2. run_command 失败透传与进程终止增强（src-tauri/src/lib.rs、src/utils/shellUtil.ts）
   - run_command 返回值由 String 改为 Result<String, String>，启动失败直接 reject（前端同时保留 "Error:" 前缀双保险校验）；非 Windows 平台为子进程起回收线程避免僵尸进程。
   - shellUtil.ts 新增 killProcessDetailed() 返回 { ok, error }（killProcess() 保持原布尔签名兼容）；listRunningCoreInstances() 支持复用调用方传入的 windowsSnapshot。
   - stopAllNodes() 在 Windows 下复用单次快照并检测 service 模式内核，存在运行中服务时给出明确提示（需先在配置页停止对应服务）。
3. 运行总览 & Web 控制台停止修复（src/views/overview/index.vue、src/views/configWeb/index.vue）
   - overview/index.vue 的 stopInstance 按 PID 增加 stoppingPids 防重入和按钮 loading 态，失败时展示真实错误信息（兜底 easytier.stopError，不再误显「查询失败」）。
   - configWeb/index.vue 的 stopWeb / stopConsole 改用 killProcessDetailed() 判断真实成功状态（修复原 .then().catch() 对 boolean 永远走成功的问题），并在 stopConsole 传入 { coreProcess: false } 兼容 macOS 停止普通用户启动的 easytier-web。

---

第二批：macOS 运行与停止机制

1. 避免阻塞 macOS 主线程（src-tauri/src/lib.rs）
   - start_core_macos、stop_core_macos、list_core_processes、run_cli、check_config、run_command 均改为 async fn + tauri::async_runtime::spawn_blocking，避免授权弹窗等待或子进程执行阻塞 AppKit 主线程。
2. 修复 list_core_processes 非 TTY 截断（src-tauri/src/lib.rs）
   - /bin/ps 参数改为 -awwxo pid=,rss=,args=，补齐 -ww 避免长路径被 80 列截断并去除重复的 comm= 列，同步更新单元测试 parses_easytier_process_line。
3. 加固 macos_helper 与入口校验（src-tauri/src/macos_helper.rs、src-tauri/src/main.rs、src/utils/shellUtil.ts）
   - killProcessDetailed 在 macOS 下按 coreProcess !== false 区分：受管内核走 stop_core_macos，普通进程（如 easytier-web）走普通 kill。
   - start_core_as_root 增加同配置防重检查与 150ms 短存活探测（秒退时直接返回带退出码的错误，不再静默报成功）。
   - stop_core_as_root 对已退出的 PID（ESRCH）按幂等成功返回，并在发送信号后短暂轮询等待退出（最多 1.2s，客户端 IO_TIMEOUT 同步放宽至 5s），减少 UI 回弹。
   - serve() 在 UnixListener::bind 前临时收紧 umask(0o077) 消除 socket 默认权限暴露窗口；main.rs 在解析 --macos-helper* 的 uid 失败时直接返回，不再默认回退到 0。



2026年12月8日22:39:49

feat: 优化运行方式展示与服务操作反馈

- 新增统一的运行方式说明浮层组件并在各页面复用
- 运行方式徽章改为带语义色点的标签，支持悬停提示
- 工作台融合运行状态胶囊，补充启停进度与禁用提示
- 配置页新增可收起的 Windows 提示条
- Windows 服务与实例启停操作增加进度通知
- 复用 Windows 进程扫描结果，避免重复校验扫描


## EasyTier 管理器 Pro v3.8.0

# 更新日志

本次更新主要围绕 **macOS 兼容性、SSH 客户端集成、运行状态管理、页面缓存与数据刷新机制** 进行改进，同时修复了一些长期存在的运行逻辑和界面问题，进一步提升应用的稳定性与使用体验。

## ✨ 新功能与功能增强

### SSH 客户端集成
- 新增对 **NyaTerm** 的支持，可从管理器直接打开 NyaTerm 建立 SSH 连接。
- 优先通过系统注册协议启动 NyaTerm，失败时自动尝试备用路径及标准安装位置。
- 设置页面新增 NyaTerm 备用程序路径配置。
- 优化 Xshell 启动方式，将命令处理与路径校验统一交由后端执行，完善异常处理与错误提示。

### 运行状态与服务管理
- 工作台和运行总览新增运行方式标识，明确区分「直接运行」「Windows 服务」「未运行」和「未知」状态。
- 增加运行方式说明，帮助用户理解 EasyTier 内核直接运行与 Windows 服务运行之间的区别。
- 配置管理页面新增运行方式显示，优化服务操作按钮及相关说明。
- 调整 Windows 服务管理设置的名称、提示文案及操作指引，使配置含义更加清晰。

## 🛠️ 问题修复与稳定性优化

### 页面缓存与数据刷新
- 优化 KeepAlive 页面缓存机制，修复导航切换、标签关闭及页面重新进入时的缓存异常。
- 新增页面刷新组合式函数 `usePageRefresh`，支持页面激活时按需刷新，并复用进行中的请求，避免重复加载。
- 调整路由缓存键及页面注册时机，确保页面缓存能够正确创建和释放。
- 修复部分页面刷新时的数据竞态问题，避免旧请求结果覆盖最新数据。
- 优化工作台轮询及实例管理中的异步请求处理，使用请求世代校验机制丢弃过期结果。
- 后台数据刷新不再频繁触发错误提示或造成不必要的 Loading 遮挡。
- 修复配置列表刷新时服务状态和安装方式短暂丢失的问题。
- 修复总览页路由查询失败后原有路由列表被清空的问题。
- 优化配置页面刷新逻辑，避免刷新操作影响正在打开的弹窗。
- 新增 KeepAlive 导航缓存回归测试页面及分步验证脚本。

### Windows 服务启动逻辑 
 by @OrangeMiracle in https://github.com/EasyTier/easytier-manager/pull/53
- 修复 Windows 服务与管理器自动启动机制可能导致同一配置被重复启动的问题。
- 自动启动前及实际执行内核启动命令前增加服务注册状态检查，避免重复启动。
- 修复打开管理器时因历史自动运行设置而意外启动已停止的 Windows 服务的问题。
- 清理遗漏的旧版自动启动入口，统一启动逻辑。

### macOS 兼容性与稳定性
 by @leyteris in https://github.com/EasyTier/easytier-manager/pull/54
- 新增 Intel（x86_64）macOS 构建支持，同时保留 Apple Silicon（ARM64）支持。
- 将 macOS 最低系统版本调整至 **macOS 10.15**，扩大旧设备兼容范围。
- 优化前端构建产物，兼容 Safari 13 及旧版 WebKit 环境。
- 补充旧版 WebKit 缺失的 JavaScript API 兼容处理，修复部分旧系统上配置编辑器空白、表单弹窗无法打开等问题。
- 优化 macOS 菜单栏托盘显示，仅保留应用图标，避免额外显示应用名称。
- 修复 macOS 下日志清理可能因文件权限问题失败的情况。
- 优化 macOS 内核启动授权机制，通过一次性授权的 Root Helper 减少重复输入密码的情况。

## 📦 构建与 CI 优化
- 优化 macOS 多架构构建流程，分别生成 ARM64 和 Intel 版本安装包。
- 增加构建产物系统版本校验，确保最低系统版本配置正确。
- 调整 macOS CI Runner，改善构建环境及资源不足导致的问题。
- 优化 Windows 和 macOS 工作流触发条件，支持指定分支自动构建。

---

感谢所有参与本次更新的贡献者，以及提交问题反馈和改进建议的用户！

## New Contributors
* @OrangeMiracle made their first contribution in https://github.com/EasyTier/easytier-manager/pull/53
* @leyteris made their first contribution in https://github.com/EasyTier/easytier-manager/pull/54

**Full Changelog**: https://github.com/EasyTier/easytier-manager/compare/v3.7.0...



### 2026年11月29日

feat(ssh): 支持 NyaTerm 连接并改由后端命令启动 SSH 客户端
- 新增 NyaTerm 打开入口，优先使用注册协议，失败时回退备用路径或标准安装位置
- Xshell 启动从前端命令拼接改为后端命令处理，统一校验路径与错误提示
- 设置页新增 NyaTerm 备用路径配置项

### 2026年11月28日

fix(layout,views): 修复导航缓存与页面刷新机制，消除过期数据竞态
- 新增 usePageRefresh 组合式函数，页面缓存激活时按需刷新，复用在途请求避免重复加载
- 路由缓存改为首次渲染前登记页面，关闭标签仍可释放缓存；缓存键由 fullPath 调整为 path
- 工作台轮询引入世代号机制，丢弃配置切换后旧请求结果，避免覆盖新数据
- 实例管理为白名单加载增加世代校验，后台刷新不再触发错误提示与 loading 遮挡
- 配置列表刷新时保留已知服务状态与安装方式，避免状态闪空
- 总览页路由拉取失败时保留旧数据，修复查询失败导致路由列表清空
- 各页面补充组件名以匹配 KeepAlive include，配置页面刷新避开打开中的弹窗
- 新增 KeepAlive 导航缓存回归测试页面与分步验证脚本



### 2026年11月9日

feat(config,navigation,process): 新增出口 IP 检测、导航菜单个性化与内核配置兼容层，重构配置校验与保存流程

本次合并了配置流程重构、进程参数统一、导航与 UI 状态版本化，以及出口 IP 检测、
内核高级选项等新功能。按主题分组说明如下。

【配置校验与保存流程重构】
- 校验改为对临时副本进行验证，避免直接污染运行时配置
- 保存前自动备份原配置文件，校验或写入失败时保留原配置不变

【内核配置兼容层】
- 新增 coreConfigCompat 模块，依据内核帮助文本动态适配新旧字段
- 对无法无损转换的字段予以拒绝，防止静默丢失或错误映射

【进程级参数统一】
- 集中构建进程启动参数，供桌面端运行、服务安装与 NSSM 复用
- 统一管理共享运行时、状态目录、控制台日志级别等启动选项

【导航菜单个性化】
- 导航偏好持久化至应用存储，支持可选菜单拖拽排序与显隐切换
- 固定菜单受保护，不可被拖拽或隐藏

【UI 状态版本化迁移】
- 按版本号区分迁移策略：版本升级时恢复默认布局
- 同版本内保留深色模式、窗口尺寸与导航偏好

【出口 IP 检测】
- 新增 query_egress_ip 命令，通过 Cloudflare 与 AWS 服务查询本机系统路由出口 IP

【内核高级选项组件】
- 新增 CoreOptions 组件，按内核能力逐项启用 IPv6 DHCP、TCP STUN、安全模式等高级选项

### 2026年10月20日

fix: 修复日志配置与运行总览的遗留问题

- 配置表单中的「单个日志大小 / 最大日志数量」现已真正生效（此前启动参数硬编码为 10）
- 未配置日志大小时不再覆盖内核默认值（100MB / 10 个），并过滤非法值避免内核启动失败
- 日志查看与清空统一使用内核实际写入的 `logs/easytier.log`，不再探测历史命名路径，消除“文件不存在”错误日志
- 清空日志时一并清理滚动产生的 `easytier.log.N`
- 运行总览的路由拉取固定使用 `--output`，移除失败重试导致的重复 CLI 调用
- Web 接入配置的提示文案补充 i18n，并在选择 wss 时提示需要服务端反向代理

### 2026年10月2日

feat: 新增自建 Web 控制台管理功能及连接器状态展示

- 新增自建 Web 控制台（easytier-web-console）的创建、启动、停止和服务化管理
- configWeb 页面增加接入配置与自建控制台两个页签，支持按端口和协议匹配运行进程
- 扩展 Web 接入配置支持 hostname 和 configDir 参数
- 实例页面增加连接器连接状态列，并规范化日志级别显示
- 主页面节点列表新增版本号显示列
- 补充自建控制台使用文档

### 2026年4月20日

# v3.3.0

## 🐛 修复

- **运行/停止按钮跳动问题**：首次进入页面时，不再从本地存储恢复旧的运行状态，改为直接检测实际进程状态，并增加“加载中”过渡态，避免按钮状态闪烁。
- **启动成功后按钮状态短暂回退问题**：优化运行列表更新逻辑，采用原子替换而非先清空再添加，消除启动成功后“未运行”状态闪现。

## ✨ 优化

- **页面切换时数据缓存**：工作台（概览）页面切换后返回时，先显示缓存的节点和 Peer
  数据，再静默刷新，避免重新轮询的等待时间。配合页面生命周期，停用时暂停轮询以节省资源。
- **加载状态视觉优化**：初始化或启动过程中，状态指示灯显示为黄色闪烁，文字显示“加载中...”，运行按钮保持禁用但不再改变文字或显示加载图标，提升操作明确性。

## 🔧 技术改进

- 新增节点和 Peer 数据的缓存字段，用于页面切换时的数据保留
- 路由启用页面缓存机制
- 重构运行列表更新方法，提升状态更新的原子性

## 🚀 新功能

- **镜像延迟测试**：新增并发测试镜像延迟的功能，设置页面支持获取可用加速源并显示延迟，支持自定义镜像地址和实时延迟排序展示。
- **RPC Portal 命令行参数传递**：将 RPC Portal 从配置文件读取改为命令行参数传递，并在获取节点信息时动态添加该参数。
- 配置表单中新增“运行前清空日志”开关
- Telnet 端口功能增加手动指定端口的弹窗

## ♻️ 重构

- **精简删除操作通知逻辑**：移除成功通知中的自定义持续时间参数，使用默认值，并删除冗余的错误处理代码。

## 🎨 界面优化

- 重构表单组件，将所有提示信息从点击触发改为悬停触发，并将提示图标移至标签右侧
- 调整默认协议选项顺序，增加更多协议支持
- 优化表单项宽度和响应式布局
- 添加信息图标并统一提示信息样式
- 隐藏节点详情中的代理网段和监听器字段

## 📦 依赖升级

- 升级前端核心依赖（Tauri API、Axios、Element Plus 等）
- 升级 Tauri 及相关插件到最新版本
- 更新 Rust 后端依赖以匹配新版 Tauri 要求

---

如需完整变更列表，请查看 [GitHub 提交记录](https://github.com/xlc520/easytier-manager/commits/pro)。

### 2026年1月4日

feat: 新增核心功能与界面优化

- **新增功能**：
    - 自动运行网络配置：支持程序启动后自动运行指定或上次配置。
    - 工作台自定义刷新频率：可设置节点列表的刷新间隔。
    - 应用锁定密码：支持设置密码，非每次打开都需验证。
    - 后台托盘运行：启动后可隐藏主界面至系统托盘。
    - 节点快捷操作：为节点列表新增下拉菜单，集成 Ping、Telnet、SSH、RDP、Xshell 等连接方式。
    - 示例配置文件：在打包资源中添加 server.toml 和 two-device.toml 示例。

- **功能优化**：
    - 自动运行逻辑增强：仅在首次启动时运行，运行前检查现有连接。
    - 工作台查询优化：优化启动查询、节点信息获取与状态刷新逻辑。
    - 内核下载优化：改进下载加速源的重试与兜底策略。
    - 扩展 NAT 类型识别范围。
    - 优化 shellUtil 错误处理，区分拒绝连接错误。
    - 更新 GitHub 镜像源列表。
    - 优化自动运行逻辑和状态同步，改进托盘提示信息

- **界面与交互优化**：
    - 整体美化：优化组件、边框、字体、颜色等，不影响性能。
    - 设置页优化：为密码添加保存按钮，支持配置 Xshell 路径，可关闭 P2P 成功通知。
    - 工作台优化：修复布局错位、移除多余空白、对齐按钮，将“运行状态”改为非按钮样式。
    - 配置页优化：管理列按钮中文化，调整按钮间距。

docs: 添加EasyTier管理器软件文档

- 添加多个Markdown文档，包括Web管理配置、内核安装、服务端配置、软件界面介绍、节点操作指南和P2P组网指南，为用户提供全面的使用说明

## **重大更新**

1.更换框架为Vue3 + Vite5 + ElementPlus + Tauri

2.安装包体积大幅减小

## **注意**

1.EasyTier 管理器 Pro v3.0.0版本和v2.x版本不兼容，建议卸载已安装的服务，再使用v3 版本

2.`easytier-manager-pro.zip`是免安装的zip压缩包，其他的exe、msi都是安装包

3.推荐使用`easytier-manager-pro_3.0.0_x64-setup.exe`安装包

3.如果使用安装包，请确保安装路径没有中文和空格

4.由于更换框架，后台运行内核功能可能会有问题，请及时反馈

5.由于上游框架尚不稳定，如遇到部分bug，需等待上游修复

## **已知问题**

1.如果手动使用刷新界面（切记不要尝试此操作），会导致托盘图标失灵，则无法退出程序，需要使用任务管理器结束进程

2.在Windows 沙盒（Windows Sandbox）、精简版系统、各种魔改系统中运行，可能无法正常运行
