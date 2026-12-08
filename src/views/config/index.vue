<script setup lang="tsx">
import RunModeBadge from '@/components/RunModeBadge.vue'
import RunModeHelpPopover from '@/components/RunModeHelpPopover.vue'
import {
  queryWindowsSnapshot,
  getWindowsConfigRuntime,
  changeWindowsService
} from '@/utils/windowsRuntime'
import { CodeEditor } from '@/components/CodeEditor'
import { ContentWrap } from '@/components/ContentWrap'
import { Dialog } from '@/components/Dialog'
import DefaultData from '@/constants/defaultData'
import { CONFIG_PATH, PREFIX_SVC } from '@/constants/easytier'
import { useI18n } from '@/hooks/web/useI18n'
import { useStorage } from '@/hooks/web/useStorage'
import { useEasyTierStore } from '@/store/modules/easytier'
import type { EasyTierFormData } from '@/types/formTypes'
import { prepareConfigForRun, saveCompatibleConfig } from '@/utils/configCheckUtil'
import { normalizeCoreConfig } from '@/utils/coreConfigCompat'
import {
  deleteFileOrDir,
  getConfigDir,
  getLogsDir,
  listTomlFiles,
  readFileContent
} from '@/utils/fileUtil'
import {
  buildCoreArgsWithLogConfig,
  checkServiceOnWindows,
  installServiceOnWindows,
  installServiceWithOfficialCli,
  runEasyTierCli,
  uninstallServiceOnWindows,
  uninstallServiceWithOfficialCli
} from '@/utils/shellUtil'
import {
  checkOfficialCliSupport,
  getServiceInstallConfig,
  saveServiceInstallConfig
} from '@/utils/serviceConfigUtil'
import { getCurrentUsername, getHostname, getOsType } from '@/utils/sysUtil'
import { Close, InfoFilled } from '@element-plus/icons-vue'
import { join } from '@tauri-apps/api/path'
import { attachConsole, info } from '@tauri-apps/plugin-log'
import { ElMessageBox, ElNotification } from 'element-plus'
import { cloneDeep } from 'lodash-es'
import * as toml from 'smol-toml'
import { computed, ref, watch } from 'vue'
import { usePageRefresh } from '@/hooks/web/usePageRefresh'
import Form from './Form.vue'

defineOptions({ name: 'UserConfig' })

const { t } = useI18n()
const { getStorage, setStorage } = useStorage('localStorage')
const easyTierStore = useEasyTierStore()
const NOTICE_COLLAPSED_KEY = 'config.windowsNoticeCollapsed'
/** Windows 顶部紧凑提示条是否被用户收起（收起后自动在工具栏保留说明入口） */
const noticeCollapsed = ref(getStorage(NOTICE_COLLAPSED_KEY) === 'true')
const setNoticeCollapsed = (collapsed: boolean) => {
  noticeCollapsed.value = collapsed
  setStorage(NOTICE_COLLAPSED_KEY, String(collapsed))
}
/** 根据顶部提示条显隐自适应表格高度，充分利用主体空间 */
const tableHeight = computed(() =>
  easyTierStore.os === 'windows' && !noticeCollapsed.value
    ? 'calc(100vh - 250px)'
    : 'calc(100vh - 205px)'
)
const currentPage = ref(1)
const pageSize = ref(10)
const total = ref(0)
const dataConfig = ref('')
const dialogVisible = ref(false)
// const quickDialogVisible = ref(false)
const dialogTitle = ref('')
const actionType = ref('')
const editType = ref('')
const saveLoading = ref(false)
const formRef = ref()
const formData = ref<EasyTierFormData>(cloneDeep(DefaultData.defaultFormData))
const configFileName = ref<string | null>(null)
const errorMessage = ref('')
const logsDir = ref('')

// 服务安装对话框
const installServiceDialogVisible = ref(false)
const currentInstallRow = ref<any>(null)
const serviceInstallForm = ref({
  installMethod: 'nssm' as 'nssm' | 'official',
  description: '',
  displayName: '',
  enableAutostart: true,
  username: '',
  password: ''
})

const checkServiceStatus = async () => {
  if (getOsType() !== 'windows') return
  const snapshot = await queryWindowsSnapshot()
  for (const item of easyTierStore.configList) {
    const state = await getWindowsConfigRuntime(
      item.fileName || item.configFileName + '.toml',
      snapshot
    )
    item.runMode = state.mode
    item.registration = state.registration
    item.serviceStatus =
      state.registration === 'absent'
        ? '未安装'
        : state.registration === 'unknown' || state.services.length !== 1
          ? '未知'
          : {
              Running: '运行中',
              Stopped: '停止',
              'Stop Pending': '停止中',
              'Start Pending': '启动中'
            }[state.services[0].state] || '未知'
    item.installMethod =
      state.registration === 'installed' && state.services.length === 1
        ? state.services[0].nssm
          ? 'nssm'
          : 'official'
        : 'none'
  }
}

