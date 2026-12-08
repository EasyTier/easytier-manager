<script setup lang="tsx">
import RunModeHelpPopover from '@/components/RunModeHelpPopover.vue'
import {
  getWindowsConfigRuntime,
  queryWindowsSnapshot,
  requireDirectStart,
  requireDirectStop
} from '@/utils/windowsRuntime'
import type { RunMode, WindowsSnapshot } from '@/utils/windowsRuntimeModel'
import { CodeEditor } from '@/components/CodeEditor'
import { ContentWrap } from '@/components/ContentWrap'
import { Descriptions, DescriptionsSchema } from '@/components/Descriptions'
import { Dialog } from '@/components/Dialog'
import { CONFIG_PATH, LOG_PATH } from '@/constants/easytier'
import { useI18n } from '@/hooks/web/useI18n'
import { useEasyTierStore } from '@/store/modules/easytier'
import { useTrayStore } from '@/store/modules/trayStore'
import { extractAllPublicIPs, readTextReverse } from '@/utils/easyTierUtil'
import { clearETLogs, listTomlFiles, readFileContent } from '@/utils/fileUtil'
import {
  checkRouteOnWindows,
  executeCmd,
  getRunningProcesses,
  killProcessDetailed,
  listRunningCoreInstances,
  normalizeRpcPortal,
  replaceLastWithZero,
  runEasyTierCli,
  runEasyTierCore,
  safeJsonParse
} from '@/utils/shellUtil'
import { getOsType, notify, sleep } from '@/utils/sysUtil'
import {
  ArrowDown,
  CopyDocument,
  Link,
  Monitor,
  Platform,
  QuestionFilled,
  Setting
} from '@element-plus/icons-vue'
import { invoke } from '@tauri-apps/api/core'
import { attachConsole, error, info } from '@tauri-apps/plugin-log'
import { Command } from '@tauri-apps/plugin-shell'
import { useClipboard } from '@vueuse/core'
import {
  ElButton,
  ElMessage,
  ElMessageBox,
  ElNotification,
  ElOption,
  ElSelect,
  ElTree,
  type NotificationHandle
} from 'element-plus'
import * as toml from 'smol-toml'
import { computed, onActivated, onDeactivated, onMounted, reactive, ref, unref, watch } from 'vue'
// 启用 TargetKind::Webview 后，这个函数将把日志打印到浏览器控制台
attachConsole()
// 与路由 KeepAlive 的 include 匹配，保证工作台页面被缓存
defineOptions({ name: 'UserIndex' })
const { t } = useI18n()
const easyTierStore = useEasyTierStore()
const trayStore = useTrayStore()
const logDialogVisible = ref(false)
const descriptionCollapse = ref(false)
const isStarting = ref(false)
const isStopping = ref(false)
const isInitializing = ref(false)
const logData = ref('')
// 按配置名记录启动前被关闭自动跃点的网卡，避免多配置切换时停止 B 配置误恢复 A 配置的网卡
const disabledAutoMetricAdapters = ref<Record<string, string>>({})
const MonacoEditRef = ref()
const wordWrap = ref('off')
const nodeInfo = ref<any>({})
/** 出口查询独立于实例状态，内核轮询及实例切换不覆盖本机查询快照。 */
const egressIp = ref<{ ip: string; family: string; source: string; checkedAt: number } | null>(null)
const egressLoading = ref(false)
const egressError = ref('')

/** 仅响应用户点击，保留上次成功结果并明确显示刷新失败。 */
async function refreshEgressIp() {
  if (egressLoading.value) return
  egressLoading.value = true
  egressError.value = ''
  try {
    egressIp.value = await invoke('query_egress_ip')
  } catch (error) {
    egressError.value = String(error)
  } finally {
    egressLoading.value = false
  }
}
const peerInfo = ref<PeerInfo[]>([])
const isNodeInfoLooping = ref(false)
const isPeerInfoLooping = ref(false)
const treeEl = ref<typeof ElTree>()
// const dialogTitle = ref('') // 未使用的变量，已注释
const currentNodeKey = ref<RunningItem>({
  configFileName: ''
})
const currentConfigCache = ref<EasyTierConfig | null>(null)
const isWindows = getOsType() === 'windows'
const runMode = ref<RunMode>('unknown')
/** 刷新当前选中配置在 Windows 下的运行方式，可选复用已采集快照避免重复扫描。 */
const refreshRunMode = async (existingSnapshot?: WindowsSnapshot) => {
  if (isWindows && currentNodeKey.value.fileName) {
    const selected = currentNodeKey.value.fileName
    const state = await getWindowsConfigRuntime(selected, existingSnapshot)
    if (selected === currentNodeKey.value.fileName) runMode.value = state.mode
  }
}
watch(
  () => currentNodeKey.value.fileName,
  () => {
    runMode.value = 'unknown'
    void refreshRunMode()
  }
)
const isMacos = getOsType() === 'macos'
const currentDepartment = ref('')
const tableRowClassName = ({ rowIndex }: { row: any; rowIndex: number }) => {
  if (rowIndex === 1) {
    return 'warning-row'
  } else if (rowIndex === 3) {
    return 'success-row'
  }
  return ''
}

const nodeInfoSchema = reactive<DescriptionsSchema[]>([
  {
    field: 'hostname',
    label: t('easytier.hostname')
  },
  {
    field: 'version',
    label: t('easytier.version')
  },
  {
    field: 'ipv4_addr',
    label: t('easytier.ipv4Vir')
  },
  {
    field: 'stun_info.public_ip[0]',
    label: t('easytier.ipPublic')
  },
  {
    field: 'stun_info.udp_nat_type',
    label: t('easytier.nat_type')
  },
  {
    field: 'egress_ip',
    label: '出口 IP',
    slots: {
      default: () => (
        <div class="flex flex-col gap-6px" aria-live="polite">
          <div class="flex items-center flex-wrap gap-8px">
            <span class="break-all">{egressIp.value?.ip || '未查询'}</span>
            <ElButton size="small" loading={egressLoading.value} onClick={refreshEgressIp}>
              {egressIp.value ? '刷新' : '获取'}
            </ElButton>
          </div>
          <span class="text-12px text-[var(--el-text-color-secondary)]">
            {egressIp.value
              ? `${egressIp.value.family} · ${egressIp.value.source} · ${new Date(egressIp.value.checkedAt).toLocaleTimeString()}`
              : '本机系统路由出口，不使用应用代理'}
          </span>
          {egressError.value && (
            <span class="text-12px text-[var(--el-color-danger)]">
              更新失败：{egressError.value}
              {egressIp.value ? '（显示上次结果）' : ''}
            </span>
          )}
        </div>
      )
    }
  }
  // {
  //   field: 'proxy_cidrs',
  //   label: t('easytier.proxy_network')
  // },
  // {
  //   field: 'listeners',
  //   label: t('easytier.listeners')
  // }
])
const delayColorMap = [
  { index: 0, min: 0, max: 10, color: 'green' },
  { index: 1, min: 10, max: 80, color: '#45b458' },
  { index: 2, min: 80, max: 150, color: '#71d481' },
  { index: 3, min: 150, max: 250, color: '#fdc44d' },
  { index: 4, min: 250, max: 350, color: '#fd884d' },
  { index: 5, min: 350, max: Infinity, color: 'red' }
]

// 所有可选列配置（除固定列外）
const optionalColumns = ref([
  { prop: 'rx_bytes', label: 'easytier.rx_bytes' },
  { prop: 'tx_bytes', label: 'easytier.tx_bytes' },
  { prop: 'nat_type', label: 'easytier.nat_type' },
  { prop: 'loss_rate', label: 'easytier.loss_rate' },
  { prop: 'tunnel_proto', label: 'easytier.tunnel_proto' },
  { prop: 'version', label: 'easytier.version' }
])

// 计算实际显示的动态列
const visibleDynamicColumns = computed(() => {
  return optionalColumns.value.filter((col) => easyTierStore.selectedColumns.includes(col.prop))
})

