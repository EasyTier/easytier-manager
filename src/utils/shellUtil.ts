import {
  queryWindowsSnapshot,
  classifyProcess,
  requireDirectStart,
  requireDirectStop
} from './windowsRuntime'
import type { WindowsSnapshot } from './windowsRuntimeModel'
import { CONFIG_PATH, NSSM_NAME } from '@/constants/easytier'
import { invoke } from '@tauri-apps/api/core'
import { join } from '@tauri-apps/api/path'
import { exists } from '@tauri-apps/plugin-fs'
import { attachConsole, debug, error, info, warn } from '@tauri-apps/plugin-log'
import { Command, type SpawnOptions } from '@tauri-apps/plugin-shell'
import {
  getCliDir,
  getConfigDir,
  getCoreDir,
  getResourceDir,
  readFileContent,
  resolveWebConsoleDbPath
} from './fileUtil'
import { prepareConfigForRun } from './configCheckUtil'
import { coreProcessArgs } from './coreConfigCompat'
import { normalizeRpcPortal } from './rpcPortal'
import { extractConfigNameFromPath, parseCoreCommandLine } from './coreProcess'
import { getPlatform, sleep } from './sysUtil'
import {
  buildServiceConfigQueryCommand,
  isServiceConfigMatched,
  toServicePathConfig,
  type ServicePathConfig
} from './servicePathUtil'
import { appendFileLogLimitArgs, toPositiveInt } from './logArgsUtil'
import * as toml from 'smol-toml'

export { normalizeRpcPortal } from './rpcPortal'
export {
  extractArgValue,
  extractConfigNameFromPath,
  extractConfigPath,
  parseCoreCommandLine
} from './coreProcess'

// 启用 TargetKind::Webview 后，这个函数将把日志打印到浏览器控制台
attachConsole()

/**
 * 从配置文件中读取日志配置
 * @param configFileName 配置文件名
 * @returns 日志目录、日志级别、滚动大小/数量（未配置时为 undefined）以及 rpc_portal
 */
async function getConfigFromFile(configFileName: string): Promise<{
  logDir: string
  logLevel: string
  logSize: number | undefined
  logCount: number | undefined
  rpcPortal: string | undefined
  processArgs: string[]
}> {
  try {
    // 读取配置文件内容
    const configContent = (await readFileContent(CONFIG_PATH + '/' + configFileName)) as string
    const config = toml.parse(configContent) as any

    // 获取日志配置，提供默认值
    const logDir = config.file_logger?.dir || './log'
    const logLevel = config.file_logger?.level || 'info'
    // 日志滚动限制：未配置时不传参，交由内核使用默认值（100MB / 10 个）
    const logSize = toPositiveInt(config.file_logger?.size_mb ?? config.file_logger?.size)
    const logCount = toPositiveInt(config.file_logger?.count)
    // 获取 rpc_portal 配置（v2.5.0 起配置文件中的 rpc_portal 不再生效，需通过命令行参数传递）
    const rpcPortal = config.rpc_portal || undefined

    return { logDir, logLevel, logSize, logCount, rpcPortal, processArgs: coreProcessArgs(config) }
  } catch (e) {
    error(`读取配置文件失败:${JSON.stringify(e)}`)
    // 返回默认值
    return {
      logDir: './log',
      logLevel: 'info',
      logSize: undefined,
      logCount: undefined,
      rpcPortal: undefined,
      processArgs: []
    }
  }
}

/**
 * 构建 easytier-core 启动参数（包含日志配置和 rpc-portal）
 * v2.5.0 起 rpc_portal 不再从配置文件读取，需通过 --rpc-portal 命令行参数传递
 * @param configFileName 配置文件名（如 server.toml）
 * @param configPath 配置文件完整路径
 * @returns 完整的启动参数字符串
 */