const getConfigList = async () => {
  const fileList = await listTomlFiles()
  // 以文件名索引旧列表，重建时保留已知的服务状态/安装方式，避免刷新瞬间状态闪空
  const oldMap = new Map(easyTierStore.configList.map((item) => [item.fileName, item]))
  const tmpList: any = []
  for (const f of fileList) {
    const configName = f.replace('.toml', '')
    const old = oldMap.get(f)
    tmpList.push({
      configFileName: configName,
      fileName: f,
      serviceStatus: old?.serviceStatus,
      installMethod: old?.installMethod,
      registration: old?.registration,
      runMode: old?.runMode
    })
  }
  easyTierStore.setConfigList(tmpList)
  await checkServiceStatus()
}
const readFileData = async (fileName: string) => {
  dataConfig.value = (await readFileContent(CONFIG_PATH + '/' + fileName)) as string
}

const edit = async (row: any) => {
  dialogTitle.value = t('exampleDemo.edit')
  actionType.value = 'edit'
  editType.value = ''
  await readFileData(row.fileName)
  configFileName.value = row?.configFileName
  dialogVisible.value = true
}

/** 读取新旧配置供表单编辑，保留未知字段并补齐表单容器。 */
const editForm = async (row: any) => {
  dialogTitle.value = t('exampleDemo.edit')
  actionType.value = 'edit'
  editType.value = 'form'
  await readFileData(row.fileName)
  const defaults = cloneDeep(DefaultData.defaultFormData)
  const parsed = normalizeCoreConfig(toml.parse(dataConfig.value))
  formData.value = Object.assign({}, defaults, parsed) as EasyTierFormData
  formData.value.flags ??= {}
  formData.value.secure_mode ??= {}
  formData.value.manager_runtime ??= {}
  formData.value.file_logger ??= {}
  formData.value.console_logger ??= {}
  if (!formData.value.vpn_portal_config) {
    formData.value.vpn_portal_config = {}
    formData.value.vpn_portal_config.client_cidr = ''
    formData.value.vpn_portal_config.wireguard_listen = ''
  }
  if (!formData.value.port_forward) {
    formData.value.port_forward = []
  }
  configFileName.value = row?.configFileName
  dialogVisible.value = true
}
const AddAction = () => {
  dialogTitle.value = t('easytier.addNetConfig')
  actionType.value = 'add'
  configFileName.value = ''
  editType.value = ''
  dataConfig.value = ''
  dialogVisible.value = true
}
const AddFormAction = async () => {
  dialogTitle.value = t('easytier.addNetConfigForm')
  formData.value = cloneDeep(DefaultData.defaultFormData)
  formData.value.flags.proxy_forward_by_system = false
  formData.value.port_forward = []
  configFileName.value = await getHostname()
  actionType.value = 'add'
  editType.value = 'form'
  dialogVisible.value = true
}
const refreshAction = async () => {
  await getConfigList()
}
/* const quickAction = async () => {
  dialogTitle.value = t('easytier.quickAction')
  quickDialogVisible.value = true
} */
const checkConfigFileName = async () => {
  const findItem = easyTierStore.configList.find(
    (item) => item.configFileName === configFileName.value
  )
  if (findItem) {
    errorMessage.value = '配置文件名已存在'
    return true
  }
  errorMessage.value = ''
  return false
}
const configFileNameChange = async () => {
  formData.value.file_logger.file = configFileName.value
}

/**
 * 清理表单新增的可选字段，避免空字符串被写入 TOML 配置。
 * @param data 当前表单配置数据
 */
const cleanupOptionalFormFields = (data: EasyTierFormData) => {
  const optionalTopLevelFields = [
    'external_node',
    'local_private_key',
    'local_public_key',
    'credential',
    'credential_file'
  ] as const

  optionalTopLevelFields.forEach((field) => {
    if (data[field] === '') {
      data[field] = undefined
    }
  })

  if (data.ipv6_public_addr_prefix === '') {
    data.ipv6_public_addr_prefix = undefined
  }

  // ACL：没有任何分组/声明/规则链时不写入 TOML
  if (data.acl) {
    const v1 = data.acl.acl_v1
    const hasGroup = (v1?.group?.members?.length ?? 0) > 0 || (v1?.group?.declares?.length ?? 0) > 0
    const hasChains = (v1?.chains?.length ?? 0) > 0
    if (!hasGroup && !hasChains) {
      data.acl = undefined
    }
  }
}

/**
 * 新增配置文件，并在表单模式下保存清理后的 TOML 数据。
 */
