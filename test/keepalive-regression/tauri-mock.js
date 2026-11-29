/**
 * 导航缓存集成回归的 Tauri 环境 mock。
 * 仅预置 window.__TAURI_INTERNALS__ / window.__TAURI_OS_PLUGIN_INTERNALS__，
 * 让生产代码（真实 vue-router + AppView keep-alive + 真实总览页）原样运行，
 * 不启动任何真实进程、网络或文件操作。
 *
 * 可通过 window.__KM_CONFIG 调整模拟行为：
 *   cliDelayMs    easytier-cli 每次调用的延迟（默认 120ms，模拟真实 CLI 耗时）
 *   failNodePeer  node/peer 查询是否失败（默认 false）
 */
;(function () {
  'use strict'

  const cfg = (window.__KM_CONFIG = window.__KM_CONFIG || {})
  const cliDelayMs = typeof cfg.cliDelayMs === 'number' ? cfg.cliDelayMs : 120
  const failNodePeer = cfg.failNodePeer === true

  // —— 调用记录（供断言读取） ——
  const calls = {
    /** easytier-cli 调用参数列表 */
    cli: [],
    /** 已出现的 CLI 查询目标（去重后的 portal+子命令） */
    cliTargets: new Set(),
    /** 进程枚举次数 */
    listRunningCount: 0,
    /** shell|execute 原始调用次数 */
    shellExecuteCount: 0,
    /** 全部 invoke 命令计数 */
    invokeCounts: {}
  }
  window.__KM_CALLS = calls

  // 模拟两个运行实例：两个 toml 配置、不同 rpc portal
  const instances = [
    {
      pid: 4101,
      configFileName: 'server-a',
      fileName: 'server-a.toml',
      rpcPortal: '127.0.0.1:15888',
      commandLine:
        'easytier-core.exe --config-file E:\\km-fake\\server-a.toml --rpc-portal 127.0.0.1:15888'
    },
    {
      pid: 4102,
      configFileName: 'client-b',
      fileName: 'client-b.toml',
      rpcPortal: '127.0.0.1:15889',
      commandLine:
        'easytier-core.exe --config-file E:\\km-fake\\client-b.toml --rpc-portal 127.0.0.1:15889'
    }
  ]

  // CLI 输出：node 信息
  const nodeInfo = (name) => ({
    hostname: name,
    instance_id: 'id-' + name,
    machine_id: 'm-' + name,
    ipv4_addr: name === 'server-a' ? '10.144.144.1' : '10.144.144.2'
  })

  // CLI 输出：peer 列表
  const peerInfo = (name) => [
    {
      cost: 'Local',
      hostname: name,
      id: 'p-local-' + name,
      ipv4: '10.144.144.1/24',
      lat_ms: '0.00',
      loss_rate: '0.00',
      nat_type: 'Unknown',
      rx_bytes: '1024',
      tunnel_proto: 'tcp',
      tx_bytes: '2048',
      version: '2.4.0',
      delayColor: ''
    },
    {
      cost: 'p2p',
      hostname: 'peer-of-' + name,
      id: 'p-remote-' + name,
      ipv4: '10.144.144.2',
      lat_ms: '3.20',
      loss_rate: '0.00',
      nat_type: 'Cone',
      rx_bytes: '4096',
      tunnel_proto: 'udp',
      tx_bytes: '8192',
      version: '2.4.0',
      delayColor: ''
    }
  ]

  // CLI 输出：route 列表
  const routeInfo = (name) => [
    {
      ipv4: name === 'server-a' ? '10.144.144.1' : '10.144.144.2',
      hostname: name,
      proxy_cidrs: '',
      next_hop_ipv4: '',
      next_hop_hostname: '',
      next_hop_lat: 0,
      path_len: 0,
      path_latency: 0,
      next_hop_ipv4_lat_first: '',
      next_hop_hostname_lat_first: '',
      path_len_lat_first: 0,
      path_latency_lat_first: 0,
      version: '2.4.0',
      configFileName: name
    }
  ]

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  /**
   * 解析 easytier-cli 参数中的 portal 与子命令。
   */
  const parseCliArgs = (args) => {
    let portal = '127.0.0.1:15888'
    let sub = ''
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-p' || args[i] === '--portal') portal = args[i + 1] || portal
    }
    const known = ['node', 'peer', 'route', '-V', '--version']
    for (const s of args) {
      if (known.includes(s) && !s.startsWith('-')) {
        sub = s
        break
      }
    }
    return { portal, sub }
  }

  /**
   * 模拟一次 easytier-cli 执行输出。
   */
  const cliResult = (args) => {
    const { portal, sub } = parseCliArgs(args)
    if (sub === '-V' || sub === '--version') return 'EasyTierCli 2.4.0'
    const inst = instances.find((i) => i.rpcPortal === portal)
    if (!inst) {
      // 未知 portal：模拟连接拒绝（executeCmd 会返回 {code:403,msg}）
      return { code: 403, msg: '由于目标计算机积极拒绝，无法连接。' }
    }
    const name = inst.configFileName
    if (sub === 'node') {
      if (failNodePeer) return { code: 403, msg: 'mock node failure' }
      return JSON.stringify(nodeInfo(name))
    }
    if (sub === 'peer') {
      if (failNodePeer) return { code: 403, msg: 'mock peer failure' }
      return JSON.stringify(peerInfo(name))
    }
    if (sub === 'route') return JSON.stringify(routeInfo(name))
    return ''
  }

  /**
   * 模拟 PowerShell 进程枚举（Get-CimInstance 输出）。
   */
  const processListResult = () => {
    calls.listRunningCount++
    const rows = instances.map((i) => ({
      name: 'easytier-core.exe',
      commandLine: i.commandLine,
      path: 'E:\\km-fake\\easytier-core.exe',
      pid: i.pid,
      memory: 10240000
    }))
    return JSON.stringify(rows)
  }

  // —— __TAURI_INTERNALS__ ——
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    /**
     * 统一命令分发：按命令名返回模拟结果。
     */
    invoke: async (cmd, args) => {
      calls.invokeCounts[cmd] = (calls.invokeCounts[cmd] || 0) + 1
      switch (true) {
        case cmd === 'plugin:shell|execute': {
          calls.shellExecuteCount++
          const program = args && args.program
          const cargs = (args && args.args) || []
          if (program === 'easytier-cli') {
            calls.cli.push(cargs.slice())
            const { portal, sub } = parseCliArgs(cargs)
            calls.cliTargets.add(portal + '|' + sub)
            await sleep(cliDelayMs)
            return { code: 0, stdout: cliResult(cargs), stderr: '' }
          }
          if (program === 'powershell') {
            await sleep(30)
            return { code: 0, stdout: processListResult(), stderr: '' }
          }
          // 其余命令一律空输出，避免副作用
          await sleep(5)
          return { code: 0, stdout: '', stderr: '' }
        }
        case cmd === 'get_exe_directory':
          return 'E:\\km-fake\\app'
        case cmd === 'plugin:path|resolve_directory':
          return 'E:\\km-fake\\app\\' + ((args && args.path) || '')
        case cmd === 'plugin:fs|exists':
        case cmd === 'plugin:fs|read_dir':
        case cmd === 'plugin:fs|mkdir':
        case cmd === 'plugin:fs|read':
        case cmd === 'plugin:fs|read_text_file':
          // 目录检查全部通过，目录列表返回空
          if (cmd === 'plugin:fs|exists') return true
          if (cmd === 'plugin:fs|read_dir') return []
          return null
        case cmd === 'plugin:os|locale':
          return 'zh-CN'
        case cmd === 'plugin:os|hostname':
          return 'km-mock-host'
        case cmd === 'plugin:app|version':
          return '3.7.0'
        case cmd === 'plugin:app|default_window_icon':
          return null
        case cmd === 'plugin:notification|is_permission_granted':
          return false
        case cmd === 'plugin:notification|request_permission':
          return false
        case cmd.startsWith('plugin:event|'):
          return cmd === 'plugin:event|listen' ? 1 : undefined
        case cmd.startsWith('plugin:window|'):
        case cmd.startsWith('plugin:tray|'):
        case cmd.startsWith('plugin:window-state|'):
        case cmd.startsWith('plugin:menu|'):
        case cmd.startsWith('plugin:http|'):
          // 窗口/托盘/HTTP 一律空响应，不发任何真实请求
          if (cmd === 'plugin:http|fetch') return 1
          if (cmd === 'plugin:http|fetch_send')
            return { status: 599, statusText: 'mock-blocked', url: '', headers: [], rid: 1 }
          if (cmd === 'plugin:http|fetch_read_body') return new ArrayBuffer(0)
          return undefined
        default:
          // 未知命令空响应
          return undefined
      }
    },
    /**
     * 事件回调注册：返回自增 ID，不触达后端。
     */
    transformCallback: (callback) => {
      if (typeof callback !== 'function') return 0
      window['__km_cb_' + (window.__KM_CB_ID = (window.__KM_CB_ID || 0) + 1)] = callback
      return window.__KM_CB_ID
    },
    unregisterCallback: () => {},
    convertFileSrc: (p) => String(p)
  }

  // —— __TAURI_OS_PLUGIN_INTERNALS__（os 插件同步读取） ——
  window.__TAURI_OS_PLUGIN_INTERNALS__ = {
    platform: 'windows',
    os_type: 'windows',
    arch: 'x86_64',
    family: 'windows',
    version: '10',
    eol: false,
    exe_extension: 'exe'
  }

  // 测试断言辅助：等待微任务+定时器队列排空
  window.__KM_FLUSH = (ms) => new Promise((resolve) => setTimeout(resolve, ms || 0))
})()