watch(
  () => currentDepartment.value,
  (val) => {
    unref(treeEl)!.filter(val)
  }
)
watch(
  () => peerInfo.value,
  (val) => {
    if (val.length > 1 && !easyTierStore.stopSetRoute) {
      setExitRoute(val)
    }
  }
)
const getActiveNetworkAdapter = async () => {
  try {
    const res = await executeCmd(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        'Get-NetIPConfiguration | Where-Object {$_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq "Up" -and $_.NetAdapter.Name -notlike "et*" -and $_.NetAdapter.Name -notlike "easytier*"} | Sort-Object -Property InterfaceMetric | Select-Object -First 1 -ExpandProperty NetAdapter | Select-Object -ExpandProperty Name'
      ],
      { encoding: 'gbk' }
    )
    const adapterName = typeof res === 'string' ? res.trim() : ''
    return adapterName || null
  } catch (e) {
    error(`获取上网网卡失败:${String(e)}`)
    return null
  }
}

const disableAutoMetric = async (adapterName: string) => {
  try {
    await executeCmd(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Set-NetIPInterface -InterfaceAlias "${adapterName}" -AutomaticMetric Disabled -InterfaceMetric 1`
      ],
      { encoding: 'gbk' }
    )
    return true
  } catch (e) {
    error(`关闭网卡自动跃点失败:${String(e)}`)
    return false
  }
}

const enableAutoMetric = async (adapterName: string) => {
  try {
    await executeCmd(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Set-NetIPInterface -InterfaceAlias "${adapterName}" -AutomaticMetric Enabled`
      ],
      { encoding: 'gbk' }
    )
    return true
  } catch (e) {
    error(`开启网卡自动跃点失败:${String(e)}`)
    return false
  }
}

const getCurrentConfig = async () => {
  if (currentConfigCache.value) return currentConfigCache.value
  try {
    if (!currentNodeKey.value.fileName) return null
    const fileNameAtRequest = currentNodeKey.value.fileName
    const dataConfig = (await readFileContent(
      `${CONFIG_PATH}/${currentNodeKey.value.fileName}`
    )) as string
    if (!dataConfig) return null
    const parsed = toml.parse(dataConfig) as unknown as EasyTierConfig
    // 读取期间发生了配置切换，丢弃旧请求结果，避免错误配置文件被缓存
    if (currentNodeKey.value.fileName !== fileNameAtRequest) {
      return null
    }
    currentConfigCache.value = parsed
    return parsed
  } catch (e) {
    error(`读取配置失败:${String(e)}`)
    return null
  }
}

const setExitRoute = async (val) => {
  const parseValue = await getCurrentConfig()
  if (!parseValue) {
    easyTierStore.stopSetRoute = true
    return
  }

  const retryGet = async (fn: () => Promise<string | boolean | undefined | null>) => {
    const maxRetry = 10
    for (let i = 0; i < maxRetry; i++) {
      const res = await fn()
      if (res) return res
      await sleep(2000)
    }
    return null
  }

  const getDefaultGateway = async () => {
    try {
      const res = await executeCmd('powershell', [
        '-NoProfile',
        '-Command',
        // '(Get-NetIPConfiguration | Where-Object {$_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -ne "Disconnected"} | Select-Object -First 1 -ExpandProperty IPv4DefaultGateway).NextHop'
        'Get-NetIPConfiguration | Where-Object {$_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq "Up" -and $_.NetAdapter.Name -notlike "et*" -and $_.NetAdapter.Name -notlike "easytier*"} | Sort-Object -Property InterfaceMetric | Select-Object -First 1 -ExpandProperty IPv4DefaultGateway | Select-Object -ExpandProperty NextHop'
      ])
      const match = typeof res === 'string' ? res.match(/\d+\.\d+\.\d+\.\d+/) : null
      return match ? match[0] : null
    } catch (e) {
      error(`获取网关失败:${String(e)}`)
      return null
    }
  }

  const getPublicIps = async () => {
    const maxRetry = 5
    for (let i = 1; i <= maxRetry; i++) {
      await getLog()
      const res = await extractAllPublicIPs(readTextReverse(logData.value, i * 200))
      if (res && res.length > 0) {
        logData.value = ''
        return res
      }
      await sleep(2000)
    }
    return null
  }

  const addRouteSeq = async (
    method: string,
    target: string,
    mask: string,
    gateway: string,
    metric: number
  ) => {
    const args = [method, target, 'mask', mask, gateway, 'metric', String(metric)]
    await executeCmd('route', args, { encoding: 'gbk' })
  }

  if (val && parseValue.config_exit_nodes_route && parseValue.exit_nodes.length > 0) {
    const localNode = peerInfo.value.find((value) => value.cost === '本机')
    if (localNode) {
      const exitNodeIp = parseValue.exit_nodes[0]?.split('/')?.[0]
      const gatewayResult = await retryGet(getDefaultGateway)
      const gateway = typeof gatewayResult === 'string' ? gatewayResult : null

      const waitHolePunching = async () => {
        const hp = parseValue.flags.disable_udp_hole_punching
        const exitNode = peerInfo.value.find((value) => value.ipv4 === exitNodeIp)
        if (!hp && exitNode?.cost == '直连') {
          // p2p
          return true
        }
        if (hp && exitNode?.cost == '中转') {
          // relay
          return true
        }
        return false
      }

      const waitHole = await retryGet(waitHolePunching)
      const publicIps = await getPublicIps()

      const canSet = Boolean(exitNodeIp && gateway && publicIps?.length && waitHole === true)

      if (
        canSet &&
        exitNodeIp &&
        gateway &&
        publicIps &&
        (await checkRouteOnWindows(localNode.ipv4))
      ) {
        let exitRouteExists = false
        for (let i = 0; i < 10; i++) {
          if (await checkRouteOnWindows(replaceLastWithZero(exitNodeIp))) {
            exitRouteExists = true
            break
          }
          await sleep(2000)
        }
        if (!exitRouteExists) {
          easyTierStore.stopSetRoute = true
          return
        }
        await addRouteSeq('change', '0.0.0.0', '0.0.0.0', gateway, 30)
        // 按顺序依次添加路由，之间不跳过
        for (const publicIp of publicIps) {
          await addRouteSeq('add', publicIp, '255.255.255.255', gateway, 1)
        }
        await addRouteSeq('add', '0.0.0.0', '0.0.0.0', exitNodeIp, 5)
      }
    }
  }
  easyTierStore.stopSetRoute = true
}

// 从easyTierStore.runningList 同步 runningTag
const runningTag = computed(() => {
  if (isWindows) return runMode.value === 'direct' || runMode.value === 'service'
  return easyTierStore.runningList.some(
    (i) => i.configFileName === currentNodeKey.value.configFileName
  )
})
// 综合状态：loading = 正在启动、正在停止或正在初始化
const isLoading = computed(() => isStarting.value || isStopping.value || isInitializing.value)

/** 融合式状态胶囊的语义风格（区分加载/未知/直接运行/Windows 服务/未运行） */
const statusPillTheme = computed(() => {
  if (isLoading.value) return 'warning'
  if (isWindows && runMode.value === 'unknown') return 'warning'
  if (isWindows && runMode.value === 'service') return 'service'
  if (runningTag.value) return 'success'
  return 'idle'
})

/** 融合式状态胶囊的主状态文案 */
const statusMainText = computed(() => {
  if (isStarting.value) return t('runtime.startingTitle') + '...'
  if (isStopping.value) return t('runtime.stoppingTitle') + '...'
  if (isInitializing.value) return t('common.loading')
  if (isWindows && runMode.value === 'unknown') return t('runtime.unknown')
  return runningTag.value ? t('easytier.running') : t('easytier.stopping')
})

/** 仅在 Windows 且处于运行态时展示运行方式后缀，避免“未运行 · 未运行”重复 */
const statusModeSuffix = computed(() => {
  if (!isWindows || isLoading.value) return ''
  if (runMode.value === 'direct' || runMode.value === 'service') {
    return t('runtime.' + runMode.value)
  }
  return ''
})

/** 运行按钮因服务模式或状态未知被禁用时的提示文案 */
const startDisabledTip = computed(() => {
  if (!isWindows || isLoading.value) return ''
  if (runMode.value === 'service') return t('runtime.startServiceDisabledTip')
  if (runMode.value === 'unknown') return t('runtime.unknownBlocked')
  return ''
})