const addConfigAction = async () => {
  if (await checkConfigFileName()) {
    await ElMessageBox.alert('配置文件名已存在', { type: 'error' })
    return
  }
  if (!configFileName.value) {
    await ElMessageBox.alert('请指定配置名称(配置文件名)', { type: 'error' })
    return
  }
  if (editType.value === 'form') {
    // 验证必填 formRef
    if (formRef.value && !(await formRef.value.validateForm())) {
      return
    }
    saveLoading.value = true
    try {
      formData.value.file_logger.dir = formData.value.file_logger.dir
        ? formData.value.file_logger.dir
        : logsDir.value
      formData.value.file_logger.file = configFileName.value
      if (
        formData.value.proxy_network?.length === 0 ||
        formData.value.proxy_network![0].cidr === undefined
      ) {
        formData.value.proxy_network = undefined
      }
      if (formData.value.peer?.length === 0 || formData.value.peer![0].uri === undefined) {
        formData.value.peer = undefined
      }
      if (formData.value.console_logger?.level === undefined) {
        formData.value.console_logger = undefined
      }
      if (
        !formData.value.network_identity?.network_name &&
        !formData.value.network_identity?.network_secret
      ) {
        formData.value.network_identity = undefined
      }
      if (
        !formData.value.vpn_portal_config?.wireguard_listen &&
        !formData.value.vpn_portal_config?.client_cidr &&
        !formData.value.vpn_portal_config?.clients?.length
      ) {
        formData.value.vpn_portal_config = undefined
      }
      // 清理空值字段
      if (formData.value.tcp_whitelist === '') {
        formData.value.tcp_whitelist = undefined
      }
      if (formData.value.udp_whitelist === '') {
        formData.value.udp_whitelist = undefined
      }
      if (formData.value.ipv6 === '') {
        formData.value.ipv6 = undefined
      }
      if (
        Array.isArray(formData.value.rpc_portal_whitelist) &&
        formData.value.rpc_portal_whitelist.length === 0
      ) {
        formData.value.rpc_portal_whitelist = undefined
      }
      if (formData.value.flags?.socks5 === '') {
        formData.value.flags.socks5 = undefined
      }
      if (formData.value.flags?.tld_dns_zone === '') {
        formData.value.flags.tld_dns_zone = undefined
      }
      if (formData.value.flags?.ipv6_listener === '') {
        formData.value.flags.ipv6_listener = undefined
      }
      cleanupOptionalFormFields(formData.value)
      if (!formData.value.routes || formData.value.routes.length === 0) {
        formData.value.routes = undefined
      }
      await saveCompatibleConfig(configFileName.value + '.toml', toml.stringify(formData.value))
      dialogVisible.value = false
      configFileName.value = ''
      ElNotification({
        title: t('common.reminder'),
        message: t('common.accessSuccess'),
        type: 'success',
        duration: 2000
      })
    } catch (e: any) {
      ElNotification({
        title: t('common.reminder'),
        message: String(e?.message || e),
        type: 'error',
        duration: 2000
      })
    } finally {
      saveLoading.value = false
    }
  } else {
    try {
      saveLoading.value = true
      await saveCompatibleConfig(configFileName.value + '.toml', dataConfig.value)
      dialogVisible.value = false
      configFileName.value = ''
      ElNotification({
        title: t('common.reminder'),
        message: t('common.accessSuccess'),
        type: 'success',
        duration: 2000
      })
    } catch (e: any) {
      ElNotification({
        title: t('common.reminder'),
        message: String(e?.message || e),
        type: 'error',
        duration: 5000
      })
    } finally {
      saveLoading.value = false
    }
  }
  await getConfigList()
}

/**
 * 保存已有配置文件，并处理表单模式与编辑器模式的持久化差异。
 */
