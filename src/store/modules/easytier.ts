import {
  CORE_INFO_API,
  DEFAULT_STUN_SERVER,
  MONITOR_LIST,
  PREFIX_SVC,
  STUN_SERVER_URL,
  USER_AGENT
} from '@/constants/easytier'
import { getDataRootDir, listTomlFiles } from '@/utils/fileUtil'
import { startServiceOnWindows } from '@/utils/shellUtil'
import { fetch } from '@tauri-apps/plugin-http'
import { normalizeCoreReleases, type CoreRelease } from '@/utils/easytierRelease'
import { getArch, getOsType } from '@/utils/sysUtil'
import dayjs from 'dayjs'
import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useEasyTierStore = defineStore(
  'easytier',
  () => {
    const configPath = ref('resource')
    const configList = ref<RunningItem[]>([])
    const configWebList = ref<RunningWebItem[]>([])
    const webConsoleList = ref<any[]>([])
    const fileList = ref([])
    const runningList = ref<RunningItem[]>([])
    const lastRunConfig = ref<RunningItem>()
    const lastSelectedConfig = ref<RunningItem>()
    const allConfigOptions = ref([])
    // 带有文件后缀
    const fileListNoSuffix = ref([])
    const stopLoop = ref(false)
    const stopSetRoute = ref(false)
    // 是否 通知 全部节点建立 P2P 连接  true:通知  false:不同值
    const p2pNotify = ref(true)
    // P2P 通知设置 true:开启  false:关闭
    const p2pNotifySetting = ref(true)
    // 启动后自动运行网络 true:开启  false:关闭
    const autoRunNetworkSetting = ref(false)
    // 启动后自动运行的网络配置名称
    const autoRunConfigName = ref('')
    // 刷新频率（秒）
    const refreshInterval = ref(3)
    // Xshell 路径
    const xshellPath = ref('')
    // 系统协议不可用时使用的 NyaTerm 路径
    const nyaTermPath = ref('')
    // 是否是首次加载（用于自动运行逻辑）
    const isFirstLoad = ref(true)
    // 锁定密码
    const lockPassword = ref('')
    // 启动直接报错提示
    const errRunNotify = ref(true)
    const defaultFormData = ref()
    const os = ref('windows')
    const releaseInfo = ref<CoreRelease[]>([])
    const publicPeerList = ref([])
    const stunServerList = ref([])
    // 当前选择的列（存储prop值）
    const selectedColumns = ref(['rx_bytes', 'tx_bytes', 'nat_type'])
    // 默认服务安装方式
    const defaultServiceInstallMethod = ref<'nssm' | 'official'>('nssm')
    // 默认开机自启动
    const defaultEnableAutostart = ref(true)
    // 缓存的节点信息（页面切换时保留，避免重新轮询）
    const cachedNodeInfo = ref<any>({})
    // 缓存的 peer 信息（页面切换时保留，避免重新轮询）
    const cachedPeerInfo = ref<PeerInfo[]>([])
    // 多网络状态缓存（运行总览按配置名分桶）
    const multiNetworkCache = ref<Record<string, NetworkStatusCache>>({})
    // 从运行总览跳转到工作台时待选中的配置
    const pendingWorkbenchConfig = ref<RunningItem | null>(null)
    const setConfigList = (list) => {
      configList.value = list
    }
    const setConfigWebList = (list) => {
      configWebList.value = list
    }
    const setWebConsoleList = (list) => {
      webConsoleList.value = list
    }
    const setFileList = (list) => {
      fileList.value = list
    }
    const setFileListNoSuffix = (list) => {
      fileListNoSuffix.value = list
    }
    const loadRunningList = () => {
      const runningListStr = localStorage.getItem('runningList')
      runningList.value = JSON.parse(runningListStr || '[]')
    }
    const getRunningItem = (configFileName: string) => {
      return runningList.value.find((i) => i.configFileName === configFileName)
    }
    const setRunningList = (list: RunningItem[]) => {
      runningList.value = list
      localStorage.setItem('runningList', JSON.stringify(runningList.value))
    }
    const addRunningList = (configFileName: string, pid: number) => {
      runningList.value.push({ configFileName, pid })
      localStorage.setItem('runningList', JSON.stringify(runningList.value))
    }
    const removeRunningList = (configFileName: string) => {
      runningList.value = runningList.value.filter((i) => i.configFileName !== configFileName)
      localStorage.setItem('runningList', JSON.stringify(runningList.value))
    }
    const setLastRunConfigName = (config: any) => {
      lastRunConfig.value = config
      localStorage.setItem('lastRunConfigName', JSON.stringify(config))
    }
    const setLastSelectedConfig = (config: any) => {
      lastSelectedConfig.value = config
      localStorage.setItem('lastSelectedConfig', JSON.stringify(config))
    }
    const getLastRunConfigName = () => {
      if (lastRunConfig.value) {
        return lastRunConfig.value.configFileName
      }
      const storageConfigName = JSON.parse(localStorage.getItem('lastRunConfigName') || '{}')
      if (Object.keys(storageConfigName).length !== 0) {
        return storageConfigName.configFileName
      }
      const storageSelectedConfig = JSON.parse(localStorage.getItem('lastSelectedConfig') || '{}')
      if (Object.keys(storageSelectedConfig).length !== 0) {
        return storageSelectedConfig.configFileName
      }
      if (configList.value.length > 0) {
        return configList.value[0].configFileName
      }
      return ''
    }
    const setAllConfigOptions = (list) => {
      allConfigOptions.value = list
    }
    const setStopLoop = (flag) => {
      stopLoop.value = flag
    }
    /**
     * 更新某个配置在运行总览中的状态缓存
     */
    const setNetworkStatusCache = (configFileName: string, data: Partial<NetworkStatusCache>) => {
      const prev = multiNetworkCache.value[configFileName] || {
        nodeInfo: {},
        peerInfo: []
      }
      multiNetworkCache.value = {
        ...multiNetworkCache.value,
        [configFileName]: {
          ...prev,
          ...data,
          updatedAt: data.updatedAt ?? Date.now()
        }
      }
    }
    /**
     * 移除已停止配置的状态缓存
     */
    const removeNetworkStatusCache = (configFileName: string) => {
      if (!multiNetworkCache.value[configFileName]) return
      const next = { ...multiNetworkCache.value }
      delete next[configFileName]
      multiNetworkCache.value = next
    }
    /**
     * 设置从运行总览跳转工作台时的待选配置
     */
    const setPendingWorkbenchConfig = (config: RunningItem | null) => {
      pendingWorkbenchConfig.value = config
    }
    /**
     * 取出并清空待选配置（工作台消费）
     */
    const consumePendingWorkbenchConfig = () => {
      const cfg = pendingWorkbenchConfig.value
      pendingWorkbenchConfig.value = null
      return cfg
    }
    const setP2pNotify = (flag) => {
      p2pNotify.value = flag
    }
    const setP2pNotifySetting = (flag) => {
      p2pNotifySetting.value = flag
    }
    const setAutoRunNetworkSetting = (flag) => {
      autoRunNetworkSetting.value = flag
    }
    const setAutoRunConfigName = (name) => {
      autoRunConfigName.value = name
    }
    const setDefaultFormData = (data) => {
      defaultFormData.value = data
    }
    const setErrRunNotify = (data) => {
      errRunNotify.value = data
    }
    const setOs = (data) => {
      os.value = data
    }
    const setConfigPath = async (path?: string) => {
      if (path) {
        configPath.value = path
        return
      }
      // 读取 resource 目录下的 config.json 文件，并返回 JSON 对象
      // const configJsonObj = await getConfigJsonObj()
      // if (configJsonObj.configPath) {
      //   configPath.value = configJsonObj.configPath
      //   return
      // }
      // 如果 configJsonObj 中存在 path 键，则设置 configPath 为 path 键的值，如果不存在则判断 path 是否为空，为空则设置为 resource 目录，否则设置为 path 键的值
      configPath.value = await getDataRootDir()
      // configJsonObj.configPath = RESOURCE_PATH
      // await writeConfigJsonObj(configJsonObj)
    }
    const readCachedCoreReleases = () => {
      try {
        const value = JSON.parse(localStorage.getItem('releaseInfo') || '[]')
        return normalizeCoreReleases(value, getOsType(), getArch())
      } catch (error) {
        console.error('读取内核版本缓存失败:', error)
        return []
      }
    }

    const fetchCoreReleases = async (connectTimeout: number) => {
      const response = await fetch(CORE_INFO_API, {
        method: 'GET',
        headers: { 'User-Agent': USER_AGENT },
        connectTimeout
      })
      if (!response.ok) {
        throw new Error(`GitHub Releases API 请求失败: HTTP ${response.status}`)
      }

      const releases = normalizeCoreReleases(await response.json(), getOsType(), getArch())
      if (releases.length === 0) {
        throw new Error('GitHub Releases 中没有当前平台可校验的内核资产')
      }

      releaseInfo.value = releases
      localStorage.setItem('releaseInfo', JSON.stringify(releases))
      localStorage.setItem(
        'releaseInfoIsGet',
        JSON.stringify({ status: 'true', date: dayjs().format('YYYYMMDD').toString() })
      )
      return releases
    }

    const getCoreReleaseInfo = async () => {
      const cachedReleases = readCachedCoreReleases()
      let cachedDate = ''
      try {
        cachedDate = JSON.parse(localStorage.getItem('releaseInfoIsGet') || '{}').date || ''
      } catch (error) {
        console.error('读取内核版本缓存状态失败:', error)
      }

      if (cachedReleases.length > 0 && cachedDate === dayjs().format('YYYYMMDD')) {
        releaseInfo.value = cachedReleases
        return releaseInfo.value
      }

      try {
        return await fetchCoreReleases(6000)
      } catch (error) {
        console.error('获取发布信息失败:', error)
        releaseInfo.value = cachedReleases
        return releaseInfo.value
      }
    }

    const refreshCoreReleaseInfo = async () => fetchCoreReleases(10000)

    const getPublicPeerList = async () => {
      const response = await fetch(MONITOR_LIST, {
        method: 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          accept: 'application/json, text/plain, */*',
          Referer: 'https://uptime.easytier.cn/'
        },
        connectTimeout: 10000
      })
      const res = await response.json()
      if (res && res.success) {
        publicPeerList.value = res.data.items
        localStorage.setItem('publicPeerList', JSON.stringify(publicPeerList.value))
        return publicPeerList.value
      }
      publicPeerList.value = JSON.parse(localStorage.getItem('publicPeerList') || '[]')
      return publicPeerList.value
    }
    const getStunServers = async () => {
      // 优先从缓存读取
      const cachedList = localStorage.getItem('stunServerList')
      if (cachedList) {
        try {
          const parsed = JSON.parse(cachedList)
          if (Array.isArray(parsed) && parsed.length > 0) {
            // 排除默认服务器，对剩余部分进行随机排序
            const remoteServers = parsed.filter((s) => !DEFAULT_STUN_SERVER.includes(s))
            const shuffledRemote = remoteServers.sort(() => Math.random() - 0.5)
            // 确保默认服务器在最前面
            const combinedList = [...new Set([...DEFAULT_STUN_SERVER, ...shuffledRemote])]
            // @ts-ignore
            stunServerList.value = combinedList
            // 后台静默更新（不阻塞返回）
            fetchStunServersFromApi()
            return stunServerList.value
          }
        } catch (e) {
          console.error('解析 STUN 缓存失败:', e)
        }
      }

      // 无缓存时，尝试从 API 获取
      await fetchStunServersFromApi()
      // fetchStunServersFromApi 内部已经处理了随机化和合并
      return stunServerList.value
    }

    // 从 API 获取 STUN 服务器列表
    const fetchStunServersFromApi = async () => {
      try {
        const response = await fetch(STUN_SERVER_URL, {
          method: 'GET',
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/plain'
          },
          connectTimeout: 10000
        })

        const res = await response.text()
        if (res && res.trim()) {
          const newList = res
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line.length > 0 && !line.startsWith('#'))

          if (newList.length > 0) {
            // 排除默认服务器，对远程获取的列表进行随机排序
            const remoteServers = newList.filter((s) => !DEFAULT_STUN_SERVER.includes(s))
            const shuffledRemote = remoteServers.sort(() => Math.random() - 0.5)
            // 确保默认服务器在最前面且不重复
            const combinedList = [...new Set([...DEFAULT_STUN_SERVER, ...shuffledRemote])]
            // @ts-ignore
            stunServerList.value = combinedList
            localStorage.setItem('stunServerList', JSON.stringify(combinedList))
            return combinedList
          }
        }
      } catch (error) {
        console.error('获取 STUN 服务器列表失败:', error)
      }
      return DEFAULT_STUN_SERVER
    }

    // 强制刷新 STUN 服务器列表（供按钮调用）
    const refreshStunServers = async () => {
      await fetchStunServersFromApi()
      // fetchStunServersFromApi 内部已经处理了随机化和合并
      return stunServerList.value
    }

    const setSelectedColumns = (list) => {
      selectedColumns.value = list
    }
    const setDefaultServiceInstallMethod = (method: 'nssm' | 'official') => {
      defaultServiceInstallMethod.value = method
    }
    const setDefaultEnableAutostart = (enable: boolean) => {
      defaultEnableAutostart.value = enable
    }
    const autorun = async () => {
      if (getOsType() !== 'windows') return
      const autoRun = localStorage.getItem('settings.autoRun')
      if (autoRun === 'true') {
        const fileList = await listTomlFiles()
        for (const f of fileList) {
          const configName = f.replace('.toml', '')
          await startServiceOnWindows(PREFIX_SVC + configName)
        }
      }
    }
    return {
      configPath,
      configList,
      configWebList,
      webConsoleList,
      fileList,
      fileListNoSuffix,
      runningList,
      allConfigOptions,
      lastRunConfig,
      lastSelectedConfig,
      stopLoop,
      stopSetRoute,
      p2pNotify,
      p2pNotifySetting,
      autoRunNetworkSetting,
      autoRunConfigName,
      refreshInterval,
      xshellPath,
      nyaTermPath,
      isFirstLoad,
      lockPassword,
      defaultFormData,
      errRunNotify,
      os,
      selectedColumns,
      defaultServiceInstallMethod,
      defaultEnableAutostart,
      cachedNodeInfo,
      cachedPeerInfo,
      multiNetworkCache,
      pendingWorkbenchConfig,
      setConfigList,
      setConfigWebList,
      setWebConsoleList,
      setFileList,
      setFileListNoSuffix,
      loadRunningList,
      getRunningItem,
      setRunningList,
      addRunningList,
      removeRunningList,
      setAllConfigOptions,
      setLastRunConfigName,
      setLastSelectedConfig,
      getLastRunConfigName,
      setStopLoop,
      setP2pNotify,
      setP2pNotifySetting,
      setAutoRunNetworkSetting,
      setAutoRunConfigName,
      setDefaultFormData,
      setErrRunNotify,
      setOs,
      setConfigPath,
      getCoreReleaseInfo,
      refreshCoreReleaseInfo,
      getPublicPeerList,
      getStunServers,
      refreshStunServers,
      setSelectedColumns,
      setDefaultServiceInstallMethod,
      setDefaultEnableAutostart,
      setNetworkStatusCache,
      removeNetworkStatusCache,
      setPendingWorkbenchConfig,
      consumePendingWorkbenchConfig,
      autorun
    }
  },
  {
    persist: {
      key: 'easytier',
      storage: localStorage,
      // 运行时缓存不落盘，避免过期状态污染
      omit: [
        'multiNetworkCache',
        'pendingWorkbenchConfig',
        'cachedNodeInfo',
        'cachedPeerInfo',
        'stopLoop'
      ]
    }
  }
)