/** 停止按钮因服务模式或状态未知被禁用时的提示文案 */
const stopDisabledTip = computed(() => {
  if (!isWindows || isLoading.value) return ''
  if (runMode.value === 'service') return t('runtime.stopServiceDisabledTip')
  if (runMode.value === 'unknown') return t('runtime.unknownBlocked')
  return ''
})
const openMacTerminal = async (action: 'ping' | 'telnet' | 'ssh', host: string, port?: number) => {
  try {
    await invoke('open_terminal_macos', { action, host, port })
  } catch (e) {
    error(`打开 macOS Terminal 失败:${String(e)}`)
    ElMessage.error('无法打开 Terminal，请检查系统自动化权限')
  }
}
const handlePing = async (ip: string) => {
  if (!ip || ip === '服务器') return
  if (isMacos) {
    await openMacTerminal('ping', ip)
    return
  }
  if (isWindows) {
    await Command.create('cmd', ['/c', 'start', 'cmd', '/k', `ping ${ip}`]).spawn()
  }
}

const handleRDP = async (ip: string) => {
  if (!ip) return
  // mstsc /v:<ip>
  await Command.create('mstsc', [`/v:${ip}`]).spawn()
}

const telnetDialogVisible = ref(false)
const telnetPort = ref('22')
const currentTelnetIp = ref('')

const handleTelnet = (ip: string) => {
  if (!ip || ip === '服务器') return
  currentTelnetIp.value = ip
  telnetPort.value = '22'
  telnetDialogVisible.value = true
}

const executeTelnet = async () => {
  const port = telnetPort.value.trim()
  if (!port) {
    ElMessage.warning('请输入端口号')
    return
  }
  const portNumber = Number(port)
  if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
    ElMessage.warning('请输入 1-65535 之间的端口号')
    return
  }
  telnetDialogVisible.value = false
  if (isMacos) {
    await openMacTerminal('telnet', currentTelnetIp.value, portNumber)
    return
  }
  await Command.create('cmd', [
    '/c',
    'start',
    'cmd',
    '/k',
    `telnet ${currentTelnetIp.value} ${port}`
  ]).spawn()
}

const setQuickPort = (port: string) => {
  telnetPort.value = port
}

const handleSSH = async (ip: string) => {
  if (!ip || ip === '服务器') return
  if (isMacos) {
    await openMacTerminal('ssh', ip)
    return
  }
  if (isWindows) {
    await Command.create('cmd', ['/c', 'start', 'cmd', '/k', `ssh root@${ip}`]).spawn()
  }
}

/** 直接启动 Xshell，由客户端处理认证。 */
const handleXshell = async (ip: string) => {
  if (!ip || ip === '服务器') return
  try {
    await invoke('open_xshell', { host: ip, path: easyTierStore.xshellPath })
  } catch (e) {
    ElMessage.error(`无法启动 Xshell：${String(e)}`)
  }
}

/** 在 NyaTerm 中打开所选节点，由客户端处理 SSH 认证。 */
const handleNyaTerm = async (ip: string) => {
  if (!ip || ip === '服务器') return
  try {
    await invoke('open_nyaterm', { host: ip, path: easyTierStore.nyaTermPath })
  } catch (e) {
    ElMessage.error(`无法启动 NyaTerm：${String(e)}`)
  }
}

watch(
  [() => runningTag.value, () => nodeInfo.value],
  ([running, info]) => {
    if (running && info && info.ipv4_addr) {
      trayStore.setTrayTooltip(
        `状态: 运行中\n配置: ${currentNodeKey.value.configFileName}\nIP: ${info.ipv4_addr}`
      )
    } else if (running) {
      trayStore.setTrayTooltip(`状态: 运行中\n配置: ${currentNodeKey.value.configFileName}`)
    } else {
      trayStore.setTrayTooltip('状态: 未运行')
    }
  },
  { immediate: true, deep: true }
)

const getConfigList = async () => {
  try {
    const fileList = await listTomlFiles()
    const current = easyTierStore.configList
    if (current.length === fileList.length && fileList.every((f, i) => f === current[i].fileName))
      return
    const existing = new Map(current.map((item) => [item.fileName, item]))
    easyTierStore.setConfigList(
      fileList.map(
        (f) => existing.get(f) ?? { configFileName: f.replace('.toml', ''), fileName: f }
      )
    )
  } catch (e) {
    error(`获取配置异常${e}`)
  }
}

const routeCost = (cost: string) => {
  switch (cost) {
    case 'p2p':
      return t('easytier.direct')
    case 'Local':
      return t('easytier.local')
    default:
      return t('easytier.relay')
  }
}
const getNatType = (natType: any) => {
  /*
  Unknown = 0;
  OpenInternet = 1;
  NoPAT = 2;
  FullCone = 3;
  Restricted = 4;
  PortRestricted = 5;
  Symmetric = 6;
  SymUdpFirewall = 7;
  SymmetricEasyInc = 8;
  SymmetricEasyDec = 9;
  */
  switch (natType) {
    case 3:
    case 'FullCone':
      return t('easytier.fullCone')
    case 4:
    case 'Restricted':
      return t('easytier.restricted')
    case 5:
    case 'PortRestricted':
      return t('easytier.portRestricted')
    case 6:
    case 'Symmetric':
      return t('easytier.symmetric')
    case 0:
    case 'Unknown':
      return t('easytier.unknown')
    case 1:
    case 'OpenInternet':
      return t('easytier.openInternet')
    case 2:
    case 'NoPAT':
      return t('easytier.noPAT')
    case 7:
    case 'SymUdpFirewall':
      return 'SymUdpFirewall'
    case 8:
    case 'SymmetricEasyInc':
      return 'SymmetricEasyInc'
    case 9:
    case 'SymmetricEasyDec':
      return 'SymmetricEasyDec'
    default:
      return natType
  }
}
// 工作台轮询世代号：每次新的轮询请求或配置切换时递增，旧循环据此退出并丢弃在途结果
let nodeInfoGeneration = 0
let peerInfoGeneration = 0
let workbenchActive = true
/** 配置切换/跳转时递增全部轮询世代，使旧循环立即失效 */
const bumpLoopsGeneration = () => {
  nodeInfoGeneration++
  peerInfoGeneration++
  isNodeInfoLooping.value = false
  isPeerInfoLooping.value = false
}