const saveConfigAction = async () => {
  const logsDirPath = await getLogsDir()
  if (editType.value === 'form') {
    // 验证必填 formRef
    if (!(await formRef.value.validateForm())) {
      return
    }
    if (formData.value) {
      saveLoading.value = true
      try {
        // formData.value.file_logger.dir = formData.value.file_logger.dir
        //   ? formData.value.file_logger.dir
        //   : logsDir.value
        formData.value.file_logger.dir = logsDirPath
        formData.value.file_logger.file = configFileName.value
        if (
          !formData.value.proxy_network ||
          formData.value.proxy_network?.length === 0 ||
          formData.value.proxy_network![0].cidr === undefined
        ) {
          formData.value.proxy_network = undefined
        }
        if (
          !formData.value.peer ||
          formData.value.peer?.length === 0 ||
          formData.value.peer![0].uri === undefined
        ) {
          formData.value.peer = undefined
        }
        if (!formData.value.console_logger || formData.value.console_logger?.level === undefined) {
          formData.value.console_logger = undefined
        }
        if (
          !formData.value.network_identity?.network_name &&
          !formData.value.network_identity?.network_secret
        ) {
          formData.value.network_identity = undefined
        }
        if (
          !formData.value.vpn_portal_config?.wireguard_listen &&
          !formData.value.vpn_portal_config?.client_cidr &&
          !formData.value.vpn_portal_config?.clients?.length
        ) {
          formData.value.vpn_portal_config = undefined
        }
        // 清理空值字段
        if (formData.value.tcp_whitelist === '') {
          formData.value.tcp_whitelist = undefined
        }
        if (formData.value.udp_whitelist === '') {
          formData.value.udp_whitelist = undefined
        }
        if (formData.value.ipv6 === '') {
          formData.value.ipv6 = undefined
        }
        if (
          Array.isArray(formData.value.rpc_portal_whitelist) &&
          formData.value.rpc_portal_whitelist.length === 0
        ) {
          formData.value.rpc_portal_whitelist = undefined
        }
        if (formData.value.flags?.socks5 === '') {
          formData.value.flags.socks5 = undefined
        }
        if (formData.value.flags?.tld_dns_zone === '') {
          formData.value.flags.tld_dns_zone = undefined
        }
        if (formData.value.flags?.ipv6_listener === '') {
          formData.value.flags.ipv6_listener = undefined
        }
        cleanupOptionalFormFields(formData.value)
        if (!formData.value.routes || formData.value.routes.length === 0) {
          formData.value.routes = undefined
        }
        await saveCompatibleConfig(configFileName.value + '.toml', toml.stringify(formData.value))
        dialogVisible.value = false
        configFileName.value = ''
        ElNotification({
          title: t('common.reminder'),
          message: t('common.accessSuccess'),
          type: 'success',
          duration: 2000
        })
      } catch (e: any) {
        ElNotification({
          title: t('common.reminder'),
          message: String(e?.message || e),
          type: 'error',
          duration: 8000
        })
      } finally {
        saveLoading.value = false
      }
    }
  } else {
    try {
      saveLoading.value = true
      await saveCompatibleConfig(configFileName.value + '.toml', dataConfig.value)
      configFileName.value = ''
      dialogVisible.value = false
      ElNotification({
        title: t('common.reminder'),
        message: t('common.accessSuccess'),
        type: 'success',
        duration: 2000
      })
    } catch (e: any) {
      ElNotification({
        title: t('common.reminder'),
        message: String(e?.message || e),
        type: 'error',
        duration: 8000
      })
    } finally {
      saveLoading.value = false
    }
  }
  await getConfigList()
}
const delConfig = async (row?: any) => {
  ElMessageBox.confirm(t('common.delMessage'), t('common.delWarning'), {
    confirmButtonText: t('common.delOk'),
    cancelButtonText: t('common.delCancel'),
    type: 'warning'
  })
    .then(async () => {
      if (getOsType() === 'windows') {
        const serviceStatus = await checkServiceOnWindows(PREFIX_SVC + row?.configFileName)
        if (serviceStatus) {
          await uninstallServiceOnWindows(PREFIX_SVC + row?.configFileName)
        }
      }
      await deleteFileOrDir(CONFIG_PATH + '/' + row?.fileName)
      ElNotification({
        title: t('common.reminder'),
        message: t('common.delSuccess'),
        type: 'success'
      })
    })
    .finally(async () => {
      await getConfigList()
    })
}
const installServiceHandle = async (row: any) => {
  info(`准备安装服务:${JSON.stringify(row)}`)

  // 验证 CLI 可用性
  const res = await runEasyTierCli(['-V'])
  if (res === 403) {
    ElNotification({
      title: t('common.reminder'),
      message:
        'easytier-core 或 easytier-cli 不存在或无可执行权限，请到设置页下载安装，或授予可执行权限',
      type: 'error',
      duration: 6000
    })
    return
  }

  // 加载配置或使用默认值
  const savedConfig = getServiceInstallConfig(row.configFileName)

  // 获取当前用户名
  const username = await getCurrentUsername()

  serviceInstallForm.value = {
    installMethod: savedConfig.installMethod || easyTierStore.defaultServiceInstallMethod,
    description: savedConfig.description || `EasyTier 组网,服务配置:${row.configFileName}`,
    displayName: savedConfig.displayName || `EasyTier 组网 ${row.configFileName}`,
    enableAutostart: savedConfig.enableAutostart ?? easyTierStore.defaultEnableAutostart,
    username: savedConfig.username || username,
    password: savedConfig.password || ''
  }

  currentInstallRow.value = row
  installServiceDialogVisible.value = true
}