export async function buildCoreArgsWithLogConfig(
  configFileName: string,
  configPath: string
): Promise<string> {
  const { logDir, logLevel, logSize, logCount, rpcPortal, processArgs } =
    await getConfigFromFile(configFileName)
  let args = `--file-log-dir "${logDir}" --file-log-level ${logLevel}`
  // 仅当用户配置了大小/数量时才追加，避免覆盖内核默认值
  if (logSize) args += ` --file-log-size ${logSize}`
  if (logCount) args += ` --file-log-count ${logCount}`
  args += ` --config-file "${configPath}"`
  if (rpcPortal) {
    args += ` --rpc-portal ${rpcPortal}`
  }
  // NSSM 接收 Windows 参数字符串，按 CommandLineToArgvW 规则保护路径中的引号及反斜杠。
  for (const argument of processArgs) {
    args += ` "${argument.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
  }
  return args
}

/**
 * 执行外部程序并等待其完成
 * @param program 程序路径
 * @param args 程序参数数组
 * @param options 执行选项（可选）
 * @returns Promise<string> 程序输出
 *
 * 使用示例:
 * ```
 * // 示例：执行命令并等待结果
 * const output = await executeAndWait('git', ['status'])
 * info('命令输出:', output)
 * ```
 */
export async function executeCmd(
  program: string,
  args: string[] = [],
  options: SpawnOptions = {}
): Promise<any> {
  try {
    // debug('执行命令：' + program)
    // debug('执行参数：' + JSON.stringify(args))
    // 创建命令实例
    const command = Command.create(program, args, {
      cwd: options.cwd,
      env: options.env,
      encoding: options.encoding
    })
    // 执行并等待完成
    const output = await command.execute()
    const code = output.code || 1
    const stderr = output.stderr || ''
    const stdout = output.stdout || ''
    // info(`执行结果code：${code}`)
    // info(`执行结果stdout：${stdout}`)
    // info(`执行结果stderr：${stderr}`)
    if (stderr || (code && code == 3)) {
      if (stderr.includes('由于目标计算机积极拒绝') || code === 3) {
        return {
          code: code || 403,
          msg: stderr.trim() || stdout.trim() || output
        }
      }
      warn(`执行参数:${JSON.stringify(args)}`)
      warn(`执行程序失败:${stdout || stderr || '未知错误'}`)
      return {
        code: code || 403,
        msg: stderr.trim() || stdout.trim() || output
      }
    }
    return stdout.trim() || output
  } catch (e: any) {
    error(`执行程序失败:${JSON.stringify(e)}`)
    throw e
  }
}

/**
 * 在后台持续运行外部程序
 * @param program 程序路径
 * @param args 程序参数数组
 * @param options 执行选项（可选）
 * @returns Promise<number> 返回进程 PID
 *
 * 使用示例:
 * ```
 * // 示例1: 启动 Node.js 服务
 * const pid = await executeBack('node', ['server.js'])
 *
 * // 示例2: 启动 Python 脚本
 * const pid = await executeBack('python', ['script.py'], {
 *   cwd: '/path/to/project'
 * })
 *
 * // 示例3: 启动带环境变量的程序
 * const pid = await executeBack('myapp', [], {
 *   env: {
 *     'NODE_ENV': 'production'
 *   }
 * })
 * ```
 */
export async function executeBack(
  program: string,
  args: string[] = [],
  options: SpawnOptions = {}
): Promise<number> {
  try {
    // 根据操作系统选择不同的命令
    const platform = await getPlatform()
    const binPath = await join(await getResourceDir(), program)
    let finalProgram = program
    let finalArgs = args
    if (platform === 'windows') {
      // Windows 下使用 start 命令在后台运行
      // 注意：cmd /c 会将后面的参数拼接成字符串并通过 shell 解析
      // 所以需要将整个命令构建成一个字符串，并正确处理包含空格的路径
      // start 命令格式：start ["title"] [/d path] [options] command [parameters]
      // 第一个引号参数被当作窗口标题，所以我们用空字符串 "" 作为标题
      const quotedProgram = program.includes(' ') ? `"${program}"` : program
      // 为包含空格的参数添加引号
      const quotedArgs = args.map((arg) => (arg.includes(' ') ? `"${arg}"` : arg)).join(' ')
      // 将整个命令拼接成一个字符串传递给 cmd /c
      const commandStr = `start "" /b ${quotedProgram} ${quotedArgs}`
      finalArgs = ['/c', commandStr]
      finalProgram = 'cmd'
    }
    if (platform === 'linux') {
      // 使用 sudo 运行 nohup
      // Unix 系统使用数组参数，Tauri 会正确处理包含空格的参数，不需要手动添加引号
      finalArgs = ['nohup', binPath, ...args]
      finalProgram = 'sudo'
    }
    if (platform === 'macos') {
      throw new Error('macOS 后台启动必须使用受控的 start_core_macos 命令')
    }
    info(`执行命令：${finalProgram}`)
    info(`执行参数：${JSON.stringify(finalArgs)}`)
    // 创建命令对象
    const command = Command.create(finalProgram, finalArgs, options)

    // 监听输出(可选)
    command.stdout.on('data', (line) => {
      info(`[${program}] 输出:${line}`)
    })
    // command.stderr.on('data', (line) => {
    //   error(`[${program}] stderr:`, line)
    // })

    // // 监听关闭事件
    // command.on('close', (data) => {
    //   info(`[${program}] 进程退出, code: ${data.code}, signal: ${data.signal}`)
    // })

    // 监听错误
    command.on('error', (e: any) => {
      error(`[${program}] 错误:${e}`)
    })

    // 启动进程
    const child = await command.spawn()

    info(`[${program}] 后台进程已启动, PID: ${child.pid}`)
    return child.pid
  } catch (e: any) {
    error(`启动后台程序失败:${e}`)
    throw error
  }
}

/**
 * 校验并启动配置，将进程级参数同步用于各桌面平台。
 * 当调用方刚完成 Windows 直接启动校验时，可传入 skipWindowsDirectCheck 避免重复扫描。
 */
export async function runEasyTierCore(
  configFileName: string,
  automatic = false,
  options?: { skipWindowsDirectCheck?: boolean }
): Promise<any> {
  try {
    // 启动前校验配置文件，避免无效配置反复启动失败
    const checkResult = await prepareConfigForRun(configFileName)
    if (!checkResult.valid) {
      error('配置校验失败，取消启动；详细原因已返回界面')
      return { code: 403, source: 'validation', msg: checkResult.message }
    }
    // 读取配置文件获取日志配置和 rpc_portal
    // v2.5.0 起 rpc_portal 不再从配置文件读取，需通过 --rpc-portal 命令行参数传递
    const { logDir, logLevel, logSize, logCount, rpcPortal, processArgs } =
      await getConfigFromFile(configFileName)
    if ((await getPlatform()) === 'macos') {
      const pid = await invoke<number>('start_core_macos', {
        configFileName,
        logLevel,
        logSize,
        logCount,
        rpcPortal,
        processArgs
      })
      info(`macOS 内核已启动，PID: ${pid}`)
      return pid
    }

    const configPath = await join(await getConfigDir(), configFileName)
    const program = await getCoreDir()

    // 日志滚动限制仅在用户配置时追加，未配置则使用内核默认值
    const args: string[] = ['--file-log-dir', `${logDir}`, '--file-log-level', logLevel]
    appendFileLogLimitArgs(args, logSize, logCount)
    args.push(...processArgs)
    args.push('--config-file', `${configPath}`)

    // 如果配置了 rpc_portal，通过命令行参数传递
    if (rpcPortal) {
      args.push('--rpc-portal', rpcPortal)
    }

    if (!options?.skipWindowsDirectCheck && (await getPlatform()) === 'windows') {
      await requireDirectStart(configFileName, automatic)
    }
    const res = await invoke<string>('run_command', {
      program,
      args
    })
    if (typeof res === 'string' && res.startsWith('Error:')) {
      throw new Error(res)
    }
    info(`运行结果：${res}`)
    return res
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e)
    error(`运行 easytier-core失败:${JSON.stringify(e)}`)
    // 不要把真实错误吞成裸 403，否则界面只能显示「内核启动失败」，
    // 无法区分授权失败、helper 未就绪等具体情况。
    return { code: 403, source: 'runtime', msg: detail }
  }
}

// 运行 easytier-core web配置
// options.hostname: 传给 --hostname，影响 easytier-web 中的显示名
// options.configDir: 传给 --config-dir，服务器不可达时回退读取该目录下的配置
export async function runEasyTierCoreWeb(
  url: string,
  options?: { hostname?: string; configDir?: string }
): Promise<any> {
  try {
    if ((await getPlatform()) === 'macos') {
      error('macOS 不支持 Web 配置启动')
      return 403
    }
    const program = await getCoreDir()
    const args: string[] = ['--config-server', `${url}`]
    if (options?.hostname) {
      args.push('--hostname', options.hostname)
    }
    if (options?.configDir) {
      args.push('--config-dir', options.configDir)
    }
    const res = await invoke<string>('run_command', {
      program,
      args
    })
    if (typeof res === 'string' && res.startsWith('Error:')) {
      throw new Error(res)
    }
    info(`运行结果：${res}`)
    return res
  } catch (e) {
    error(`运行 easytier-core失败:${JSON.stringify(e)}`)
    return 403
  }
}

/**
 * 构建自建 Web 控制台（easytier-web / easytier-web-embed）启动参数
 * 字段与 easytier-web --help 一一对应；apiHost 留空时自动生成 http://127.0.0.1:<API端口>，
 * 避免官方文档提到的"不设 api-host 时前端验证码刷不出"问题
 */
export async function buildWebConsoleArgs(config: any): Promise<string[]> {
  const args: string[] = []
  const dbPath = await resolveWebConsoleDbPath(config.dbPath, config.configFileName)
  args.push('--db', dbPath)
  if (config.apiServerPort) {
    args.push('--api-server-port', String(config.apiServerPort))
  }
  if (config.apiServerAddr) {
    args.push('--api-server-addr', config.apiServerAddr)
  }
  const apiHost = (config.apiHost || '').trim() || `http://127.0.0.1:${config.apiServerPort}`
  args.push('--api-host', apiHost)
  if (config.configServerPort) {
    args.push('--config-server-port', String(config.configServerPort))
  }
  if (config.configServerProtocol) {
    args.push('--config-server-protocol', config.configServerProtocol)
  }
  if (config.webServerPort) {
    args.push('--web-server-port', String(config.webServerPort))
  }
  if (config.noWeb) {
    args.push('--no-web')
  }
  if (config.disableRegistration) {
    args.push('--disable-registration')
  }
  if (config.allowAutoCreateUser) {
    args.push('--allow-auto-create-user')
  }
  if (config.fileLogDir) {
    args.push('--file-log-dir', config.fileLogDir)
  }
  if (config.consoleLogLevel) {
    args.push('--console-log-level', config.consoleLogLevel)
  }
  if (config.fileLogLevel) {
    args.push('--file-log-level', config.fileLogLevel)
  }
  if (config.extraArgs && config.extraArgs.trim()) {
    args.push(...tokenizeExtraArgs(config.extraArgs))
  }
  return args
}

/**
 * 解析自定义附加参数：按空白拆分，支持双引号包裹含空格的值
 */
export function tokenizeExtraArgs(extra: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(extra))) {
    out.push(m[1] ?? m[2])
  }
  return out
}