const getNodeInfo = async () => {
  const generation = nodeInfoGeneration
  if (!workbenchActive || isNodeInfoLooping.value) return
  isNodeInfoLooping.value = true
  const configAtStart = currentNodeKey.value.configFileName
  try {
    const maxRetry = 10
    let retryTime = 1
    let isFirstRun = true
    while (!easyTierStore.stopLoop || isFirstRun) {
      if (retryTime >= maxRetry) {
        break
      }
      if (generation !== nodeInfoGeneration) break
      if (!isFirstRun && !easyTierStore.stopLoop) {
        await sleep(10000)
      }
      if (easyTierStore.stopLoop && !isFirstRun) break
      if (generation !== nodeInfoGeneration) break
      isFirstRun = false

      const config = await getCurrentConfig()
      if (!config || generation !== nodeInfoGeneration) break
      const rpcPortal = normalizeRpcPortal(config?.rpc_portal)
      const cliArgs = ['-p', rpcPortal, '--output', 'json', 'node']
      const res = await runEasyTierCli(cliArgs)
      // CLI 在途期间发生配置切换/新轮询请求，丢弃旧结果避免覆盖新世代数据
      if (generation !== nodeInfoGeneration) break
      if (res?.code === 403) {
        easyTierStore.setStopLoop(true)
        break
      }
      const parsed = safeJsonParse(res, null)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        retryTime++
        continue
      }
      nodeInfo.value = parsed
      // 同步到 store 缓存
      easyTierStore.cachedNodeInfo = nodeInfo.value
      // 按配置名分桶写入多网络缓存，供切配置/运行总览恢复对应数据
      easyTierStore.setNetworkStatusCache(configAtStart, {
        nodeInfo: { ...nodeInfo.value },
        updatedAt: Date.now()
      })
      if (
        nodeInfo.value['ipv4_addr'] &&
        nodeInfo.value['stun_info'] &&
        nodeInfo.value['stun_info']['udp_nat_type'] &&
        nodeInfo.value['stun_info']['public_ip'] &&
        nodeInfo.value['stun_info']['public_ip'].length > 0
      ) {
        retryTime = maxRetry
      }
      if (nodeInfo.value['ipv4_addr']) {
        nodeInfo.value['stun_info']['udp_nat_type'] = getNatType(
          nodeInfo.value['stun_info']['udp_nat_type']
        )
      }
      // 获取节点信息成功后，尝试刷新节点列表
      getPeerInfo()
      if (easyTierStore.stopLoop) break
    }
  } finally {
    if (generation === nodeInfoGeneration) isNodeInfoLooping.value = false
  }
}
const getPeerInfo = async () => {
  const generation = peerInfoGeneration
  if (!workbenchActive || isPeerInfoLooping.value) return
  isPeerInfoLooping.value = true
  const configAtStart = currentNodeKey.value.configFileName
  try {
    let isFirstRun = true
    let retryTime = 1
    while (!easyTierStore.stopLoop || isFirstRun) {
      if (retryTime > 5) {
        break
      }
      if (generation !== peerInfoGeneration) break
      // 如果不是第一次运行，则等待。第一次运行如果是启动后恢复状态，不需要等待太久
      if (!isFirstRun && !easyTierStore.stopLoop) {
        await sleep(easyTierStore.refreshInterval * 1000)
      } else if (!isFirstRun && easyTierStore.stopLoop) {
        // 如果已停止且不是第一次运行，直接退出
        break
      } else {
        // 第一次运行稍微等一下核心程序响应
        await sleep(1000)
      }
      if (easyTierStore.stopLoop && !isFirstRun) break
      if (generation !== peerInfoGeneration) break
      isFirstRun = false

      if (!currentNodeKey.value.configFileName) {
        break
      }

      const data = await getCurrentConfig()
      if (!data || generation !== peerInfoGeneration) {
        break
      }
      const res = await runEasyTierCli([
        '-p',
        normalizeRpcPortal(data.rpc_portal),
        '--output',
        'json',
        'peer'
      ])
      // CLI 在途期间发生配置切换/新轮询请求，丢弃旧结果避免覆盖新世代数据
      if (generation !== peerInfoGeneration) break
      if (res?.code === 403) {
        easyTierStore.setStopLoop(true)
        easyTierStore.removeRunningList(currentNodeKey.value.configFileName)
        break
      }
      const rows = safeJsonParse(res, null)
      if (!Array.isArray(rows)) {
        retryTime++
        continue
      } else {
        retryTime = 0
      }
      // peerInfo.value = parsePeerInfo(res)
      // 总览按原始 cost 统计直连数量，工作台只在展示副本上翻译字段。
      peerInfo.value = rows.map((row) => ({ ...row }))
      const filter = peerInfo.value.filter((value) => value.ipv4 && value.cost !== 'Local')
      const filter1 = peerInfo.value.filter(
        (value) => value.ipv4 && value.cost !== 'Local' && value.cost === 'p2p'
      )
      peerInfo.value.forEach((value) => {
        if (value.ipv4 && value.ipv4.includes('/')) {
          value.ipv4 = value.ipv4.split('/')[0]
        }
        if (value.hostname && value.hostname.includes('PublicServer_')) {
          value.hostname = value.hostname.replace('PublicServer_', '')
          value.ipv4 = '服务器'
        }
        value.cost = routeCost(value.cost)
        value.nat_type = getNatType(value.nat_type)
        value.delayColor = getDelayColor(value.lat_ms)
      })
      // 同步到 store 缓存
      easyTierStore.cachedPeerInfo = [...peerInfo.value]
      // 按配置名分桶写入多网络缓存，供切配置/运行总览恢复对应数据
      easyTierStore.setNetworkStatusCache(configAtStart, {
        peerInfo: rows,
        updatedAt: Date.now()
      })
      if (
        easyTierStore.p2pNotifySetting &&
        easyTierStore.p2pNotify &&
        filter.length > 0 &&
        filter1.length > 0 &&
        filter.length === filter1.length
      ) {
        notify('EasyTier 管理器', '恭喜你，全部节点建立 P2P 连接！🎉🎉')
        // 只通知一次
        easyTierStore.setP2pNotify(false)
      }
      if (easyTierStore.stopLoop) break
    }
  } finally {
    if (generation === peerInfoGeneration) isPeerInfoLooping.value = false
  }
}
/**
 * 同步运行列表：优先扫描全部 core 实例（按 commandLine 识别配置）。
 * Windows 下在单次快照内同时计算当前配置 runMode 与全量实例列表，避免双次 PowerShell CIM 扫描。
 */
const updateRunningList = async (res?: any, existingSnapshot?: WindowsSnapshot) => {
  // 优先使用全量实例扫描，避免多开时只查到当前配置
  if (!res) {
    try {
      const snapshot = isWindows ? existingSnapshot || (await queryWindowsSnapshot()) : undefined
      await refreshRunMode(snapshot)
      const instances = await listRunningCoreInstances(
        snapshot ? { windowsSnapshot: snapshot } : undefined
      )
      const newList: RunningItem[] = instances.map((item) => ({
        configFileName: item.configFileName,
        fileName: item.fileName,
        pid: item.pid,
        rpcPortal: item.rpcPortal,
        commandLine: item.commandLine,
        runMode: item.runMode
      }))
      easyTierStore.setRunningList(newList)
      // 返回与旧逻辑兼容的结构（含 fileName）
      return instances.map((item) => ({
        fileName: item.fileName,
        pid: item.pid,
        configFileName: item.configFileName,
        rpcPortal: item.rpcPortal
      }))
    } catch (e) {
      if (isWindows) {
        runMode.value = 'unknown'
        throw e
      }
      error(`扫描运行实例失败，回退旧逻辑: ${String(e)}`)
      res = await getRunningProcesses(currentNodeKey.value.fileName!)
    }
  } else {
    await refreshRunMode(existingSnapshot)
  }
  // 构建新的列表，然后一次性替换，避免先清空导致 runningTag 短暂为 false
  const newList: RunningItem[] = []
  if (res && res.length > 0) {
    res.forEach((item: any) => {
      const fileName = item.fileName || item.configFileName
      const configFileName =
        item.configFileName || (fileName ? String(fileName).replace(/\.toml$/i, '') : '')
      if (!configFileName) return
      newList.push({
        configFileName,
        fileName: fileName?.endsWith?.('.toml') ? fileName : `${configFileName}.toml`,
        pid: item.pid,
        rpcPortal: item.rpcPortal,
        commandLine: item.commandLine
      })
    })
  }
  easyTierStore.setRunningList(newList)
  return res || []
}

/**
 * 应用从运行总览跳转过来的待选配置
 */
const applyPendingWorkbenchConfig = () => {
  const pending = easyTierStore.consumePendingWorkbenchConfig()
  if (!pending?.configFileName) return false
  // 跳转切换配置：递增轮询世代，旧循环与在途 CLI 结果立即失效
  bumpLoopsGeneration()
  currentNodeKey.value = {
    configFileName: pending.configFileName,
    fileName: pending.fileName || `${pending.configFileName}.toml`,
    pid: pending.pid,
    rpcPortal: pending.rpcPortal
  }
  currentConfigCache.value = null
  return true
}
/** 恢复指定配置在启动前关闭的网卡自动跃点。 */
const restoreAutoMetricForConfig = async (configFileName?: string) => {
  if (!configFileName) return
  const adapterName = disabledAutoMetricAdapters.value[configFileName]
  if (!adapterName) return
  try {
    await enableAutoMetric(adapterName)
    delete disabledAutoMetricAdapters.value[configFileName]
  } catch (e) {
    error(`恢复自动跃点失败(${configFileName}):${String(e)}`)
  }
}