/** 安装服务前适配并校验配置，避免注册无法启动的旧字段配置。 */
const confirmInstallService = async () => {
  const row = currentInstallRow.value
  if (!row) return

  installServiceDialogVisible.value = false

  // 保存配置
  saveServiceInstallConfig(row.configFileName, serviceInstallForm.value)

  const configPath = await join(await getConfigDir(), row.fileName)
  const serviceName = PREFIX_SVC + row.configFileName

  // 安装前校验配置文件，避免把无效配置注册成开机自启服务
  const checkResult = await prepareConfigForRun(row.fileName)
  if (!checkResult.valid) {
    ElNotification({
      title: t('common.reminder'),
      message:
        t('easytier.configCheckFailed') + (checkResult.message ? `：${checkResult.message}` : ''),
      type: 'error',
      duration: 8000
    })
    return
  }

  let result = false

  if (serviceInstallForm.value.installMethod === 'official') {
    // 检查官方 CLI 支持
    const supported = await checkOfficialCliSupport()
    if (!supported) {
      ElMessageBox.confirm(
        '当前版本不支持官方服务管理功能，是否使用 NSSM 方式安装？',
        t('common.reminder'),
        {
          confirmButtonText: t('common.ok'),
          cancelButtonText: t('common.cancel'),
          type: 'warning'
        }
      ).then(async () => {
        serviceInstallForm.value.installMethod = 'nssm'
        const args = await buildCoreArgsWithLogConfig(row.fileName, configPath)
        const installOptions =
          serviceInstallForm.value.username && serviceInstallForm.value.password
            ? {
                username: serviceInstallForm.value.username,
                password: serviceInstallForm.value.password
              }
            : undefined
        result = (await installServiceOnWindows(serviceName, args, installOptions)) as boolean
        handleInstallResult(result)
      })
      return
    }

    result = (await installServiceWithOfficialCli(serviceName, configPath, row.fileName, {
      description: serviceInstallForm.value.description,
      displayName: serviceInstallForm.value.displayName,
      disableAutostart: !serviceInstallForm.value.enableAutostart
    })) as boolean
  } else {
    const args = await buildCoreArgsWithLogConfig(row.fileName, configPath)
    const installOptions =
      serviceInstallForm.value.username && serviceInstallForm.value.password
        ? {
            username: serviceInstallForm.value.username,
            password: serviceInstallForm.value.password
          }
        : undefined
    result = (await installServiceOnWindows(serviceName, args, installOptions)) as boolean
  }

  handleInstallResult(result)
}

const handleInstallResult = (result: boolean) => {
  if (result) {
    ElNotification({
      title: t('common.reminder'),
      message: '服务安装成功',
      type: 'success',
      duration: 3000
    })
  } else {
    ElNotification({
      title: t('common.reminder'),
      message: '服务安装失败',
      type: 'error',
      duration: 3000
    })
  }
  getConfigList()
}

const uninstallServiceHandle = async (row: any) => {
  ElMessageBox.confirm(t('easytier.uninstallServiceMessage'), t('common.reminder'), {
    confirmButtonText: t('common.ok'),
    cancelButtonText: t('common.cancel'),
    type: 'warning'
  }).then(async () => {
    const serviceName = PREFIX_SVC + row.configFileName
    const state = await getWindowsConfigRuntime(row.fileName || row.configFileName + '.toml')
    if (state.registration !== 'installed' || state.services.length !== 1) {
      ElNotification({ message: t('runtime.unknownBlocked'), type: 'warning' })
      await checkServiceStatus()
      return
    }
    const installMethod = state.services[0].nssm ? 'nssm' : 'official'

    let res = false
    if (installMethod === 'official') {
      res = (await uninstallServiceWithOfficialCli(serviceName)) as boolean
    } else {
      res = (await uninstallServiceOnWindows(state.services[0].name)) as boolean
    }

    info(`卸载服务:${JSON.stringify(res)}`)
    if (res) {
      ElNotification({
        title: t('common.reminder'),
        message: '服务卸载成功',
        type: 'success',
        duration: 3000
      })
    }
    getConfigList()
  })
}
const serviceActionBusy = ref(false)
/** 执行 Windows 服务启停操作：点击后立即给出初始进度通知，结束后替换为结果提示。 */
const serviceAction = async (row: RunningItem, action: 'start' | 'stop') => {
  if (serviceActionBusy.value) return
  serviceActionBusy.value = true
  const pendingNotice = ElNotification({
    title: t(action === 'start' ? 'runtime.serviceStartingTitle' : 'runtime.serviceStoppingTitle'),
    message: t(
      action === 'start' ? 'runtime.serviceStartingMessage' : 'runtime.serviceStoppingMessage'
    ),
    type: 'info',
    duration: 6000
  })
  try {
    await changeWindowsService(row.fileName || row.configFileName + '.toml', action)
    pendingNotice.close()
    ElNotification({
      title: t('common.reminder'),
      message: t('runtime.serviceActionSent'),
      type: 'success',
      duration: 4000
    })
  } catch (e) {
    pendingNotice.close()
    const key = (e as Error).message
    ElNotification({
      title: t('common.reminder'),
      message: t(key.startsWith('runtime.') ? key : 'runtime.unknownBlocked'),
      type: 'warning',
      duration: 5000
    })
  } finally {
    await checkServiceStatus()
    serviceActionBusy.value = false
  }
}
const startServiceHandle = (row: RunningItem) => serviceAction(row, 'start')
const stopServiceHandle = (row: RunningItem) => serviceAction(row, 'stop')
const createServerConfig = async () => {
  formData.value = cloneDeep(DefaultData.defaultFormData)
  const hostname = await getHostname()
  configFileName.value = hostname + '_server'
  if (await checkConfigFileName()) {
    configFileName.value = hostname + '_server' + Math.floor(Math.random() * 100)
  }
  editType.value = 'form'
  if (!formData.value.network_identity) {
    formData.value.network_identity = {}
  }
  formData.value.network_identity.network_name = 'default'
  formData.value.hostname = hostname + '_server'
  formData.value.instance_name = hostname + '_server'
  formData.value.listeners = [
    'tcp://0.0.0.0:11010',
    'udp://0.0.0.0:11010',
    'wg://0.0.0.0:11011',
    'ws://0.0.0.0:11011/',
    'wss://0.0.0.0:11012/'
  ]
  await addConfigAction()
  // quickDialogVisible.value = false
}