/**
 * 参数数组转 NSSM AppParameters 命令行字符串，含空格的参数加引号
 */
export function argsToCommandString(args: string[]): string {
  return args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(' ')
}

// 运行自建 Web 控制台（easytier-web / easytier-web-embed）
export async function runEasyTierWebConsole(programPath: string, args: string[]): Promise<any> {
  try {
    const res = await invoke<string>('run_command', {
      program: programPath,
      args
    })
    if (typeof res === 'string' && res.startsWith('Error:')) {
      throw new Error(res)
    }
    info(`运行结果：${res}`)
    return res
  } catch (e) {
    error(`运行 easytier-web失败:${JSON.stringify(e)}`)
    return 403
  }
}

// 运行 easytier-cli 配置
// 注意:shell 插件的命令作用域按「命令名」匹配,并把 'easytier-cli' 解析为
// $RESOURCE/resource/easytier-cli.exe(当前安装目录下的副本),因此这里传命令名而非绝对路径
export async function runEasyTierCli(args: string[]): Promise<any> {
  try {
    if ((await getPlatform()) === 'macos') {
      const result = await invoke<string>('run_cli', {
        program: await getCliDir(),
        args
      })
      if (result.startsWith('Error:')) throw new Error(result)
      return result
    }
    return await executeCmd('easytier-cli', args)
    // 使用rust api 会出现卡顿
    // const program = await getCliDir()
    // return await invoke('run_cli', {
    //   program,
    //   args
    // })
  } catch (e) {
    error(`获取结果失败:${JSON.stringify(e)}`)
    return 403
  }
}

export async function runCmd(args: string[]): Promise<any> {
  try {
    const program = await getCliDir()
    return await invoke('run_cli', {
      program,
      args
    })
  } catch (e) {
    error(`获取结果失败:${JSON.stringify(e)}`)
    return 403
  }
}

/**
 * 根据 PID 终止进程并返回详细结果。
 * macOS 下受管内核（coreProcess !== false）通过常驻 root helper 停止，
 * 普通用户启动的非内核进程（如 easytier-web）直接通过 kill 终止。
 */