/** 启动当前选中的配置，并在手动触发时立即给出初始进度通知。 */
const startAction = async (automatic: boolean | MouseEvent = false) => {
  // 全平台统一防重入：避免并发启动在 macOS 上重复触发 root helper 授权框或在 Windows 上重复拉起内核
  if (isStarting.value || isStopping.value) return
  const targetConfig: RunningItem = { ...currentNodeKey.value }
  const targetFileName =
    targetConfig.fileName ||
    (targetConfig.configFileName ? `${targetConfig.configFileName}.toml` : '')
  if (!targetConfig.configFileName || !targetFileName) {
    if (automatic !== true) {
      ElMessage.warning('请先选择配置')
    }
    return
  }

  const auto = automatic === true
  isStarting.value = true
  let startNotice: NotificationHandle | null = null
  let notifiedExitRoute = false
  let disabledMetricByThisRun = false

  try {
    // 手动点击时立即弹出初始通知，避免在 Windows 状态扫描或读配置期间出现无反馈空白
    if (!auto) {
      notifiedExitRoute = Boolean(isWindows && currentConfigCache.value?.config_exit_nodes_route)
      startNotice = ElNotification({
        title: t('runtime.startingTitle'),
        message: notifiedExitRoute
          ? t('runtime.startingWithRouteMessage')
          : t('runtime.startingMessage'),
        type: 'info',
        duration: notifiedExitRoute ? 10000 : 6000
      })
    }

    if (isWindows) {
      try {
        await requireDirectStart(targetFileName, auto)
      } catch (e) {
        startNotice?.close()
        ElMessage.warning(t((e as Error).message))
        await refreshRunMode()
        return
      }
    }
    info(`开始运行配置:${targetFileName}`)

    const currentConfig = await getCurrentConfig()
    const needsExitRoute = Boolean(isWindows && currentConfig?.config_exit_nodes_route)

    // 自动启动校验通过后再弹提示，或当未命中缓存但配置开启出口路由时升级为 10 秒提示
    if (!startNotice) {
      startNotice = ElNotification({
        title: t('runtime.startingTitle'),
        message: needsExitRoute
          ? t('runtime.startingWithRouteMessage')
          : t('runtime.startingMessage'),
        type: 'info',
        duration: needsExitRoute ? 10000 : 6000
      })
    } else if (needsExitRoute && !notifiedExitRoute) {
      startNotice.close()
      startNotice = ElNotification({
        title: t('runtime.startingTitle'),
        message: t('runtime.startingWithRouteMessage'),
        type: 'info',
        duration: 10000
      })
    }

    // 清空日志与自动跃点调整各自独立捕获，防止局部异常跳过启动或初始通知
    if (currentConfig?.clear_log_on_run) {
      try {
        await clearETLogs(targetConfig.configFileName)
        info(`已清空日志: ${targetConfig.configFileName}`)
      } catch (e) {
        error(`运行前清空日志失败:${String(e)}`)
      }
    }

    if (needsExitRoute) {
      try {
        const adapterName = await getActiveNetworkAdapter()
        if (adapterName) {
          const disabled = await disableAutoMetric(adapterName)
          if (disabled) {
            disabledAutoMetricAdapters.value[targetConfig.configFileName] = adapterName
            disabledMetricByThisRun = true
          }
        }
      } catch (e) {
        error(`启动前关闭自动跃点失败:${String(e)}`)
      }
    }

    const res = await runEasyTierCore(targetFileName, auto, {
      skipWindowsDirectCheck: isWindows
    })
    if (res === 403 || res?.code === 403) {
      const detail = typeof res === 'object' && res ? res.msg : undefined
      const isRuntime = typeof res === 'object' && res && res.source === 'runtime'
      throw new Error(
        isWindows && detail?.startsWith('runtime.')
          ? t(detail)
          : isRuntime
            ? detail || '内核启动失败'
            : detail
              ? `配置校验失败：${detail}`
              : '内核启动失败'
      )
    }

    easyTierStore.stopSetRoute = false
    easyTierStore.setErrRunNotify(true)
    easyTierStore.setP2pNotify(true)
    easyTierStore.setLastRunConfigName(targetConfig)
    trayStore.setTrayTooltip('当前运行配置：' + targetConfig.configFileName)

    // 启动成功后刷新一次运行列表；将扫描异常独立隔离，避免内核已启动却误报启动失败或误恢复跃点
    bumpLoopsGeneration()
    const generation = nodeInfoGeneration
    try {
      await updateRunningList()
    } catch (e) {
      error(`启动后刷新运行状态失败:${String(e)}`)
    }
    if (!workbenchActive || generation !== nodeInfoGeneration) return
    if (currentNodeKey.value.configFileName === targetConfig.configFileName) {
      easyTierStore.setStopLoop(false)
      getNodeInfo()
      getPeerInfo()
    }
  } catch (e: any) {
    startNotice?.close()
    ElMessageBox({
      title: '哦豁，出错啦',
      message:
        e?.message || '运行当前配置出错，请在设置检查是否有核心程序，或核心程序是否有可执行权限',
      type: 'error',
      draggable: true,
      confirmButtonText: t('common.ok')
    })
    if (disabledMetricByThisRun) {
      await restoreAutoMetricForConfig(targetConfig.configFileName)
    }
    await refreshRunMode().catch(() => undefined)
  } finally {
    isStarting.value = false
  }
}

/** 停止当前选中的配置：立即提示进度，并在 Windows 下复用单次快照校验以减少等待。 */
const stopAction = async () => {
  if (isStopping.value || isStarting.value) return
  const targetConfig: RunningItem = { ...currentNodeKey.value }
  const targetFileName =
    targetConfig.fileName ||
    (targetConfig.configFileName ? `${targetConfig.configFileName}.toml` : '')
  if (!targetConfig.configFileName || !targetFileName) return

  isStopping.value = true
  info(`停止运行配置:${targetConfig.configFileName}`)

  const stopNotice = ElNotification({
    title: t('runtime.stoppingTitle'),
    message: t('runtime.stoppingMessage'),
    type: 'info',
    duration: 6000
  })

  try {
    let item = easyTierStore.getRunningItem(targetConfig.configFileName)
    let windowsSnapshot: WindowsSnapshot | undefined
    if (isWindows) {
      windowsSnapshot = await queryWindowsSnapshot()
      const state = await getWindowsConfigRuntime(targetFileName, windowsSnapshot)
      runMode.value = state.mode
      if (state.mode === 'stopped') {
        // 进程已自行退出时按未运行清理状态，不再误报 runtime.unknownBlocked
        item = undefined
      } else if (state.mode !== 'direct') {
        stopNotice.close()
        ElMessage.warning(
          t(state.mode === 'service' ? 'runtime.manageService' : 'runtime.unknownBlocked')
        )
        return
      } else {
        const process = state.processes[0]
        item = {
          ...targetConfig,
          pid: process.pid,
          commandLine: process.commandLine || undefined
        }
      }
    }

    if (item && item.pid) {
      if (isWindows) {
        try {
          await requireDirectStop(item.pid, item.commandLine, true, windowsSnapshot)
        } catch (e) {
          stopNotice.close()
          ElMessage.warning(t((e as Error).message))
          await refreshRunMode()
          return
        }
      }
      // 校验通过后再递增轮询世代，避免被安全守卫拦截时误停服务模式的只读轮询
      bumpLoopsGeneration()
      const stopResult = await killProcessDetailed(item.pid, true, {
        skipWindowsDirectCheck: isWindows
      })
      if (stopResult.ok) {
        easyTierStore.setStopLoop(true)
        // 给系统短暂时间回收进程表，减少立即扫描读到残留 PID 的竞态
        await sleep(isMacos ? 100 : 200)
        await reset(targetConfig.configFileName)
        await restoreAutoMetricForConfig(targetConfig.configFileName)
        trayStore.setTrayTooltip(undefined)
        stopNotice.close()
        ElNotification({
          title: t('common.reminder'),
          message: t('common.accessSuccess'),
          type: 'success',
          duration: 2000
        })
      } else {
        stopNotice.close()
        ElNotification({
          title: t('common.reminder'),
          message: stopResult.error || t('easytier.stopError'),
          type: 'error',
          duration: 5000
        })
        // 停止失败时重新同步状态：若进程仍在运行则恢复轮询，避免界面停死
        try {
          const running = await updateRunningList()
          const stillRunning = running.some(
            (runningItem: RunningItem) => runningItem.configFileName === targetConfig.configFileName
          )
          if (
            stillRunning &&
            workbenchActive &&
            currentNodeKey.value.configFileName === targetConfig.configFileName
          ) {
            easyTierStore.setStopLoop(false)
            getNodeInfo()
            getPeerInfo()
          }
        } catch (e) {
          error(`停止失败后刷新运行状态失败:${String(e)}`)
        }
      }
    } else {
      bumpLoopsGeneration()
      easyTierStore.setStopLoop(true)
      easyTierStore.removeRunningList(targetConfig.configFileName)
      await updateRunningList(undefined, windowsSnapshot).catch((e) => {
        error(`刷新未运行配置状态失败:${String(e)}`)
      })
      await restoreAutoMetricForConfig(targetConfig.configFileName)
      trayStore.setTrayTooltip(undefined)
      stopNotice.close()
      ElNotification({
        title: t('common.reminder'),
        message: '当前配置未运行',
        type: 'warning',
        duration: 2000
      })
    }
  } catch (e: any) {
    stopNotice.close()
    ElNotification({
      title: t('common.reminder'),
      message: e?.message || t('easytier.stopError'),
      type: 'error',
      duration: 5000
    })
  } finally {
    isStopping.value = false
  }
}
const reset = async (configFileName = currentNodeKey.value.configFileName) => {
  nodeInfo.value = {}
  peerInfo.value.length = 0
  descriptionCollapse.value = false
  // 清除 store 缓存
  easyTierStore.cachedNodeInfo = {}
  easyTierStore.cachedPeerInfo = []
  // 已停止的配置不再有效，同步移除其多网络缓存，避免后续恢复到过期状态
  easyTierStore.removeNetworkStatusCache(configFileName)
  easyTierStore.removeRunningList(configFileName)
  await updateRunningList()
}
async function getLog() {
  // 内核固定写入 logs/easytier.log（多配置加载后 file_logger.file 已不生效），直接读取即可，
  // 不再探测 <配置名>.<日期> 等历史路径，避免产生“文件不存在”的错误日志
  logData.value = (await readFileContent(LOG_PATH + '/' + 'easytier.log')) as string
}
const viewLogAction = async () => {
  await getLog()
  logDialogVisible.value = true
}
const wordWrapChange = (val: any) => {
  MonacoEditRef.value.updateOptions({ wordWrap: val })
}
const clearLog = async () => {
  await clearETLogs(currentNodeKey.value.configFileName)
  await getLog()
}
const currentNodeKeyChange = async () => {
  try {
    // 配置切换：递增轮询世代，旧循环与在途 CLI 结果立即失效
    bumpLoopsGeneration()
    currentConfigCache.value = null
    easyTierStore.setErrRunNotify(true)
    easyTierStore.setLastSelectedConfig(currentNodeKey.value)
    const configKey = currentNodeKey.value.configFileName
    restoreWorkbenchSnapshot()
    const generation = nodeInfoGeneration
    const res = await updateRunningList()
    if (!workbenchActive || generation !== nodeInfoGeneration) return
    if (res.some((item: RunningItem) => item.configFileName === configKey)) {
      easyTierStore.setStopLoop(false)
      getNodeInfo()
      getPeerInfo()
      return
    }
    nodeInfo.value = {}
    peerInfo.value.length = 0
    descriptionCollapse.value = false
    easyTierStore.setStopLoop(true)
    // 即使未运行，也尝试查询一次
    getNodeInfo()
    await getConfigList()
  } catch (e: any) {
    error(`异常:${JSON.stringify(e)}`)
  }
}