watch(configFileName, (value) => {
  formData.value.file_logger.file = value
})
usePageRefresh(async (first) => {
  if (first) {
    attachConsole()
    easyTierStore.setOs(getOsType())
  }
  if (!dialogVisible.value) {
    await Promise.all([getConfigList(), first && getLogsDir().then((dir) => (logsDir.value = dir))])
  } else if (!first) {
    await checkServiceStatus()
  }
})
</script>

<template>
  <div class="flex w-100% h-100%">
    <ContentWrap class="flex-[3]">
      <div class="flex items-center justify-between gap-12px mb-12px flex-wrap">
        <div class="flex">
          <el-button-group>
            <el-button type="primary" @click="AddAction">
              <Icon icon="ep:plus" class="mr-4px" />
              {{ t('easytier.addNetConfig') }}
            </el-button>
            <el-button color="#48D1CC" @click="AddFormAction">
              <Icon icon="ep:document" class="mr-4px" />
              {{ t('easytier.addNetConfigForm') }}
            </el-button>
            <el-button type="info" @click="createServerConfig">
              <Icon icon="ep:set-up" class="mr-4px" />
              {{ t('easytier.createServerConfig') }}
            </el-button>
          </el-button-group>
        </div>
        <div class="flex items-center gap-8px">
          <el-popover
            v-if="easyTierStore.os === 'windows' && noticeCollapsed"
            :trigger="['hover', 'click']"
            :width="400"
            placement="bottom-end"
          >
            <template #reference>
              <el-button type="info" plain>
                <el-icon class="mr-4px">
                  <InfoFilled />
                </el-icon>
                {{ t('runtime.usageGuide') }}
              </el-button>
            </template>
            <div class="config-guide-popover">
              <div class="config-guide-title">{{ t('runtime.usageGuide') }}</div>
              <div class="config-guide-item">
                <div class="config-guide-item-title">{{ t('runtime.pathTitle') }}</div>
                <p class="config-guide-item-desc">{{ t('runtime.pathHint') }}</p>
              </div>
              <div class="config-guide-item">
                <div class="config-guide-item-title">{{ t('runtime.direct') }}</div>
                <p class="config-guide-item-desc">{{ t('runtime.workbenchHint') }}</p>
              </div>
              <div class="config-guide-item">
                <div class="config-guide-item-title">{{ t('runtime.service') }}</div>
                <p class="config-guide-item-desc">{{ t('runtime.serviceHint') }}</p>
              </div>
              <div class="config-guide-footer">
                <el-button type="primary" link size="small" @click="setNoticeCollapsed(false)">
                  {{ t('runtime.showNotice') }}
                </el-button>
              </div>
            </div>
          </el-popover>

          <el-button type="success" plain @click="refreshAction">
            <Icon icon="ep:refresh" class="mr-4px" />
            {{ t('common.refresh') }}
          </el-button>
        </div>
      </div>

      <div v-if="easyTierStore.os === 'windows' && !noticeCollapsed" class="config-notice-bar">
        <div class="config-notice-main">
          <el-icon class="config-notice-icon" :size="15">
            <InfoFilled />
          </el-icon>
          <span class="config-notice-text">{{ t('runtime.configNoticeBrief') }}</span>
        </div>
        <div class="config-notice-actions">
          <el-popover :trigger="['hover', 'click']" :width="400" placement="bottom-end">
            <template #reference>
              <el-button type="primary" link size="small" class="config-notice-detail-btn">
                {{ t('runtime.viewDetails') }}
              </el-button>
            </template>
            <div class="config-guide-popover">
              <div class="config-guide-title">{{ t('runtime.usageGuide') }}</div>
              <div class="config-guide-item">
                <div class="config-guide-item-title">{{ t('runtime.pathTitle') }}</div>
                <p class="config-guide-item-desc">{{ t('runtime.pathHint') }}</p>
              </div>
              <div class="config-guide-item">
                <div class="config-guide-item-title">{{ t('runtime.direct') }}</div>
                <p class="config-guide-item-desc">{{ t('runtime.workbenchHint') }}</p>
              </div>
              <div class="config-guide-item">
                <div class="config-guide-item-title">{{ t('runtime.service') }}</div>
                <p class="config-guide-item-desc">{{ t('runtime.serviceHint') }}</p>
              </div>
            </div>
          </el-popover>
          <el-tooltip :content="t('runtime.hideNotice')" placement="top" :show-after="300">
            <button
              type="button"
              class="config-notice-close"
              :aria-label="t('runtime.hideNotice')"
              @click="setNoticeCollapsed(true)"
            >
              <el-icon :size="13">
                <Close />
              </el-icon>
            </button>
          </el-tooltip>
        </div>
      </div>

      <el-table
        :data="easyTierStore.configList"
        :height="tableHeight"
        table-layout="fixed"
        empty-text="No Data"
        border
        stripe
        class="config-table"
      >
        <el-table-column
          type="index"
          label="序号"
          :index="1"
          width="70"
          header-align="center"
          align="center"
        />
        <el-table-column
          prop="configFileName"
          label="网络名称"
          header-align="center"
          align="center"
          show-overflow-tooltip
          sortable
        >
          <template #default="{ row }">
            <span class="font-600">{{ row.configFileName }}</span>
          </template>
        </el-table-column>
        <el-table-column
          v-if="easyTierStore.os === 'windows'"
          width="135"
          header-align="center"
          align="center"
        >
          <template #header>
            <span class="inline-flex items-center justify-center gap-4px">
              <span>{{ t('runtime.label') }}</span>
              <RunModeHelpPopover :icon-size="14" />
            </span>
          </template>
          <template #default="{ row }">
            <RunModeBadge :mode="row.runMode || 'unknown'" :show-label="false" :show-help="false" />
          </template>
        </el-table-column>
        <el-table-column
          prop="serviceStatus"
          :label="t('runtime.serviceStatus')"
          header-align="center"
          align="center"
          width="120"
          v-if="easyTierStore.os === 'windows'"
        >
          <template #default="{ row }">
            <el-tag
              v-if="row.serviceStatus === '运行中'"
              type="success"
              effect="dark"
              round
              size="small"
            >
              {{ t('runtime.status.' + row.serviceStatus) }}
            </el-tag>
            <el-tag
              v-else-if="row.serviceStatus === '停止'"
              type="info"
              effect="plain"
              round
              size="small"
            >
              {{ t('runtime.status.' + row.serviceStatus) }}
            </el-tag>
            <el-tag v-else type="warning" effect="light" round size="small">
              {{ t('runtime.status.' + (row.serviceStatus || '未知')) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="配置管理" width="240" header-align="center" align="center">
          <template #default="{ row }">
            <div class="flex justify-center">
              <el-button type="primary" size="small" @click="edit(row)">
                <Icon icon="ep:edit" class="mr-2px" />
                {{ t('easytier.editNetConfig') }}
              </el-button>
              <el-button type="success" size="small" @click="editForm(row)">
                <Icon icon="ep:document" class="mr-2px" />
                {{ t('easytier.editNetConfigForm') }}
              </el-button>
              <el-button type="danger" size="small" @click="delConfig(row)">
                <Icon icon="ep:delete" class="mr-2px" />
                {{ t('exampleDemo.del') }}
              </el-button>
            </div>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('runtime.serviceOperations')"
          width="200"
          header-align="center"
          align="center"
          v-if="easyTierStore.os === 'windows'"
        >
          <template #default="{ row }">
            <div class="flex flex-col gap-5px">
              <div class="flex justify-center gap-5px">
                <el-button
                  type="success"
                  size="small"
                  plain
                  @click="startServiceHandle(row)"
                  :disabled="
                    serviceActionBusy || row.serviceStatus !== '停止' || row.runMode === 'unknown'
                  "
                >
                  {{ t('runtime.startService') }}
                </el-button>
                <el-button
                  type="warning"
                  size="small"
                  plain
                  @click="stopServiceHandle(row)"
                  :disabled="
                    serviceActionBusy || row.serviceStatus !== '运行中' || row.runMode === 'unknown'
                  "
                >
                  {{ t('runtime.stopService') }}
                </el-button>
              </div>
              <div class="flex justify-center gap-5px">
                <el-button
                  type="primary"
                  size="small"
                  link
                  @click="installServiceHandle(row)"
                  :disabled="row.serviceStatus !== '未安装'"
                >
                  安装服务
                </el-button>
                <el-button
                  type="danger"
                  size="small"
                  link
                  @click="uninstallServiceHandle(row)"
                  :disabled="row.serviceStatus === '未安装'"
                >
                  卸载服务
                </el-button>
              </div>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <div class="mt-20px flex justify-end">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :page-sizes="[10, 20, 30, 40, 50, 100]"
          background
          layout="total, sizes, prev, pager, next, jumper"
          :total="total"
        />
      </div>
    </ContentWrap>

    <Dialog v-model="dialogVisible" :title="dialogTitle" width="80%" maxHeight="70vh">
      <div>
        <el-form-item
          label="配置名称"
          :validate-status="errorMessage ? 'error' : ''"
          :error="errorMessage"
        >
          <el-input
            v-model="configFileName"
            placeholder="请输入配置名称 (字母、数字、-、_)"
            style="width: 100%"
            :disabled="actionType === 'edit'"
            @blur="checkConfigFileName"
            @change="configFileNameChange"
            clearable
          >
            <template #prefix>
              <Icon icon="ep:collection-tag" />
            </template>
            <template #append>
              <el-tooltip trigger="click" content="将作为配置文件名和服务名" placement="top">
                <Icon icon="ep:info-filled" class="cursor-pointer" />
              </el-tooltip>
            </template>
          </el-input>
        </el-form-item>
      </div>

      <div class="dialog-content">
        <Form v-if="editType === 'form'" v-model:form-data="formData" ref="formRef" />
        <div
          class="edit-container h-60vh border-1px border-solid border-[var(--el-border-color)]"
          v-else
        >
          <CodeEditor
            ref="MonacoEditRef"
            v-model="dataConfig"
            language="toml"
            :languageSelector="false"
            :themeSelector="false"
          />
        </div>
      </div>

      <template #footer>
        <div class="flex justify-between items-center w-100%">
          <div class="text-12px text-[var(--el-text-color-secondary)]">
            <Icon icon="ep:info-filled" class="mr-4px" />
            部分字段点击名称或输入时会有提示
          </div>
          <div class="flex gap-10px">
            <el-button @click="dialogVisible = false">{{ t('dialogDemo.close') }}</el-button>
            <el-button
              v-if="actionType === 'add'"
              type="primary"
              :loading="saveLoading"
              @click="addConfigAction"
            >
              {{ t('exampleDemo.add') }}
            </el-button>
            <el-button
              v-if="actionType === 'edit'"
              type="primary"
              :loading="saveLoading"
              @click="saveConfigAction"
            >
              {{ t('exampleDemo.save') }}
            </el-button>
          </div>
        </div>
      </template>
    </Dialog>

    <!-- 服务安装配置对话框 -->
    <ElDialog
      v-model="installServiceDialogVisible"
      :title="
        t('easytier.installServiceDialogTitle', { configName: currentInstallRow?.configFileName })
      "
      width="600px"
    >
      <ElForm :model="serviceInstallForm" label-width="120px">
        <ElFormItem :label="t('easytier.serviceInstallMethod')">
          <ElRadioGroup v-model="serviceInstallForm.installMethod">
            <ElRadio label="nssm">{{ t('easytier.installMethodNssm') }}</ElRadio>
            <ElRadio label="official">{{ t('easytier.installMethodOfficial') }}</ElRadio>
          </ElRadioGroup>
        </ElFormItem>

        <template v-if="serviceInstallForm.installMethod === 'nssm'">
          <ElFormItem label="运行用户">
            <ElInput
              v-model="serviceInstallForm.username"
              placeholder="留空使用 LocalSystem（管理员权限）"
            />
            <template #extra>
              <el-text size="small">当前用户名，留空使用 LocalSystem（管理员权限）</el-text>
            </template>
          </ElFormItem>

          <ElFormItem label="用户密码" v-if="serviceInstallForm.username">
            <ElInput
              v-model="serviceInstallForm.password"
              type="password"
              placeholder="请输入用户密码"
              show-password
            />
            <template #extra>
              <el-text size="small">使用当前用户运行服务需要提供密码</el-text>
            </template>
          </ElFormItem>
        </template>

        <template v-if="serviceInstallForm.installMethod === 'official'">
          <ElFormItem :label="t('easytier.serviceDisplayName')">
            <ElInput v-model="serviceInstallForm.displayName" />
          </ElFormItem>

          <ElFormItem :label="t('easytier.serviceDescription')">
            <ElInput v-model="serviceInstallForm.description" type="textarea" :rows="2" />
          </ElFormItem>

          <ElFormItem :label="t('easytier.serviceAutostart')">
            <ElSwitch v-model="serviceInstallForm.enableAutostart" />
          </ElFormItem>
          <el-text
            >注意：如果使用官方安装方法则无法识别多个配置文件，一旦安装成功，所有配置都会显示安装，暂时没有找到较好的解决方法</el-text
          >
        </template>
      </ElForm>

      <template #footer>
        <ElButton @click="installServiceDialogVisible = false">{{ t('common.cancel') }}</ElButton>
        <ElButton type="primary" @click="confirmInstallService">{{ t('common.ok') }}</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<style lang="less" scoped>
.config-notice-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 12px;
  margin-bottom: 10px;
  background-color: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 6px;
}

.config-notice-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.config-notice-icon {
  color: var(--el-color-primary);
  flex-shrink: 0;
}

.config-notice-text {
  overflow: hidden;
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-regular);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.config-notice-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.config-notice-detail-btn {
  padding: 0 2px;
  font-size: 12px;
}

.config-notice-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: 4px;
  transition:
    color 0.2s ease,
    background-color 0.2s ease;

  &:hover {
    color: var(--el-text-color-primary);
    background-color: var(--el-fill-color);
  }
}

.config-guide-popover {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.config-guide-title {
  padding-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.config-guide-item {
  padding: 8px 10px;
  background-color: var(--el-fill-color-light);
  border-radius: 6px;
}

.config-guide-item-title {
  margin-bottom: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.config-guide-item-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
}

.config-guide-footer {
  display: flex;
  justify-content: flex-end;
  padding-top: 6px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.config-table {
  :deep(.el-table__header) {
    th {
      font-weight: 700;
      background-color: var(--el-fill-color-light);
    }
  }
}
</style>