export async function killProcessDetailed(
  pid: number,
  force: boolean = true,
  options?: { skipWindowsDirectCheck?: boolean; coreProcess?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  try {
    const platform = await getPlatform()
    // Windows 使用 taskkill 命令；若调用方刚完成直接停止校验则可复用结果
    if (platform === 'windows') {
      if (!options?.skipWindowsDirectCheck) {
        await requireDirectStop(pid, undefined, false)
      }
      const args = force ? ['/F', '/PID', pid.toString()] : ['/PID', pid.toString()]
      const result = await Command.create('taskkill', args, { encoding: 'gbk' }).execute()
      if (result.code !== 0) {
        const detail =
          (result.stderr || result.stdout || '').trim() || `taskkill 退出码 ${result.code}`
        error(`终止进程 ${pid} 失败:${detail}`)
        return { ok: false, error: detail }
      }
      debug(`强制终止进程 ${result}`)
    } else if (platform === 'macos' && options?.coreProcess !== false) {
      await invoke('stop_core_macos', { pid, force })
    } else {
      const signal = force ? '-9' : '-15' // SIGKILL vs SIGTERM
      const result = await executeCmd('kill', [signal, pid.toString()])
      debug(`强制终止进程 ${result}`)
    }
    info(`进程 ${pid} 已终止`)
    return { ok: true }
  } catch (e: any) {
    const detail = e instanceof Error ? e.message : String(e)
    error(`终止进程 ${pid} 失败:${detail}`)
    return { ok: false, error: detail }
  }
}

/**
 * 根据PID终止进程
 * @param pid 进程ID
 * @param force 是否强制终止 (默认false)
 * @returns Promise<boolean> 是否成功终止
 *
 * 使用示例:
 * ```
 * // 正常终止进程
 * await killProcess(1234)
 *
 * // 强制终止进程
 * await killProcess(1234, true)
 * ```
 */
export async function killProcess(
  pid: number,
  force: boolean = true,
  options?: { skipWindowsDirectCheck?: boolean; coreProcess?: boolean }
): Promise<boolean> {
  const result = await killProcessDetailed(pid, force, options)
  return result.ok
}

/** 停止所有正在运行的 easytier-core 节点；Windows 下若存在服务模式进程则给出明确提示。 */
export async function stopAllNodes() {
  const platform = await getPlatform()
  if (platform === 'windows') {
    const snapshot = await queryWindowsSnapshot()
    if (!snapshot.processesKnown || !snapshot.servicesKnown) {
      throw new Error('无法确认当前内核运行方式，请稍后重试')
    }
    const cores = snapshot.processes.filter((p) => p.name.toLowerCase() === 'easytier-core.exe')
    const serviceCores = cores.filter((p) => classifyProcess(snapshot, p) === 'service')
    if (serviceCores.length > 0) {
      throw new Error('检测到正在运行的 Windows 服务模式内核，请先在配置页停止对应服务后再继续')
    }
    for (const proc of cores) {
      await requireDirectStop(proc.pid, proc.commandLine || undefined, true, snapshot)
      const res = await killProcessDetailed(proc.pid, true, { skipWindowsDirectCheck: true })
      if (!res.ok) {
        throw new Error(`停止节点 ${proc.pid} 失败${res.error ? `：${res.error}` : ''}`)
      }
    }
    return
  }

  const processList = await getRunningProcesses('easytier-core')
  for (const process of processList) {
    const res = await killProcessDetailed(process.pid, true)
    if (!res.ok) {
      throw new Error(`停止节点 ${process.pid} 失败${res.error ? `：${res.error}` : ''}`)
    }
  }
}

// Windows 结束所有 easytier-core 进程
export async function killAllEasyTierCoreProcessWin() {
  return await executeCmd('taskkill', ['/IM', 'easytier-core.exe', '/F'])
}

// Linux 结束所有 easytier-core 进程
export async function killAllEasyTierCoreProcessUnix() {
  return await executeCmd('killall', ['easytier-core'])
}

// 测试是否有 wmic 命令
export const testWMIC = async () => {
  try {
    await executeCmd('wmic', ['os'], { encoding: 'gbk' })
    return true
  } catch (_e: any) {
    return false
  }
}

/**
 * 列出所有正在运行的 easytier-core 实例（按 commandLine 识别配置）。
 * Windows 下可选复用调用方已采集的 WindowsSnapshot，避免重复执行 PowerShell CIM 扫描。
 */
export async function listRunningCoreInstances(options?: {
  windowsSnapshot?: WindowsSnapshot
}): Promise<CoreProcessInstance[]> {
  const windows = (await getPlatform()) === 'windows'
  const snapshot = windows ? options?.windowsSnapshot || (await queryWindowsSnapshot()) : undefined
  if (snapshot && !snapshot.processesKnown) throw new Error('runtime.unknownBlocked')
  const processes = snapshot
    ? snapshot.processes.filter((p) => p.name.toLowerCase() === 'easytier-core.exe')
    : await getRunningProcesses('easytier-core')
  const instances: CoreProcessInstance[] = []
  const seenPid = new Set<number>()

  for (const p of processes) {
    const pid = p.pid || 0
    if (!pid || seenPid.has(pid)) continue
    // 过滤 powershell / 自身查询噪声
    const name = (p.name || '').toLowerCase()
    if (name.includes('powershell') || name.includes('cmd.exe')) continue
    const commandLine = p.commandLine || ''
    if (!windows && !commandLine.toLowerCase().includes('easytier-core')) continue

    const parsed = parseCoreCommandLine(commandLine)
    // 未解析到配置文件时，尝试用进程字段兜底
    // 原生枚举返回的结构化字段不会受 ps 展开含空格 argv 的影响。
    let configFileName = p.configFileName || parsed.configFileName
    let fileName = p.fileName || parsed.fileName
    let rpcPortal = parsed.rpcPortal || p.rpcPortal

    // 兼容：若 commandLine 含某个 .toml 路径但 flag 解析失败
    if (!configFileName) {
      const tomlMatch = commandLine.match(/([^\s"'=]+\.toml)/i)
      if (tomlMatch) {
        const extracted = extractConfigNameFromPath(tomlMatch[1])
        configFileName = extracted.configFileName
        fileName = extracted.fileName
      }
    }

    // 从配置文件补全 rpc（命令行未带 --rpc-portal 时）
    if (configFileName && !rpcPortal) {
      try {
        const cfg = await getConfigFromFile(fileName || `${configFileName}.toml`)
        rpcPortal = normalizeRpcPortal(cfg.rpcPortal)
      } catch {
        // ignore
      }
    }

    if (!configFileName) {
      configFileName = `unknown-${pid}`
      fileName = `unknown-${pid}.toml`
    }
    if (!fileName || fileName === 'easytier-core') {
      fileName = `${configFileName}.toml`
    }

    seenPid.add(pid)
    instances.push({
      runMode: snapshot ? classifyProcess(snapshot, p) : undefined,
      pid,
      configFileName,
      fileName,
      configPath: parsed.configPath,
      rpcPortal,
      commandLine,
      memory: p.memory,
      path: p.path
    })
  }

  return instances
}

export const getRunningProcesses = async (
  programName: string = 'easytier-core'
): Promise<Array<any>> => {
  return new Promise(async (resolve, reject) => {
    let args: string[] = []
    let program = ''
    let encoding = 'utf-8'
    const processInfo: any[] = []
    const platform = await getPlatform()

    if (platform === 'macos') {
      try {
        const processes = await invoke<Array<any>>('list_core_processes')
        resolve(
          processes
            .filter((process) => process.commandLine.includes(programName))
            .map((process) => {
              const parsed = parseCoreCommandLine(process.commandLine)
              return {
                ...process,
                fileName: process.fileName || parsed.fileName || programName,
                configFileName: process.configFileName || parsed.configFileName,
                rpcPortal: parsed.rpcPortal
              }
            })
        )
      } catch (error) {
        reject(error)
      }
      return
    }

    if (platform === 'windows') {
      // 新的 PowerShell 命令
      const psCommand = `\
        Get-CimInstance -ClassName Win32_Process -Filter "CommandLine LIKE '%${programName}%'" |\
        Select-Object @{N='name';E={$_.Caption}},\
                      @{N='commandLine';E={$_.CommandLine}},\
                      @{N='path';E={$_.ExecutablePath}},\
                      @{N='pid';E={$_.ProcessId}},\
                      @{N='memory';E={$_.WorkingSetSize}} |\
        ConvertTo-Json -Compress\
      `.trim()

      program = 'powershell'
      // 可选 ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCommand]
      args = ['-NoProfile', '-Command', psCommand]
      encoding = 'gbk'
    } else if (platform === 'linux') {
      // Linux 使用 ps 命令
      // 注意：管道符需要通过 shell 执行，所以使用 sh -c 包装整个命令
      const psCommand = `ps -eo comm,args,pid,rss | grep ${programName}`
      program = 'sh'
      args = ['-c', psCommand]
    } else {
      reject(new Error('Unsupported OS'))
      return
    }
    executeCmd(program, args, { encoding })
      .then((res) => {
        // Windows 返回 JSON；Unix ps 返回文本，需分支处理
        let result: any[] = []
        if (platform === 'windows') {
          try {
            const parsed = JSON.parse(res || '[]')
            result = Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
          } catch {
            result = []
          }
          result = result.filter((r) => r && r.name && !String(r.name).includes('powershell.exe'))
          if (result.length === 0) {
            resolve(processInfo)
            return
          }
          result.forEach((p) => {
            if (p.commandLine && String(p.commandLine).includes(programName)) {
              const parsedCmd = parseCoreCommandLine(p.commandLine)
              const process = {
                name: p.name,
                commandLine: p.commandLine,
                path: p.path,
                pid: parseInt(p.pid, 10) || 0,
                memory: parseInt(p.memory, 10) || 0,
                // 优先从 commandLine 解析真实配置文件名，兼容按 toml 名过滤的旧调用
                fileName: parsedCmd.fileName || programName,
                configFileName: parsedCmd.configFileName,
                rpcPortal: parsedCmd.rpcPortal
              }
              processInfo.push(process)
            }
          })
        } else if (platform === 'linux') {
          // 解析 Linux 的 ps 输出
          const lines = String(res || '')
            .trim()
            .split('\n')
          lines.forEach((line: string) => {
            const parts = line.trim().split(/\s+/)
            if (parts.length >= 4) {
              const [comm, ...argsParts] = parts
              const pidIndex = argsParts.findIndex((p) => !isNaN(parseInt(p, 10)))
              if (pidIndex > -1) {
                const commandLine = argsParts.slice(0, pidIndex).join(' ')
                const pid = argsParts[pidIndex]
                const rss = argsParts[pidIndex + 1]

                if (commandLine.includes(programName)) {
                  const parsedCmd = parseCoreCommandLine(commandLine)
                  const process = {
                    name: comm,
                    commandLine: commandLine,
                    path: comm, // ps 命令不直接提供可执行文件路径
                    pid: parseInt(pid, 10),
                    memory: parseInt(rss, 10) * 1024, // rss 单位是 KB
                    fileName: parsedCmd.fileName || programName,
                    configFileName: parsedCmd.configFileName,
                    rpcPortal: parsedCmd.rpcPortal
                  }
                  processInfo.push(process)
                }
              }
            }
          })
        }
        resolve(processInfo)
      })
      .catch((error) => {
        reject(error)
      })
  })
}

/**
 * 读取 Windows 服务当前的路径配置
 * 通过 PowerShell 同时读服务 ImagePath 与 Parameters 下的 Application/AppDirectory/AppParameters
 * @returns 服务不存在或读取失败时返回 undefined
 */
export const readServicePathConfig = async (
  serviceName: string
): Promise<ServicePathConfig | undefined> => {
  try {
    const command = buildServiceConfigQueryCommand(serviceName)
    const res: any = await executeCmd('powershell', ['-NoProfile', '-Command', command], {
      encoding: 'gbk'
    })
    const text = typeof res === 'string' ? res : res?.msg || ''
    const config = toServicePathConfig(safeJsonParse(text, null))
    if (!config) debug(`读取服务路径配置为空:${serviceName}`)
    return config
  } catch (e: any) {
    warn(`读取服务路径配置失败:${serviceName} ${JSON.stringify(e)}`)
    return undefined
  }
}

/**
 * 判断 nssm 命令是否执行成功
 * 注意:退出码非 0 一律视为失败(例如 nssm 在「服务已存在」时返回非 0),
 * 不能像旧逻辑那样把 code 1 当作安装成功
 */
export function isNssmOperationSucceeded(res: any): boolean {
  if (res === undefined || res === null) return false
  if (typeof res === 'object') return res.code === 0
  const text = String(res).trim()
  if (!text) return false
  // nssm 为中文版,错误提示可能因编码问题乱码,这里同时匹配中英文关键字
  if (/can't|cannot|failed|error|already exists|无法|失败|已存在|拒绝/i.test(text)) return false
  return true
}

/**
 * 检测服务是否存在
 * @param serviceName 服务名
 * @returns Promise<boolean> 是否存在
 */
export const checkServiceOnWindows = (serviceName: string): Promise<any> => {
  return new Promise(async (resolve) => {
    try {
      const args = ['status', serviceName]
      const res: any = await executeCmd(NSSM_NAME, args, { encoding: 'gbk' })
      // debug('检测服务:' + JSON.stringify(res))
      // Can't open service!\r\r\nOpenService(): The specified service does not exist as an installed service.
      if (res && (res.code! === 3 || res.includes('does not exist'))) {
        resolve(false)
        return
      }
      resolve(res)
    } catch (e: any) {
      // error('检测服务出错:' + JSON.stringify(e))
      resolve(false)
    }
  })
}
/*
# 无需确认移除服务：
nssm remove <servicename> confirm
# 管理服务：
nssm start <servicename>     # 启动服务
nssm stop <servicename>      # 停止服务
nssm restart <servicename>   # 重启服务
nssm status <servicename>    # 显示服务状态
nssm statuscode <servicename>   # 显示服务状态码
nssm rotate <servicename>    # 旋转服务日志
nssm processes <servicename> # 显示服务关联的进程
 */
/**
 * Windows 安装指定程序为系统服务
 * @param serviceName 服务名
 * @param args 程序参数
 * @param options 可选参数
 * @param options.username 运行服务的用户名（可选，不提供则使用 LocalSystem）
 * @param options.password 运行服务的用户密码（当提供 username 时必需）
 * @returns Promise<boolean> 是否成功
 */
export const installServiceOnWindows = async (
  serviceName: string,
  args: string,
  options?: { username?: string; password?: string; programPath?: string }
): Promise<boolean> => {
  // 路径一律基于「程序当前实际所在目录」计算,不使用历史安装路径
  const appDirectory = await getResourceDir()
  // Windows 需要 .exe 扩展名;默认安装 easytier-core,可通过 programPath 指定其他程序(如 easytier-web-embed)
  const corePath = options?.programPath || (await join(appDirectory, 'easytier-core.exe'))
  // shell 插件的命令作用域会把 'nssm' 解析为 $RESOURCE/resource/nssm.exe,
  // 即当前安装目录下的副本;期望值按同一规则计算,用于安装后回读校验
  const expectedNssmPath = await join(appDirectory, 'nssm.exe')
  // 期望写入服务的完整配置,安装完成后按此回读校验
  const expected: ServicePathConfig = {
    imagePath: expectedNssmPath,
    application: corePath,
    appDirectory,
    appParameters: args
  }
  try {
    info(`服务安装目录:${appDirectory}`)
    info(`服务目标程序:${corePath}`)
    info(`服务预期 nssm 路径:${expectedNssmPath}`)
    // 目标程序不存在时直接失败,避免注册出必然无法启动的服务
    if (!(await exists(corePath))) {
      error(`目标程序不存在,取消安装服务:${corePath}`)
      return false
    }

    // 已存在的服务可能来自旧安装目录;ImagePath/Application 只能由 install 写入,
    // 必须先移除再安装,否则会保留指向不存在目录的错误配置
    const current = await readServicePathConfig(serviceName)
    info(`服务当前配置:${JSON.stringify(current || null)}`)
    if (current) {
      if (isServiceConfigMatched(current, expected)) {
        info('服务已指向当前目录,无需重新安装')
        return true
      }
      info('服务配置与当前目录不一致,移除后重新安装')
      await executeCmd(NSSM_NAME, ['stop', serviceName], { encoding: 'gbk' })
      await executeCmd(NSSM_NAME, ['remove', serviceName, 'confirm'], { encoding: 'gbk' })
      if (await readServicePathConfig(serviceName)) {
        error(`移除旧服务失败,取消安装,避免生成指向旧目录的服务:${serviceName}`)
        return false
      }
    }

    // 注意:Tauri Command.create 会将每个数组元素作为独立参数传递,不需要手动添加引号
    // 引号只在通过 shell 解析字符串时需要
    const installResult: any = await executeCmd(
      NSSM_NAME,
      ['install', serviceName, `${corePath}`],
      {
        encoding: 'gbk'
      }
    )
    info(`安装服务结果:${JSON.stringify(installResult)}`)
    if (!isNssmOperationSucceeded(installResult)) {
      error(`创建服务失败,取消后续配置:${JSON.stringify(installResult)}`)
      return false
    }

    // 如果提供了用户名和密码,使用指定用户运行服务;否则使用 LocalSystem
    let objectNameArgs: string[]
    if (options?.username && options?.password) {
      objectNameArgs = [
        'set',
        serviceName,
        'ObjectName',
        `.\\${options.username}`,
        options.password
      ]
      info(`使用用户 ${options.username} 运行服务`)
    } else {
      objectNameArgs = ['set', serviceName, 'ObjectName', 'LocalSystem']
      info('使用 LocalSystem 运行服务')
    }

    const settings: string[][] = [
      ['set', serviceName, 'AppParameters', `${args}`],
      ['set', serviceName, 'AppDirectory', appDirectory],
      ['set', serviceName, 'AppExit', 'Default', 'Restart'],
      ['set', serviceName, 'Description', `EasyTier 组网,服务配置:${serviceName}`],
      ['set', serviceName, 'DisplayName', `EasyTier 组网 ${serviceName}`],
      objectNameArgs,
      ['set', serviceName, 'Start', 'SERVICE_AUTO_START'],
      ['set', serviceName, 'Type', 'SERVICE_WIN32_OWN_PROCESS']
    ]
    for (const setting of settings) {
      const res: any = await executeCmd(NSSM_NAME, setting, { encoding: 'gbk' })
      // 单项设置失败不立即中止,交由最终回读校验统一判定
      if (!isNssmOperationSucceeded(res)) {
        warn(`设置服务参数失败:${setting.slice(1, 3).join(' ')} ${JSON.stringify(res)}`)
      }
    }

    // 回读校验:确认服务确实指向当前安装目录,避免「提示安装成功但服务指向旧目录」
    const applied = await readServicePathConfig(serviceName)
    if (!isServiceConfigMatched(applied, expected)) {
      error(
        `服务路径校验失败,实际:${JSON.stringify(applied || null)},期望:${JSON.stringify(expected)}`
      )
      return false
    }
    info(`服务安装完成并已校验:${serviceName}`)
    return true
  } catch (e: any) {
    error(`安装服务失败:${e}`)
    return false
  }
}
/**
 * Windows 删除服务
 * @param serviceName 服务名
 * @returns Promise<boolean> 是否成功
 */
export const uninstallServiceOnWindows = (serviceName: string) => {
  return new Promise(async (resolve) => {
    try {
      const args = ['remove', serviceName, 'confirm']
      const res: any = await executeCmd(NSSM_NAME, args, { encoding: 'gbk' })
      info(`删除服务:${JSON.stringify(res)}`)
      if (res && (res.code! === 0 || res.includes('success'))) {
        resolve(true)
      } else {
        resolve(false)
      }
    } catch (e: any) {
      error(`删除服务出错:${e}`)
      resolve(false)
    }
  })
}
/**
 * Windows 启动服务
 * @param serviceName 服务名
 * @returns Promise<boolean> 是否成功
 */
export const startServiceOnWindows = (serviceName: string) => {
  return new Promise(async (resolve) => {
    try {
      const args = ['start', serviceName]
      await executeCmd(NSSM_NAME, args, { encoding: 'gbk' })
      await sleep(2000)
      const res = await checkServiceOnWindows(serviceName)
      info('启动服务:' + JSON.stringify(res))
      if (JSON.stringify(res).includes('SERVICE_STOPPED')) {
        resolve(false)
        return
      }
      resolve(true)
    } catch (e: any) {
      error('启动服务出错:', e)
      resolve(false)
    }
  })
}

/**
 * Windows 停止服务
 * @param serviceName 服务名
 * @returns Promise<boolean> 是否成功
 */
export const stopServiceOnWindows = (serviceName: string) => {
  return new Promise(async (resolve) => {
    try {
      const args = ['stop', serviceName]
      await executeCmd(NSSM_NAME, args, { encoding: 'gbk' })
      await sleep(2000)
      const res = await checkServiceOnWindows(serviceName)
      info('停止服务:' + JSON.stringify(res))
      if (JSON.stringify(res).includes('SERVICE_STOPPED')) {
        resolve(true)
        return
      }
      resolve(false)
    } catch (e: any) {
      error('停止服务出错:', e)
      resolve(false)
    }
  })
}

/**
 * 使用官方 easytier-cli 安装服务
 */
export const installServiceWithOfficialCli = async (
  _serviceName: string, // 注释：官方CLI不需要serviceName参数，但保留以兼容调用方
  configPath: string,
  configFileName: string,
  options: {
    description?: string
    displayName?: string
    disableAutostart?: boolean
  } = {}
) => {
  return new Promise(async (resolve) => {
    try {
      const appDirectory = await getResourceDir()
      const platform = await getPlatform()

      // Windows 需要 .exe 扩展名
      const coreFileName = platform === 'windows' ? 'easytier-core.exe' : 'easytier-core'
      const corePath = await join(appDirectory, coreFileName)

      // 构建命令参数
      const args = ['service', 'install']

      if (options.description) {
        args.push('--description', options.description)
      }

      if (options.displayName) {
        args.push('--display-name', options.displayName)
      }

      if (options.disableAutostart) {
        args.push('--disable-autostart')
      }

      // 注意：Tauri Command.create 会将每个数组元素作为独立参数传递，不需要手动添加引号
      args.push('--core-path', `${corePath}`)
      args.push('--service-work-dir', appDirectory)

      // 读取配置文件获取日志配置和 rpc_portal
      // v2.5.0 起 rpc_portal 不再从配置文件读取，需通过 --rpc-portal 命令行参数传递
      const { logDir, logLevel, logSize, logCount, rpcPortal, processArgs } =
        await getConfigFromFile(configFileName)

      // 构建服务运行时的参数
      // 格式: easytier-core --file-log-dir ./log --file-log-level info [--file-log-size n] [--file-log-count n] --config-file config.toml [--rpc-portal addr]
      const coreArgs = ['--file-log-dir', `${logDir}`, '--file-log-level', logLevel]
      appendFileLogLimitArgs(coreArgs, logSize, logCount)
      coreArgs.push(...processArgs)
      coreArgs.push('--config-file', `${configPath}`)
      args.push('--', ...coreArgs)

      // 如果配置了 rpc_portal，通过命令行参数传递
      if (rpcPortal) {
        args.push('--rpc-portal', rpcPortal)
      }

      // 执行安装
      const res: any = await executeCmd('easytier-cli', args, { encoding: 'gbk' })

      info(`官方CLI安装服务结果: ${JSON.stringify(res)}`)

      if (
        res &&
        (res.code === 0 ||
          res.code === undefined ||
          res.includes('success') ||
          res.includes('安装成功'))
      ) {
        resolve(true)
        return
      }
      resolve(false)
    } catch (e: any) {
      error(`官方CLI安装服务失败: ${e}`)
      resolve(false)
    }
  })
}

/**
 * 使用官方 easytier-cli 卸载服务
 */
export const uninstallServiceWithOfficialCli = async (_serviceName: string) => {
  return new Promise(async (resolve) => {
    try {
      const res: any = await executeCmd('easytier-cli', ['service', 'uninstall'], {
        encoding: 'gbk'
      })
      info(`官方CLI卸载服务结果: ${JSON.stringify(res)}`)

      if (
        res &&
        (res.code === 0 ||
          res.code === undefined ||
          res.includes('success') ||
          res.includes('卸载成功'))
      ) {
        resolve(true)
        return
      }
      resolve(false)
    } catch (e: any) {
      error(`官方CLI卸载服务失败: ${e}`)
      resolve(false)
    }
  })
}

/**
 * 使用官方 easytier-cli 检查服务状态
 */
export const checkServiceWithOfficialCli = async (_serviceName: string) => {
  return new Promise(async (resolve) => {
    try {
      const res: any = await executeCmd('easytier-cli', ['service', 'status'], { encoding: 'gbk' })

      // info(`官方CLI检查服务状态: ${JSON.stringify(res)}`)

      if (typeof res === 'string') {
        const lowerRes = res.toLowerCase()

        // 首先检查未安装状态（优先级最高）
        if (
          lowerRes.includes('not installed') ||
          lowerRes.includes('未安装') ||
          lowerRes.includes('does not exist') ||
          lowerRes.includes('不存在')
        ) {
          resolve(false) // 未安装
          return
        }

        // 检查运行状态
        if (
          lowerRes.includes('running') ||
          lowerRes.includes('运行') ||
          lowerRes.includes('started') ||
          lowerRes.includes('active')
        ) {
          resolve('SERVICE_RUNNING')
          return
        }

        // 检查停止状态
        if (
          lowerRes.includes('stopped') ||
          lowerRes.includes('停止') ||
          lowerRes.includes('inactive')
        ) {
          resolve('SERVICE_STOPPED')
          return
        }
      }

      // 检查返回对象的错误码
      if (res && typeof res === 'object') {
        // code 为 0 表示命令执行成功
        if (res.code === 0) {
          resolve('SERVICE_STOPPED')
          return
        }
        // 其他错误码表示服务不存在或命令失败
        if (res.code !== undefined && res.code !== 0) {
          resolve(false)
          return
        }
      }

      // 默认未安装
      resolve(false)
    } catch (e: any) {
      error(`官方CLI检查服务状态失败: ${e}`)
      resolve(false)
    }
  })
}

/**
 * 使用官方 easytier-cli 启动服务
 */
export const startServiceWithOfficialCli = async (serviceName: string) => {
  return new Promise(async (resolve) => {
    try {
      await executeCmd('easytier-cli', ['service', 'start'], { encoding: 'gbk' })
      await sleep(2000)

      const status = await checkServiceWithOfficialCli(serviceName)
      resolve(status === 'SERVICE_RUNNING')
    } catch (e: any) {
      error(`官方CLI启动服务失败: ${e}`)
      resolve(false)
    }
  })
}

/**
 * 使用官方 easytier-cli 停止服务
 */
export const stopServiceWithOfficialCli = async (serviceName: string) => {
  return new Promise(async (resolve) => {
    try {
      await executeCmd('easytier-cli', ['service', 'stop'], { encoding: 'gbk' })
      await sleep(2000)

      const status = await checkServiceWithOfficialCli(serviceName)
      resolve(status === 'SERVICE_STOPPED')
    } catch (e: any) {
      error(`官方CLI停止服务失败: ${e}`)
      resolve(false)
    }
  })
}

/**
 * 自动检测服务安装方式
 */
export const detectServiceInstallMethod = async (
  serviceName: string
): Promise<'nssm' | 'official' | 'none'> => {
  // 从 serviceName 中提取 configFileName (移除 'easytier-' 前缀)
  const configFileName = serviceName.replace(/^easytier-/, '')

  // 优先从 localStorage 读取保存的安装方式
  const SERVICE_CONFIG_PREFIX = 'service-config:'
  const savedConfigStr = localStorage.getItem(SERVICE_CONFIG_PREFIX + configFileName)

  if (savedConfigStr) {
    try {
      const savedConfig = JSON.parse(savedConfigStr)
      const savedMethod = savedConfig.installMethod

      // 如果有保存的安装方式，直接检查该方式的状态
      if (savedMethod === 'nssm') {
        const status = await checkServiceOnWindows(serviceName)
        if (status && status !== false) {
          return 'nssm'
        }
        // 如果服务已卸载，返回 none
        return 'none'
      } else if (savedMethod === 'official') {
        const status = await checkServiceWithOfficialCli(serviceName)
        if (status && status !== false) {
          return 'official'
        }
        // 如果服务已卸载，返回 none
        return 'none'
      }
    } catch (e) {
      // 解析失败，继续使用自动检测
      error(`解析服务配置失败: ${e}`)
    }
  }

  // 没有保存的配置，使用自动检测（向后兼容旧版本安装的服务）
  // 先检查 NSSM
  const nssmStatus = await checkServiceOnWindows(serviceName)
  if (nssmStatus && nssmStatus !== false) {
    return 'nssm'
  }

  // 再检查官方 CLI
  const officialStatus = await checkServiceWithOfficialCli(serviceName)
  if (officialStatus && officialStatus !== false) {
    return 'official'
  }

  return 'none'
}

export const replaceLastWithZero = (ip: string) => {
  return ip.substring(0, ip.lastIndexOf('.') + 1) + '0'
}
/**
 * Windows 检测路由是否存在
 * @param ip
 * @returns
 */
export const checkRouteOnWindows = async (ip: string) => {
  return new Promise(async (resolve) => {
    try {
      const res = await executeCmd('route', ['print', '-4', ip], { encoding: 'gbk' })
      if (res.includes(ip)) {
        resolve(true)
      } else {
        resolve(false)
      }
    } catch (e: any) {
      error('检测路由失败:', e)
      resolve(false)
    }
  })
}

/**
 * Windows 添加路由
 * @param ip
 * @returns
 */
export const addRouteOnWindows = async (ip: string) => {
  return new Promise(async (resolve) => {
    try {
      const res = await executeCmd('route', ['add', ip, 'mask', '255.255.255.255', '0.0.0.0'], {
        encoding: 'gbk'
      })
      if (res.includes('OK!')) {
        resolve(true)
      } else {
        resolve(false)
      }
    } catch (e: any) {
      error('添加路由失败:', e)
      resolve(false)
    }
  })
}

/**
 * Windows 删除路由
 * @param ip
 * @returns
 */
export const delRouteOnWindows = async (ip: string) => {
  return new Promise(async (resolve) => {
    try {
      const res = await executeCmd('route', ['delete', ip], { encoding: 'gbk' })
      if (res.includes('OK!')) {
        resolve(true)
      } else {
        resolve(false)
      }
    } catch (e: any) {
      error('删除路由失败:', e)
      resolve(false)
    }
  })
}

export const safeJsonParse = (str: string, fallback: any = {}) => {
  try {
    return str && str.trim() ? JSON.parse(str) : fallback
  } catch (e) {
    return fallback
  }
}

/**
 * 归一化 IP 用于归属比对（去掉 CIDR 后缀）
 */
export function normalizeIpForMatch(ip?: string | null): string {
  if (!ip) return ''
  return String(ip).split('/')[0].trim()
}

/**
 * 列出系统中 EasyTier 相关路由（Windows 优先 metric=9005）
 * @param metric 默认 9005，与 ET 组网注入路由一致
 */
export async function listSystemEtRoutes(metric: number = 9005): Promise<SystemEtRoute[]> {
  const platform = await getPlatform()
  try {
    if (platform === 'windows') {
      // Get-NetRoute 结构化输出更稳，失败再回退 route print
      const ps = `
        Get-NetRoute -AddressFamily IPv4 -ErrorAction SilentlyContinue |
          Where-Object { $_.RouteMetric -eq ${metric} } |
          Select-Object DestinationPrefix, NextHop, RouteMetric, InterfaceAlias |
          ConvertTo-Json -Compress
      `.trim()
      try {
        const res = await executeCmd('powershell', ['-NoProfile', '-Command', ps], {
          encoding: 'gbk'
        })
        const parsed = safeJsonParse(res, [])
        const rows = Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
        return rows
          .map((r: any) => ({
            destination: String(r.DestinationPrefix || '').trim(),
            nextHop: String(r.NextHop || '').trim(),
            metric: Number(r.RouteMetric) || metric,
            interfaceAlias: r.InterfaceAlias ? String(r.InterfaceAlias) : undefined,
            source: 'system' as const
          }))
          .filter((r) => r.destination)
      } catch (e) {
        warn(`Get-NetRoute 失败，回退 route print: ${String(e)}`)
        const text = await executeCmd('route', ['print', '-4'], { encoding: 'gbk' })
        return parseWindowsRoutePrint(String(text || ''), metric)
      }
    }

    if (platform === 'linux') {
      // 过滤 et/easytier 接口上的路由
      const res = await executeCmd('sh', ['-c', 'ip -4 -j route 2>/dev/null || ip -4 route'])
      try {
        const parsed = safeJsonParse(res, null)
        if (Array.isArray(parsed)) {
          return parsed
            .filter((r: any) => {
              const dev = String(r.dev || '')
              return /^(et|easytier)/i.test(dev) || Number(r.metric) === metric
            })
            .map((r: any) => ({
              destination: String(r.dst || r.destination || ''),
              nextHop: String(r.gateway || r.via || '0.0.0.0'),
              metric: Number(r.metric) || 0,
              interfaceAlias: r.dev ? String(r.dev) : undefined,
              source: 'system' as const
            }))
            .filter((r) => r.destination)
        }
      } catch {
        // fallthrough
      }
      return []
    }

    // macOS 等：暂返回空，后续可扩展
    return []
  } catch (e) {
    error(`获取系统 ET 路由失败: ${String(e)}`)
    return []
  }
}

/**
 * 解析 Windows `route print -4` 文本，筛选指定 metric
 */
function parseWindowsRoutePrint(text: string, metric: number): SystemEtRoute[] {
  const lines = text.split(/\r?\n/)
  const routes: SystemEtRoute[] = []
  // 典型列: Network Destination  Netmask  Gateway  Interface  Metric
  const re =
    /^\s*(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\S+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s*$/
  for (const line of lines) {
    const m = line.match(re)
    if (!m) continue
    const rowMetric = parseInt(m[5], 10)
    if (rowMetric !== metric) continue
    const dest = m[1]
    const mask = m[2]
    const gateway = m[3] === 'On-link' || m[3] === '在链路上' ? m[4] : m[3]
    const ifaceIp = m[4]
    routes.push({
      destination: maskToCidr(dest, mask),
      nextHop: gateway,
      metric: rowMetric,
      interfaceIp: ifaceIp,
      source: 'system'
    })
  }
  return routes
}

/**
 * 将点分掩码转为 CIDR 前缀长度字符串
 */
function maskToCidr(dest: string, mask: string): string {
  try {
    const parts = mask.split('.').map((x) => parseInt(x, 10))
    if (parts.length !== 4 || parts.some((n) => isNaN(n))) return dest
    let bits = 0
    for (const p of parts) {
      bits += p.toString(2).split('1').length - 1
    }
    return `${dest}/${bits}`
  } catch {
    return dest
  }
}

/**
 * 根据本机虚拟 IP 列表，为系统路由标注所属配置
 * @param routes 系统路由
 * @param localIpMap configFileName -> ipv4
 */
export function attachRouteOwnership(
  routes: SystemEtRoute[],
  localIpMap: Record<string, string>
): SystemEtRoute[] {
  const entries = Object.entries(localIpMap)
    .map(([name, ip]) => [name, normalizeIpForMatch(ip)] as const)
    .filter(([, ip]) => !!ip)

  return routes.map((r) => {
    const hop = normalizeIpForMatch(r.nextHop)
    const iface = normalizeIpForMatch(r.interfaceIp)
    let configFileName: string | undefined
    for (const [name, ip] of entries) {
      if (ip && (ip === hop || ip === iface)) {
        configFileName = name
        break
      }
    }
    return { ...r, configFileName }
  })
}