const checkCore = async () => {
  const res = await runEasyTierCli(['-V'])
  if (res.code === 403) {
    ElMessageBox.alert(
      'easytier-core 或 easytier-cli 不存在或无可执行权限，请到设置页下载安装，或授予可执行权限<br><b>使用：</b><br>1.先到设置检测内核是否存在；<br>2.配置页新建组网配置；<br>3.工作台运行配置',
      t('common.reminder'),
      {
        confirmButtonText: t('common.ok'),
        type: 'warning',
        dangerouslyUseHTMLString: true
      }
    )
  }
}
const copyIp = async (data) => {
  // 拷贝
  const { copy, copied, isSupported } = useClipboard({
    source: data,
    legacy: true
  })
  if (!isSupported) {
    ElMessage.error(t('setting.copyFailed'))
  } else {
    await copy(data)
    if (unref(copied)) {
      ElMessage.success(t('setting.copySuccess'))
    }
  }
}
/**
 * 根据延迟值获取对应的颜色
 * @param {number | string} delay - 延迟时间
 * @returns {string} 对应的颜色字符串
 */
const getDelayColor = (delay) => {
  // 1. 转换输入为浮点数，兼容各种数字和字符串形式
  const value = parseFloat(delay)
  // 2. 优先处理无效数字的情况，增加代码健壮性
  if (isNaN(value)) {
    return 'gray' // 如果输入无法转换为有效数字，直接返回默认色
  }
  // 3. 使用 Array.prototype.find() 查找匹配的区间，代码更简洁
  // find 会返回第一个满足条件的元素，如果找不到则返回 undefined
  const matchedRange = delayColorMap.find((range) => value >= range.min && value < range.max)
  // 4. 返回匹配到的颜色，否则返回默认颜色（比如 value 为负数时）
  return matchedRange ? matchedRange.color : 'gray'
}

// 列选择器相关方法
const selectAllColumns = () => {
  easyTierStore.setSelectedColumns(optionalColumns.value.map((col) => col.prop))
}

const clearAllColumns = () => {
  easyTierStore.setSelectedColumns([])
}
const selectedColumnsChange = (val) => {
  easyTierStore.setSelectedColumns(val)
}

/** 切换配置时只显示对应实例的快照，不复用其他实例的表格行。 */
const restoreWorkbenchSnapshot = () => {
  const cached = easyTierStore.multiNetworkCache[currentNodeKey.value.configFileName]
  nodeInfo.value = cached?.nodeInfo ?? {}
  peerInfo.value = (cached?.peerInfo ?? []).map((row) => ({
    ...row,
    cost: routeCost(row.cost),
    nat_type: getNatType(row.nat_type),
    delayColor: getDelayColor(row.lat_ms)
  }))
}
onMounted(async () => {
  try {
    // 1. 先检查是否为冷启动
    const isColdStart = await invoke<boolean>('check_cold_start')

    // 2. 并行执行初始化任务（无论是否冷启动都需要执行）
    await Promise.all([checkCore(), getConfigList()])

    // 注意：不再先调用 loadRunningList()，避免从 localStorage 恢复旧状态导致 UI 跳动
    // 而是直接通过 updateRunningList 从实际进程获取运行状态

    // 优先应用运行总览跳转带来的配置
    const hasPending = applyPendingWorkbenchConfig()

    // 3. 计算要加载的配置名称（冷启动与否都需要设置 UI 选中）
    if (!hasPending) {
      let configName = ''
      if (easyTierStore.autoRunNetworkSetting && easyTierStore.autoRunConfigName) {
        configName = easyTierStore.autoRunConfigName
      } else {
        configName = easyTierStore.getLastRunConfigName()
      }

      if (!configName) {
        return
      }

      currentNodeKey.value.configFileName = configName
      currentNodeKey.value.fileName = `${configName}.toml`
    }

    // 检查是否正在运行，保持 UI 运行态同步
    const res = await updateRunningList()
    const isRunning = res.some(
      (item: any) =>
        item.fileName === currentNodeKey.value.fileName ||
        item.configFileName === currentNodeKey.value.configFileName
    )

    if (isRunning) {
      easyTierStore.setStopLoop(false)
      restoreWorkbenchSnapshot()
      getNodeInfo()
      getPeerInfo()
    } else if (isColdStart && easyTierStore.autoRunNetworkSetting) {
      // 4. 仅在冷启动且开启自动运行时执行自动运行
      startAction(true)
    } else {
      // 未运行时清除缓存
      easyTierStore.cachedNodeInfo = {}
      easyTierStore.cachedPeerInfo = []
    }
  } catch (e) {
    error(`初始化异常:${String(e)}`)
  }
})

// 首次激活与 onMounted 同一时刻触发，初始化已在 onMounted 完成，避免重复执行
let isFirstActivation = true

// 页面被 keep-alive 激活时，恢复缓存数据并静默刷新
onActivated(async () => {
  workbenchActive = true
  // 首次激活跳过，交给 onMounted 初始化
  if (isFirstActivation) {
    isFirstActivation = false
    return
  }
  // 处理从运行总览跳转选中（内部会递增轮询世代使旧轮询失效）
  const hasPending = applyPendingWorkbenchConfig()
  if (hasPending) restoreWorkbenchSnapshot()
  currentConfigCache.value = null
  const generation = nodeInfoGeneration
  try {
    await Promise.all([updateRunningList(), getConfigList()])
  } catch (e) {
    // 扫描失败时保留离场数据；运行方式未知时不按旧状态启动轮询。
    error(`工作台刷新失败: ${String(e)}`)
    return
  }
  if (!workbenchActive || generation !== nodeInfoGeneration) return

  // 如果正在运行，先恢复缓存数据让用户立刻看到内容，再静默刷新
  const isRunning = easyTierStore.runningList.some(
    (i) => i.configFileName === currentNodeKey.value.configFileName
  )
  if (isRunning) {
    // 静默刷新最新数据
    easyTierStore.setStopLoop(false)
    getNodeInfo()
    getPeerInfo()
  } else {
    nodeInfo.value = {}
    peerInfo.value = []
    easyTierStore.setStopLoop(true)
  }
})

// 页面被 keep-alive 停用时，停止轮询（保持缓存数据）
onDeactivated(() => {
  workbenchActive = false
  bumpLoopsGeneration()
  easyTierStore.setStopLoop(true)
})
</script>

<template>
  <div class="flex w-100% h-100%">
    <ContentWrap class="flex-[3]">
      <Descriptions
        :title="t('workplace.overview')"
        :data="nodeInfo"
        :schema="nodeInfoSchema"
        :show="descriptionCollapse"
        border
        class="mb-10px"
      />
      <div
        class="status-bar p-10px bg-[var(--el-bg-color-overlay)] border-rd-8px border-1px border-solid border-[var(--el-border-color-light)]"
      >
        <div class="flex items-center justify-between w-100% flex-wrap gap-15px">
          <div class="flex items-center flex-wrap gap-12px">
            <div class="flex items-center gap-8px">
              <span class="text-14px font-600 text-[var(--el-text-color-regular)]">选择配置:</span>
              <ElSelect
                v-model="currentNodeKey"
                placeholder="请选择配置"
                style="width: 180px"
                value-key="configFileName"
                :disabled="isStarting || isStopping"
                @change="currentNodeKeyChange"
              >
                <ElOption
                  v-for="item in easyTierStore.configList"
                  :key="item.configFileName"
                  :label="item.configFileName"
                  :value="item"
                />
              </ElSelect>
            </div>
            <div class="flex items-center gap-8px">
              <span class="text-14px font-600 text-[var(--el-text-color-regular)]">运行状态:</span>
              <RunModeHelpPopover
                v-if="isWindows"
                :mode="runMode"
                show-go-config
                placement="bottom-start"
              >
                <template #reference>
                  <div
                    class="status-pill cursor-pointer"
                    :class="`is-${statusPillTheme}`"
                    role="button"
                    tabindex="0"
                    :aria-label="t('runtime.help')"
                  >
                    <span
                      class="status-pill-dot"
                      :class="{ 'animate-pulse': isLoading || runningTag }"
                    ></span>
                    <span class="status-pill-text">{{ statusMainText }}</span>
                    <template v-if="statusModeSuffix">
                      <span class="status-pill-sep">·</span>
                      <span class="status-pill-mode">{{ statusModeSuffix }}</span>
                    </template>
                    <el-icon class="status-pill-help-icon" :size="14">
                      <QuestionFilled />
                    </el-icon>
                  </div>
                </template>
              </RunModeHelpPopover>

              <div v-else class="status-pill" :class="`is-${statusPillTheme}`">
                <span
                  class="status-pill-dot"
                  :class="{ 'animate-pulse': isLoading || runningTag }"
                ></span>
                <span class="status-pill-text">{{ statusMainText }}</span>
              </div>
            </div>

            <el-tooltip
              :content="startDisabledTip"
              :disabled="!startDisabledTip"
              placement="top"
              :show-after="200"
            >
              <span class="inline-flex">
                <el-button
                  type="success"
                  :loading="isStarting"
                  @click="startAction"
                  :disabled="
                    runningTag ||
                    isStarting ||
                    isStopping ||
                    isInitializing ||
                    (isWindows && runMode !== 'stopped')
                  "
                >
                  {{ t('easytier.run') }}
                </el-button>
              </span>
            </el-tooltip>

            <el-tooltip
              :content="stopDisabledTip"
              :disabled="!stopDisabledTip"
              placement="top"
              :show-after="200"
            >
              <span class="inline-flex">
                <el-button
                  type="danger"
                  :loading="isStopping"
                  @click="stopAction"
                  :disabled="
                    !runningTag ||
                    isStarting ||
                    isStopping ||
                    isInitializing ||
                    (isWindows && runMode !== 'direct')
                  "
                >
                  {{ t('easytier.stop') }}
                </el-button>
              </span>
            </el-tooltip>
            <el-button type="info" plain @click="viewLogAction">
              {{ t('easytier.view_log') }}
            </el-button>
          </div>

          <div class="flex items-center">
            <el-popover
              placement="bottom-end"
              :width="260"
              trigger="click"
              popper-class="column-selector-popover"
            >
              <template #reference>
                <el-button type="primary" :icon="Setting" size="small">
                  {{ t('common.setting') }}
                </el-button>
              </template>
              <div class="column-config-panel">
                <div class="panel-header">
                  <span class="panel-title">显示列设置</span>
                  <div class="panel-actions">
                    <el-button size="small" text @click="selectAllColumns"> 全选</el-button>
                    <el-button size="small" text @click="clearAllColumns"> 清空</el-button>
                  </div>
                </div>
                <div class="column-list">
                  <el-checkbox-group
                    v-model="easyTierStore.selectedColumns"
                    class="column-checkbox-group"
                    @change="selectedColumnsChange"
                  >
                    <el-checkbox
                      v-for="item in optionalColumns"
                      :key="item.prop"
                      :value="item.prop"
                      :label="item.prop"
                      class="column-checkbox"
                    >
                      {{ t(item.label) }}
                    </el-checkbox>
                  </el-checkbox-group>
                </div>
                <div class="panel-footer">
                  <span class="selected-count">
                    已选择 {{ easyTierStore.selectedColumns.length }} /
                    {{ optionalColumns.length }} 列
                  </span>
                </div>
              </div>
            </el-popover>
          </div>
        </div>
      </div>
      <!-- 列选择器 -->

      <el-table
        :data="peerInfo"
        style="width: 100%; margin-top: 10px"
        height="60vh"
        :default-sort="{ prop: 'ipv4_addr', order: 'ascending' }"
        table-layout="fixed"
        :row-class-name="tableRowClassName"
        stripe
        border
      >
        <el-table-column
          prop="ipv4"
          :label="t('easytier.ipv4Vir')"
          width="125"
          align="center"
          header-align="center"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span>{{ row.ipv4 }}&nbsp;</span>
            <el-icon
              v-if="row.ipv4 && row.ipv4 !== '服务器'"
              @click.stop="copyIp(row.ipv4)"
              size="14"
            >
              <CopyDocument />
            </el-icon>
          </template>
        </el-table-column>
        <el-table-column
          prop="hostname"
          :label="t('easytier.hostname')"
          min-width="90"
          align="center"
          header-align="center"
          show-overflow-tooltip
        />
        <el-table-column
          prop="cost"
          :label="t('easytier.cost')"
          align="center"
          header-align="center"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <el-tag v-if="row.cost === '本机'" type="primary">{{ row.cost }}</el-tag>
            <el-tag v-else :type="row.cost === '直连' ? 'success' : 'info'">{{ row.cost }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          prop="lat_ms"
          :label="t('easytier.lat_ms')"
          align="center"
          header-align="center"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span :style="{ color: row.delayColor }">{{ row.lat_ms }}</span>
          </template>
        </el-table-column>
        <el-table-column
          v-for="col in visibleDynamicColumns"
          :key="col.prop"
          :prop="col.prop"
          :label="t(col.label)"
          align="center"
          header-align="center"
          show-overflow-tooltip
        />
        <el-table-column
          v-if="isWindows || isMacos"
          :label="t('common.action')"
          width="100"
          align="center"
          fixed="right"
        >
          <template #default="{ row }">
            <el-dropdown
              v-if="row.ipv4 && row.ipv4 !== '服务器' && row.cost !== '本机'"
              trigger="click"
              @command="(cmd) => cmd(row.ipv4)"
            >
              <el-button type="primary" size="small">
                {{ t('common.action') }}
                <el-icon class="el-icon--right">
                  <arrow-down />
                </el-icon>
              </el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item :command="handlePing">
                    <el-icon>
                      <Platform />
                    </el-icon>
                    Ping 节点
                  </el-dropdown-item>
                  <el-dropdown-item :command="handleTelnet">
                    <el-icon>
                      <Platform />
                    </el-icon>
                    Telnet 端口
                  </el-dropdown-item>
                  <el-dropdown-item :command="handleSSH">
                    <el-icon>
                      <Link />
                    </el-icon>
                    SSH 连接
                  </el-dropdown-item>
                  <el-dropdown-item v-if="isWindows" :command="handleRDP">
                    <el-icon>
                      <Monitor />
                    </el-icon>
                    远程桌面 (RDP)
                  </el-dropdown-item>
                  <el-dropdown-item v-if="isWindows" :command="handleXshell">
                    <el-icon>
                      <Link />
                    </el-icon>
                    Xshell 连接
                  </el-dropdown-item>
                  <el-dropdown-item :command="handleNyaTerm">
                    <el-icon>
                      <Link />
                    </el-icon>
                    NyaTerm 连接
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </template>
        </el-table-column>
        <!-- <el-table-column prop="rx_bytes" :label="t('easytier.rx_bytes')" show-overflow-tooltip>
        </el-table-column>
        <el-table-column prop="tx_bytes" :label="t('easytier.tx_bytes')" show-overflow-tooltip>
        </el-table-column>
        <el-table-column prop="loss_rate" :label="t('easytier.loss_rate')" show-overflow-tooltip>
        </el-table-column>
        <el-table-column
          prop="tunnel_proto"
          :label="t('easytier.tunnel_proto')"
          show-overflow-tooltip
        />
        <el-table-column prop="nat_type" :label="t('easytier.nat_type')" show-overflow-tooltip />
        <el-table-column prop="version" :label="t('easytier.version')" show-overflow-tooltip /> -->
      </el-table>
    </ContentWrap>

    <Dialog
      :title="'日志-' + currentNodeKey.configFileName"
      v-model="logDialogVisible"
      maxHeight="70vh"
      width="85%"
    >
      <div class="edit-container h-62vh">
        <el-form-item label="日志换行">
          <el-select
            v-model="wordWrap"
            style="width: 240px"
            @change="wordWrapChange"
            default-first-option
          >
            <el-option label="不换行" value="off" />
            <el-option label="换行" value="on" />
          </el-select>
          <el-button type="info" @click="clearLog"> 清空</el-button>
        </el-form-item>
        <CodeEditor
          ref="MonacoEditRef"
          v-model="logData"
          language="log"
          theme="log"
          :readOnly="true"
          :languageSelector="false"
          :themeSelector="false"
          :wordWrap="wordWrap"
        />
      </div>
      <template #footer>
        <el-button @click="logDialogVisible = false">{{ t('dialogDemo.close') }}</el-button>
      </template>
    </Dialog>

    <Dialog title="Telnet 端口" v-model="telnetDialogVisible" width="400px" max-height="200px">
      <el-form label-width="80px">
        <el-form-item label="IP 地址">
          <el-input v-model="currentTelnetIp" />
        </el-form-item>
        <el-form-item label="端口号">
          <el-input v-model="telnetPort" placeholder="请输入端口号" />
          <div style="display: flex; margin-top: 8px; gap: 8px; flex-wrap: wrap">
            <el-button size="small" @click="setQuickPort('22')">22 (SSH)</el-button>
            <el-button size="small" @click="setQuickPort('80')">80 (HTTP)</el-button>
            <el-button size="small" @click="setQuickPort('443')">443 (HTTPS)</el-button>
            <el-button size="small" @click="setQuickPort('3389')">3389 (RDP)</el-button>
            <el-button size="small" @click="setQuickPort('3306')">3306 (MySQL)</el-button>
            <el-button size="small" @click="setQuickPort('8080')">8080 (Web)</el-button>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="telnetDialogVisible = false">{{ t('dialogDemo.close') }}</el-button>
        <el-button type="primary" @click="executeTelnet">{{ t('common.ok') }}</el-button>
      </template>
    </Dialog>
  </div>
</template>
<style lang="less">
// .@{elNamespace}-dialog {
//   --el-dialog-width: 70%;
// }

.switch-color {
  --el-switch-on-color: #05b900;
  --el-switch-off-color: #ec2323;
}

// 融合式运行状态胶囊（支持明暗双主题）
.status-pill {
  display: inline-flex;
  padding: 5px 11px;
  font-size: 13px;
  line-height: 1.2;
  background-color: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 999px;
  transition: all 0.2s ease;
  user-select: none;
  align-items: center;
  gap: 6px;

  .status-pill-dot {
    width: 8px;
    height: 8px;
    background-color: var(--el-color-info);
    border-radius: 50%;
    flex-shrink: 0;
  }

  .status-pill-text {
    font-weight: 600;
    color: var(--el-color-info);
  }

  .status-pill-sep {
    color: var(--el-text-color-placeholder);
  }

  .status-pill-mode {
    font-size: 12px;
    font-weight: 500;
    color: var(--el-text-color-regular);
  }

  .status-pill-help-icon {
    margin-left: 2px;
    color: var(--el-text-color-secondary);
    opacity: 0.78;
    transition:
      opacity 0.2s ease,
      color 0.2s ease;
  }

  &:hover,
  &:focus-visible {
    border-color: var(--el-border-color);
    outline: none;

    .status-pill-help-icon {
      color: var(--el-color-primary);
      opacity: 1;
    }
  }

  &.is-success {
    background-color: var(--el-color-success-light-9);
    border-color: var(--el-color-success-light-7);

    .status-pill-dot {
      background-color: var(--el-color-success);
      box-shadow: 0 0 6px var(--el-color-success);
    }

    .status-pill-text,
    .status-pill-mode {
      color: var(--el-color-success);
    }
  }

  &.is-service {
    background-color: var(--el-color-primary-light-9);
    border-color: var(--el-color-primary-light-7);

    .status-pill-dot {
      background-color: var(--el-color-primary);
      box-shadow: 0 0 6px var(--el-color-primary);
    }

    .status-pill-text,
    .status-pill-mode {
      color: var(--el-color-primary);
    }
  }

  &.is-warning {
    background-color: var(--el-color-warning-light-9);
    border-color: var(--el-color-warning-light-7);

    .status-pill-dot {
      background-color: var(--el-color-warning);
      box-shadow: 0 0 6px var(--el-color-warning);
    }

    .status-pill-text {
      color: var(--el-color-warning);
    }
  }
}

.column-selector {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;

  .selector-label {
    font-size: 14px;
    color: var(--el-text-color-regular);
    white-space: nowrap;
  }

  .column-select {
    max-width: 300px;
    min-width: 200px;
  }

  .column-config-btn {
    margin-left: 8px;
  }
}

// 弹出式列选择器样式
.column-selector-popover {
  .column-config-panel {
    .panel-header {
      display: flex;
      padding-bottom: 8px;
      margin-bottom: 12px;
      border-bottom: 1px solid var(--el-border-color-light);
      justify-content: space-between;
      align-items: center;

      .panel-title {
        font-weight: 500;
        color: var(--el-text-color-primary);
      }

      .panel-actions {
        display: flex;
        gap: 8px;
      }
    }

    .column-list {
      max-height: 200px;
      overflow-y: auto;

      .column-checkbox-group {
        display: flex;
        flex-direction: column;
        gap: 8px;

        .column-checkbox {
          margin: 0;

          .el-checkbox__label {
            font-size: 13px;
          }
        }
      }
    }

    .panel-footer {
      padding-top: 8px;
      margin-top: 12px;
      border-top: 1px solid var(--el-border-color-light);

      .selected-count {
        font-size: 12px;
        color: var(--el-text-color-secondary);
      }
    }
  }
}
</style>
