<template>
  <div class="form">
    <el-form
      :model="localFormData"
      ref="formRef"
      :rules="rules"
      :scroll-to-error="true"
      label-position="right"
      label-width="155px"
      size="default"
      @submit.prevent
    >
      <el-divider direction="horizontal">
        <el-icon class="mr-4px">
          <Setting />
        </el-icon>
        主要参数
      </el-divider>
      <el-alert
        v-if="coreCapabilityReason"
        :title="coreCapabilityReason"
        :type="coreCapabilityError ? 'warning' : 'info'"
        :closable="false"
        class="mb-12px"
      >
        <el-button
          v-if="coreCapabilityError"
          size="small"
          :loading="coreCapabilityLoading"
          @click="loadCoreCapabilities"
          >重新检测内核</el-button
        >
      </el-alert>
      <el-row>
        <el-col :md="24" :sm="24" :xs="24">
          <el-form-item :label="t('easytier.hostname')" prop="hostname">
            <el-input
              v-model="localFormData.hostname"
              type="text"
              maxlength="36"
              show-word-limit
              clearable
            />
          </el-form-item>
        </el-col>
        <el-col :md="24" :sm="24" :xs="24">
          <el-form-item :label="t('easytier.instance_name')" prop="instance_name">
            <el-input
              v-model="localFormData.instance_name"
              type="text"
              maxlength="36"
              show-word-limit
              clearable
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :md="24" :sm="24" :xs="24">
          <el-form-item :label="t('easytier.network_name')" prop="network_identity.network_name">
            <el-input v-model="networkName" type="text" maxlength="36" show-word-limit clearable />
          </el-form-item>
        </el-col>
        <el-col :md="24" :sm="24" :xs="24">
          <el-form-item
            :label="t('easytier.network_secret')"
            prop="network_identity.network_secret"
          >
            <el-input
              v-model="networkSecret"
              type="password"
              :show-password="true"
              maxlength="64"
              clearable
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="10">
        <el-col :md="21" :sm="21" :xs="21">
          <el-form-item prop="machine_id">
            <template #label>
              {{ t('easytier.machine_id') }}
              <el-tooltip
                trigger="click"
                content="机器 ID，用于 Web 配置服务器识别机器，断线重连后恢复配置。默认从系统获取。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input
              v-model="localFormData.machine_id"
              type="text"
              placeholder="默认从系统获取，建议保持唯一"
              clearable
            />
          </el-form-item>
        </el-col>
        <el-col :md="2" :sm="2" :xs="2">
          <el-button @click="generateMachineId" :icon="Refresh">生成</el-button>
        </el-col>
      </el-row>
      <CoreOptions
        v-model:config="localFormData"
        section="state"
        :help="coreHelp"
        :capability-reason="coreCapabilityReason"
      />
      <el-row>
        <el-col :md="8" :sm="8" :xs="8">
          <el-form-item :label="t('easytier.dhcp')" prop="dhcp">
            <el-switch v-model="dhcpEnabled" />
          </el-form-item>
        </el-col>
        <el-col :md="8" :sm="8" :xs="8">
          <el-form-item :label="t('easytier.ipv4Vir')" prop="ipv4" label-width="70">
            <el-input v-model="localFormData.ipv4" type="text" :disabled="ipv4Disabled" clearable />
          </el-form-item>
        </el-col>
        <el-col :md="8" :sm="8" :xs="8">
          <el-form-item :label="t('easytier.ipv6Vir')" prop="ipv4" label-width="70">
            <el-input
              v-model="localFormData.ipv6"
              type="text"
              :disabled="!!localFormData.dhcpv6"
              clearable
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :md="24" :sm="24" :xs="24">
          <CoreOptions
            v-model:config="localFormData"
            section="addresses"
            :help="coreHelp"
            :capability-reason="coreCapabilityReason"
          />
          <el-form-item prop="peer">
            <template #label>
              {{ t('easytier.peers') }}
              <el-tooltip trigger="click" content="支持手动输入" placement="top">
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-select
              v-model="peers"
              @change="peerChange"
              clearable
              filterable
              allow-create
              default-first-option
              multiple
            >
              <el-option
                v-for="(item, index) in peersOptions"
                :key="index"
                :label="item.name"
                :value="item.address"
              >
                <span style="float: left">{{ item.name }}</span>
                <span style="float: right; font-size: 13px; color: var(--el-text-color-secondary)">
                  {{ item.version }}
                </span>
              </el-option>
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :md="24" :sm="24" :xs="24">
          <el-form-item prop="external_node">
            <template #label>
              {{ t('easytier.external_node') }}
              <el-tooltip
                trigger="click"
                content="使用公共共享节点来发现对等节点，例如：tcp://public.easytier.top:11010"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input
              v-model="localFormData.external_node"
              type="text"
              placeholder="tcp://public.easytier.top:11010"
              clearable
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :md="24" :sm="12" :xs="12">
          <el-form-item prop="listeners">
            <template #label>
              {{ t('easytier.listeners') }}
              <el-tooltip trigger="click" content="支持手动输入" placement="top">
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-select
              v-model="localFormData.listeners"
              clearable
              filterable
              allow-create
              default-first-option
              multiple
            >
              <el-option
                v-for="(item, index) in listenersOptions"
                :key="index"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.no_listener">
            <template #label>
              {{ t('easytier.no_listener') }}
              <el-tooltip
                trigger="click"
                content="不监听任何端口，只主动连接到对等节点。配置格式：已在 2.7.0 开发构建验证使用显式空监听列表，不写入 flags.no_listener。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="noListener" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :md="24" :sm="12" :xs="12">
          <el-form-item prop="mapped_listeners">
            <template #label>
              {{ t('easytier.mapped_listeners') }}
              <el-tooltip
                trigger="click"
                content="手动指定监听器的公网地址，其他节点可以使用该地址连接到本节点。例如：tcp://123.123.123.123:11223，可以指定多个"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-select
              v-model="localFormData.mapped_listeners"
              clearable
              filterable
              allow-create
              default-first-option
              multiple
            >
              <el-option
                v-for="(item, index) in mappedListenersOptions"
                :key="index"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item prop="proxy_network.cidr">
            <template #label>
              {{ t('easytier.proxy_network') }}
              <el-tooltip trigger="click" content="支持手动输入" placement="top">
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-select
              v-model="proxyNetwork"
              @change="proxyNetworkChange"
              clearable
              filterable
              allow-create
              default-first-option
              multiple
            >
              <el-option
                v-for="(item, index) in proxy_network_cidrOptions"
                :key="index"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item prop="routes">
            <template #label>
              {{ t('easytier.routes') }}
              <el-tooltip
                trigger="click"
                content="路由，将流量路由到指定的网络。例如：10.0.0.0/8"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <div class="stun-select-wrapper">
              <el-select
                v-model="localFormData.routes"
                clearable
                filterable
                allow-create
                multiple
                placeholder="例如：10.0.0.0/8"
                class="stun-select"
              >
                <el-option
                  v-for="(item, index) in manualRoutes"
                  :key="index"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </div>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :md="12" :sm="12" :xs="12">
          <el-form-item prop="vpn_portal_config.client_cidr">
            <template #label>
              {{ t('easytier.vpn_client_cidr') }}
              <el-tooltip
                trigger="click"
                content="旧版 WireGuard 客户端地址池，例如：10.14.14.0/24。已验证 2.7.0 开发构建不再接受此字段，请使用下方具名客户端配置；旧格式仍保留供旧内核使用。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input
              v-model="vpnClientCidr"
              type="text"
              placeholder="旧内核地址池；新版请使用下方客户端列表"
              clearable
            />
          </el-form-item>
        </el-col>
        <el-col :md="12" :sm="12" :xs="12">
          <el-form-item prop="vpn_portal_config.wireguard_listen" label-width="45%">
            <template #label>
              {{ t('easytier.vpn_wireguard_listen') }}
              <el-tooltip
                trigger="click"
                content="WireGuard监听地址，例如：0.0.0.0:11010"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input v-model="vpnWireguardListen" type="text" clearable />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <CoreOptions
            v-model:config="localFormData"
            section="portal"
            :help="coreHelp"
            :capability-reason="coreCapabilityReason"
          />
          <el-form-item prop="stun_servers">
            <template #label>
              {{ t('easytier.stun_servers') }}
              <el-tooltip
                trigger="click"
                content="IPv4 STUN 服务器列表，用于 NAT 穿透。支持手动输入，多个服务器。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <div class="stun-select-wrapper">
              <el-select
                v-model="localFormData.stun_servers"
                clearable
                filterable
                :filter-method="filterStunServers"
                allow-create
                default-first-option
                multiple
                placeholder="例如：stun.nas.net:3478"
                class="stun-select"
              >
                <el-option
                  v-for="(item, index) in displayStunServers"
                  :key="index"
                  :label="item"
                  :value="item"
                />
              </el-select>
              <el-button
                :icon="Refresh"
                :loading="stunRefreshing"
                @click="handleRefreshStunServers"
                title="刷新 STUN 服务器列表"
                >刷新</el-button
              >
            </div>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item prop="stun_servers_v6">
            <template #label>
              {{ t('easytier.stun_servers_v6') }}
              <el-tooltip
                trigger="click"
                content="IPv6 STUN 服务器列表，用于 IPv6 NAT 穿透。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-select
              v-model="localFormData.stun_servers_v6"
              clearable
              filterable
              allow-create
              default-first-option
              multiple
              placeholder="例如：stun.nextcloud.com:443"
            >
              <el-option
                v-for="(item, index) in stunServersV6Options"
                :key="index"
                :label="item"
                :value="item"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <CoreOptions
        v-model:config="localFormData"
        section="stun"
        :help="coreHelp"
        :capability-reason="coreCapabilityReason"
      />
      <el-row>
        <el-col :span="24">
          <el-form-item prop="rpc_portal_whitelist">
            <template #label>
              {{ t('easytier.rpc_portal_whitelist') }}
              <el-tooltip
                trigger="click"
                content="RPC 门户白名单，限制哪些 IP 可以访问 RPC 接口。支持 IP 和 CIDR。例如：127.0.0.1,127.0.0.0/8"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-select
              v-model="localFormData.rpc_portal_whitelist"
              clearable
              filterable
              allow-create
              default-first-option
              multiple
              placeholder="127.0.0.1, 127.0.0.0/8"
            >
              <el-option
                v-for="(item, index) in rpcWhitelistOptions"
                :key="index"
                :label="item"
                :value="item"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item prop="socks5_proxy">
            <template #label>
              {{ t('easytier.socks5_proxy') }}
              <el-tooltip
                trigger="click"
                content="SOCKS5 代理地址。例如：socks5://0.0.0.0:1080"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input
              v-model="localFormData.socks5_proxy"
              type="text"
              placeholder="socks5://0.0.0.0:1080"
              clearable
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row class="action-row">
        <div style="flex: 2; min-width: 0; padding-right: 8px">
          <el-form-item prop="exit_nodes">
            <template #label>
              {{ t('easytier.exit_nodes') }}
              <el-tooltip trigger="click" content="支持手动输入" placement="top">
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-select
              v-model="localFormData.exit_nodes"
              clearable
              filterable
              allow-create
              default-first-option
              multiple
            >
              <el-option
                v-for="(item, index) in exit_nodesOptions"
                :key="index"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </div>
        <div style="flex: 1; min-width: 0; padding-right: 8px">
          <el-form-item prop="config_exit_nodes_route" label-width="auto">
            <template #label>
              {{ t('easytier.config_exit_nodes_route') }}
              <el-tooltip
                trigger="click"
                content="自动设置出口路由，如果断网，请关闭"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.config_exit_nodes_route" />
          </el-form-item>
        </div>
        <div style="flex: 1; min-width: 0">
          <el-form-item prop="clear_log_on_run" label-width="auto">
            <template #label>
              {{ t('easytier.clear_log_on_run') }}
              <el-tooltip
                trigger="click"
                content="每次启动该配置前，自动清空对应的日志文件；多实例共用 logs/easytier.log，清空会影响其他实例"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.clear_log_on_run" />
          </el-form-item>
        </div>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="rpc_portal">
            <template #label>
              {{ t('easytier.rpc_portal') }}
              <el-tooltip
                trigger="click"
                content="使用不同的 RPC 端口，可以在首页实时查看节点信息"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input v-model="localFormData.rpc_portal" type="text" clearable />
          </el-form-item>
        </el-col>
      </el-row>
      <el-divider direction="horizontal">
        <el-icon class="mr-4px">
          <Document />
        </el-icon>
        日志设置
      </el-divider>
      <el-row>
        <el-col :span="12">
          <el-form-item :label="t('easytier.file_log_level')" prop="file_logger.level">
            <el-select v-model="localFormData.file_logger.level" clearable>
              <el-option
                v-for="(item, index) in file_logger_levelOptions"
                :key="index"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('easytier.file_log_file')" prop="file_logger.file">
            <el-input v-model="localFormData.file_logger.file" type="text" disabled clearable />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item :label="t('easytier.console_log_level')" prop="console_logger.level">
            <el-select v-model="consoleLogLevel" clearable>
              <el-option
                v-for="(item, index) in file_logger_levelOptions"
                :key="index"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :md="24" :sm="12" :xs="12">
          <el-form-item :label="t('easytier.file_log_dir')" prop="file_logger.dir">
            <el-input
              v-model="localFormData.file_logger.dir"
              :disabled="true"
              type="text"
              clearable
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="file_logger.size">
            <template #label>
              {{ t('easytier.file_log_size') }}
              <el-tooltip
                trigger="click"
                content="单个日志文件大小，单位 MB；留空使用内核默认值 100MB"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input-number
              v-model="fileLogSize"
              :min="1"
              :max="1000"
              placeholder="100"
              controls-position="right"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="file_logger.count">
            <template #label>
              {{ t('easytier.file_log_count') }}
              <el-tooltip
                trigger="click"
                content="最大日志文件数量；留空使用内核默认值 10"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input-number
              v-model="localFormData.file_logger.count"
              :min="1"
              :max="100"
              placeholder="10"
              controls-position="right"
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-divider direction="horizontal">
        <el-icon class="mr-4px">
          <Operation />
        </el-icon>
        其他标志设置
      </el-divider>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.default_protocol">
            <template #label>
              {{ t('easytier.default_protocol') }}
              <el-tooltip trigger="click" content="连接到对等节点时使用的默认协议" placement="top">
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-select v-model="localFormData.flags.default_protocol" clearable>
              <el-option
                v-for="(item, index) in flags_default_protocolOptions"
                :key="index"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.dev_name">
            <template #label>
              {{ t('easytier.dev_name') }}
              <el-tooltip trigger="click" content="TUN接口名称，为空则随机生成" placement="top">
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input
              v-model="localFormData.flags.dev_name"
              type="text"
              maxlength="24"
              show-word-limit
              clearable
            />
          </el-form-item>
        </el-col>
      </el-row>
      <CoreOptions
        v-model:config="localFormData"
        section="socket"
        :help="coreHelp"
        :capability-reason="coreCapabilityReason"
      />
      <el-row :span="24">
        <el-col :span="12">
          <el-form-item prop="flags.latency_first">
            <template #label>
              {{ t('easytier.latency_first') }}
              <el-tooltip
                trigger="click"
                content="延迟优先模式，将尝试使用最低延迟路径转发流量，关闭则使用最短路径"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.latency_first" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.data_compress_algo">
            <template #label
              ><CoreOptionLabel
                :label="t('easytier.compression_algorithm')"
                description="None、Zstd 沿用原配置；LZO 已在所示版本验证，仅在当前内核帮助包含 LZO 时可选。"
                :supported="supportsLzo"
                :unavailable-reason="coreCapabilityReason"
            /></template>
            <el-select
              v-model="localFormData.flags.data_compress_algo"
              @change="compressChange"
              clearable
            >
              <el-option
                v-for="(item, index) in compressionAlgorithmOptions"
                :key="index"
                :label="item.label"
                :value="item.value"
                :disabled="item.value === 3 && !supportsLzo"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item :label="t('easytier.enable_encryption')" prop="flags.enable_encryption">
            <el-switch v-model="localFormData.flags.enable_encryption" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.encryption_algorithm">
            <template #label>
              {{ t('easytier.encryption_algorithm') }}
              <el-tooltip
                trigger="click"
                content="选择加密算法：aes-gcm（默认）、aes-256-gcm、xor（最快）、chacha20"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-select
              v-model="localFormData.flags.encryption_algorithm"
              :disabled="!localFormData.flags.enable_encryption"
              clearable
            >
              <el-option
                v-for="(item, index) in encryptionAlgorithmOptions"
                :key="index"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item :label="t('easytier.enable_ipv6')" prop="flags.enable_ipv6">
            <el-switch v-model="localFormData.flags.enable_ipv6" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.mtu">
            <template #label>
              {{ t('easytier.mtu') }}
              <el-tooltip
                trigger="click"
                content="TUN 设备的 MTU 值。默认：非加密 1380，加密 1360"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input-number
              v-model="localFormData.flags.mtu"
              :min="1200"
              :max="1500"
              :step="10"
              placeholder="默认1380/1360"
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item :label="t('easytier.multi_thread')" prop="flags.multi_thread">
            <el-switch v-model="localFormData.flags.multi_thread" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.multi_thread_count">
            <template #label>
              {{ t('easytier.multi_thread_count') }}
              <el-tooltip
                trigger="click"
                content="独占多线程模式默认及最小为 2；共享运行时默认使用可用 CPU 数，最小为 1。以上规则已在 2.7.0 开发构建验证，首次变更版本尚未确认。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input-number
              v-model="localFormData.flags.multi_thread_count"
              :min="localFormData.manager_runtime?.shared_runtime ? 1 : 2"
              :disabled="
                !localFormData.manager_runtime?.shared_runtime && !localFormData.flags.multi_thread
              "
              placeholder="默认2"
            />
          </el-form-item>
        </el-col>
      </el-row>
      <CoreOptions
        v-model:config="localFormData"
        section="runtime"
        :help="coreHelp"
        :capability-reason="coreCapabilityReason"
      />
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.bind_device">
            <template #label>
              {{ t('easytier.bind_device') }}
              <el-tooltip
                trigger="click"
                content="将连接器的套接字绑定到物理设备以避免路由问题。比如子网代理网段与某节点的网段冲突，绑定物理设备后可以与该节点正常通信"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.bind_device" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.disable_tcp_hole_punching">
            <template #label>
              {{ t('easytier.disable_tcp_hole_punching') }}
              <el-tooltip trigger="click" content="禁用 TCP 打洞功能" placement="top">
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.disable_tcp_hole_punching" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.enable_kcp_proxy">
            <template #label>
              {{ t('easytier.enable_kcp_proxy') }}
              <el-tooltip
                trigger="click"
                content="启用KCP代理，提高在 UDP 丢包网络上的延迟和吞吐量"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.enable_kcp_proxy" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.disable_kcp_input">
            <template #label>
              {{ t('easytier.disable_kcp_input') }}
              <el-tooltip
                trigger="click"
                content="不允许其他节点使用 KCP 代理 TCP 流到此节点。开启 KCP 代理的节点访问此节点时，依然使用原始 TCP 连接"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.disable_kcp_input" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.enable_quic_proxy">
            <template #label>
              {{ t('easytier.enable_quic_proxy') }}
              <el-tooltip
                trigger="click"
                content="启用 QUIC 协议代理，提供更好的性能和连接质量"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.enable_quic_proxy" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.disable_quic_input">
            <template #label>
              {{ t('easytier.disable_quic_input') }}
              <el-tooltip
                trigger="click"
                content="不允许其他节点使用 QUIC 代理 TCP 流到此节点"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.disable_quic_input" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.disable_sym_hole_punching">
            <template #label>
              {{ t('easytier.disable_sym_hole_punching') }}
              <el-tooltip
                trigger="click"
                content="禁用基于生日攻击的对称 NAT (NAT4) UDP 打洞功能。该功能可能被运营商封锁。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.disable_sym_hole_punching" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.no_tun">
            <template #label>
              {{ t('easytier.no_tun') }}
              <el-tooltip
                trigger="click"
                content="no-tun,不创建TUN设备，可以使用子网代理访问节点"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.no_tun" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.use_smoltcp">
            <template #label>
              {{ t('easytier.use_smoltcp') }}
              <el-tooltip
                trigger="click"
                content="use-smoltcp,为子网代理启用smoltcp堆栈"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.use_smoltcp" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.disable_p2p">
            <template #label>
              {{ t('easytier.disable_p2p') }}
              <el-tooltip
                trigger="click"
                content="禁用普通自动 P2P；新版内核仍可与标记 need-p2p 的节点建立连接。此行为已在 2.7.0 开发构建帮助中确认，首次变更版本尚未确认。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.disable_p2p" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.disable_udp_hole_punching">
            <template #label>
              {{ t('easytier.disable_udp_hole_punching') }}
              <el-tooltip
                trigger="click"
                content="disable-udp-hole-punching,禁用UDP打洞功能"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.disable_udp_hole_punching" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.p2p_only">
            <template #label>
              {{ t('easytier.p2p_only') }}
              <el-tooltip
                trigger="click"
                content="仅使用 P2P 直连模式，不使用中继节点。可能导致部分节点无法连接。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.p2p_only" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.lazy_p2p">
            <template #label>
              {{ t('easytier.lazy_p2p') }}
              <el-tooltip
                trigger="click"
                content="仅在实际流量需要某个对等节点时才尝试建立 P2P"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.lazy_p2p" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.need_p2p">
            <template #label>
              {{ t('easytier.need_p2p') }}
              <el-tooltip
                trigger="click"
                content="声明即使其他节点启用按需 P2P，也应主动与当前节点建立 P2P"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.need_p2p" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.disable_upnp">
            <template #label>
              {{ t('easytier.disable_upnp') }}
              <el-tooltip
                trigger="click"
                content="禁用监听器运行时 UPnP/NAT-PMP 自动端口映射"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.disable_upnp" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.disable_ipv6">
            <template #label>
              {{ t('easytier.disable_ipv6') }}
              <el-tooltip trigger="click" content="完全禁用 IPv6 功能" placement="top">
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.disable_ipv6" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item :label="t('easytier.enable_exit_node')" prop="flags.enable_exit_node">
            <el-switch v-model="localFormData.flags.enable_exit_node" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item
            prop="flags.relay_all_peer_rpc"
            label-width="auto"
            class="relay-all-peer-rpc-item"
          >
            <template #label>
              {{ t('easytier.relay_all_peer_rpc') }}
              <el-tooltip
                trigger="click"
                content="relay-all-peer-rpc,转发所有对等节点的RPC数据包，即使对等节点不在转发网络白名单中。这可以帮助白名单外网络中的对等节点建立P2P连接"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.relay_all_peer_rpc" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.accept_dns">
            <template #label>
              {{ t('easytier.accept_dns') }}
              <el-tooltip
                trigger="click"
                content="使用魔法DNS，您可以使用域名访问其他节点，例如：<hostname>.et.net。魔法DNS将修改您的系统DNS设置，请谨慎启用。 [env:ET_ACCEPT_DNS=] [possible values: true, false]"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.accept_dns" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.private_mode">
            <template #label>
              {{ t('easytier.private_mode') }}
              <el-tooltip
                trigger="click"
                content="仅允许能验证相同网络密钥的外部网络，或已被信任的凭据节点接入。此行为已在 2.7.0 开发构建帮助中确认，首次变更版本尚未确认。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.private_mode" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="secure_mode.enabled">
            <template #label>
              {{ t('easytier.secure_mode') }}
              <el-tooltip
                trigger="click"
                content="启用安全模式，安全密钥和凭据字段仅在该模式下使用。配置格式：已在 2.7.0 开发构建验证使用顶层 secure_mode 段，不写入 flags.secure_mode。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.secure_mode.enabled" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.proxy_forward_by_system">
            <template #label>
              {{ t('easytier.proxy_forward_by_system') }}
              <el-tooltip
                trigger="click"
                content="proxy-forward-by-system,通过系统路由转发代理流量，而不是通过smoltcp。这可以提高性能，但需要管理员权限。 [env: ET_PROXY_FORWARD_BY_SYSTEM=] [possible values: true, false]"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.proxy_forward_by_system" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="secure_mode.local_private_key">
            <template #label>
              {{ t('easytier.local_private_key') }}
              <el-tooltip
                trigger="click"
                content="安全模式下的本地私钥；留空时由内核随机生成。已在 2.7.0 开发构建验证应写入 secure_mode.local_private_key。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input
              v-model="localFormData.secure_mode.local_private_key"
              type="password"
              :show-password="true"
              clearable
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="secure_mode.local_public_key">
            <template #label>
              {{ t('easytier.local_public_key') }}
              <el-tooltip
                trigger="click"
                content="安全模式下的本地公钥。已在 2.7.0 开发构建验证应写入 secure_mode.local_public_key；指定私钥时公钥必须与其匹配，具体要求由内核校验。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input v-model="localFormData.secure_mode.local_public_key" type="text" clearable />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="credential">
            <template #label>
              {{ t('easytier.credential') }}
              <el-tooltip
                trigger="click"
                content="凭据密钥，用于临时节点加入网络，无需 network_secret"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input
              v-model="localFormData.credential"
              type="password"
              :show-password="true"
              clearable
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="credential_file">
            <template #label>
              {{ t('easytier.credential_file') }}
              <el-tooltip
                trigger="click"
                content="凭据存储文件路径，用于管理节点重启后保留已生成的凭据"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input v-model="localFormData.credential_file" type="text" clearable />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item prop="flags.relay_network_whitelist">
            <template #label>
              {{ t('easytier.relay_network_whitelist') }}
              <el-tooltip trigger="click" placement="top">
                <template #content>
                  <div>
                    中继网络白名单，允许中继流量到这些网络。例如：10.0.0.0/8,192.168.0.0/16</div
                  >
                </template>
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input v-model="localFormData.flags.relay_network_whitelist" type="text" clearable />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item prop="flags.foreign_relay_bps_limit">
            <template #label>
              {{ t('easytier.foreign_relay_bps_limit') }}
              <el-tooltip
                trigger="click"
                content="外部中继带宽限制（字节/秒）。限制通过本节点中继的外部网络流量带宽。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input-number
              v-model="localFormData.flags.foreign_relay_bps_limit"
              :min="0"
              :step="10240"
              placeholder="字节/秒，0 表示不限制"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item prop="flags.instance_recv_bps_limit">
            <template #label>
              {{ t('easytier.instance_recv_bps_limit') }}
              <el-tooltip
                trigger="click"
                content="限制当前网络实例整体入站流量的总接收速率，单位 BPS，0 表示不限制"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input-number
              v-model="localFormData.flags.instance_recv_bps_limit"
              :min="0"
              :step="10240"
              placeholder="字节/秒，0 表示不限制"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.disable_relay_kcp">
            <template #label>
              {{ t('easytier.disable_relay_kcp') }}
              <el-tooltip
                trigger="click"
                content="禁止节点转发 KCP 数据包，防止过度消耗流量"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.disable_relay_kcp" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.disable_relay_quic">
            <template #label>
              {{ t('easytier.disable_relay_quic') }}
              <el-tooltip
                trigger="click"
                content="禁止节点转发 QUIC 数据包，防止过度消耗流量"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.disable_relay_quic" />
          </el-form-item>
        </el-col>
      </el-row>
      <CoreOptions
        v-model:config="localFormData"
        section="relay"
        :help="coreHelp"
        :capability-reason="coreCapabilityReason"
      />
      <el-row>
        <el-col :span="12">
          <el-form-item prop="flags.enable_relay_foreign_network_kcp">
            <template #label>
              {{ t('easytier.enable_relay_foreign_network_kcp') }}
              <el-tooltip
                trigger="click"
                content="作为共享节点时也允许转发其他网络的 KCP 数据包"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.enable_relay_foreign_network_kcp" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.enable_relay_foreign_network_quic">
            <template #label>
              {{ t('easytier.enable_relay_foreign_network_quic') }}
              <el-tooltip
                trigger="click"
                content="作为共享节点时也允许转发其他网络的 QUIC 数据包"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.enable_relay_foreign_network_quic" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item prop="flags.ipv6_listener">
            <template #label>
              {{ t('easytier.ipv6_listener') }}
              <el-tooltip
                trigger="click"
                content="IPv6监听器，用于监听IPv6地址。例如：[::]:11010"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input v-model="localFormData.flags.ipv6_listener" type="text" clearable />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="ipv6_public_addr_provider">
            <template #label>
              {{ t('easytier.ipv6_public_addr_provider') }}
              <el-tooltip
                trigger="click"
                content="将本节点的公网 IPv6 子网共享给其他节点，仅 Linux 支持。配置格式：已在 2.7.0 开发构建验证使用顶层 ipv6_public_addr_provider，而非 flags 字段。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.ipv6_public_addr_provider" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="ipv6_public_addr_auto">
            <template #label>
              {{ t('easytier.ipv6_public_addr_auto') }}
              <el-tooltip
                trigger="click"
                content="自动从共享 IPv6 子网的对等节点获取公网 IPv6 地址。配置格式：已在 2.7.0 开发构建验证使用顶层 ipv6_public_addr_auto，而非 flags 字段。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.ipv6_public_addr_auto" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="ipv6_public_addr_prefix">
            <template #label>
              {{ t('easytier.ipv6_public_addr_prefix') }}
              <el-tooltip
                trigger="click"
                content="手动指定要共享的公网 IPv6 子网，不从系统路由自动检测。配置格式：已在 2.7.0 开发构建验证使用顶层 ipv6_public_addr_prefix，而非 flags 字段。"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input
              v-model="localFormData.ipv6_public_addr_prefix"
              type="text"
              placeholder="2001:db8:abcd::/64"
              clearable
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="flags.enable_udp_broadcast_relay">
            <template #label>
              {{ t('easytier.enable_udp_broadcast_relay') }}
              <el-tooltip
                trigger="click"
                content="仅 Windows：转发物理网卡上的 UDP 广播包，帮助局域网游戏发现房间"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-switch v-model="localFormData.flags.enable_udp_broadcast_relay" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item prop="flags.socks5">
            <template #label>
              {{ t('easytier.socks5') }}
              <el-tooltip
                trigger="click"
                content="SOCKS5代理，用于代理TCP流量。例如：127.0.0.1:1080"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input v-model="localFormData.flags.socks5" type="text" clearable />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item prop="flags.tld_dns_zone">
            <template #label>
              {{ t('easytier.tld_dns_zone') }}
              <el-tooltip
                trigger="click"
                content="自定义顶级域名 DNS 区域。例如：net.et"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input
              v-model="localFormData.flags.tld_dns_zone"
              type="text"
              placeholder="net.et"
              clearable
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item prop="tcp_whitelist">
            <template #label>
              {{ t('easytier.tcp_whitelist') }}
              <el-tooltip
                trigger="click"
                content="TCP port whitelist. Supports single ports (80) and ranges (8000-9000) 2.4以上版本支持"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input v-model="localFormData.tcp_whitelist" type="text" clearable />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item prop="udp_whitelist">
            <template #label>
              {{ t('easytier.udp_whitelist') }}
              <el-tooltip
                trigger="click"
                content="UDP port whitelist. Supports single ports (53) and ranges (5000-6000) 2.4以上版本支持"
                placement="top"
              >
                <el-icon class="label-info-icon">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </template>
            <el-input v-model="localFormData.udp_whitelist" type="text" clearable />
          </el-form-item>
        </el-col>
      </el-row>
      <el-divider direction="horizontal">
        <el-icon class="mr-4px">
          <Connection />
        </el-icon>
        端口转发
      </el-divider>
      <el-row>
        <el-col :span="24">
          <el-form-item label-width="0">
            <div
              class="w-full bg-[var(--el-fill-color-blank)] rounded-8px border border-[var(--el-border-color-lighter)] overflow-hidden"
            >
              <el-table
                :data="localFormData.port_forward"
                style="width: 100%"
                :header-cell-style="{
                  background: 'var(--el-fill-color-light)',
                  color: 'var(--el-text-color-primary)'
                }"
              >
                <el-table-column prop="proto" :label="t('easytier.protocol')" width="120">
                  <template #default="scope">
                    <el-select v-model="scope.row.proto" placeholder="协议">
                      <el-option label="TCP" value="tcp" />
                      <el-option label="UDP" value="udp" />
                    </el-select>
                  </template>
                </el-table-column>
                <el-table-column prop="bind_addr" :label="t('easytier.bind_addr')">
                  <template #default="scope">
                    <el-input
                      v-model="scope.row.bind_addr"
                      placeholder="例如: 0.0.0.0:12345"
                      clearable
                    />
                  </template>
                </el-table-column>
                <el-table-column prop="dst_addr" :label="t('easytier.dst_addr')">
                  <template #default="scope">
                    <el-input
                      v-model="scope.row.dst_addr"
                      placeholder="例如: 10.126.126.1:23456"
                      clearable
                    />
                  </template>
                </el-table-column>
                <el-table-column :label="t('common.action')" width="100" align="center">
                  <template #default="scope">
                    <el-button type="danger" link @click="removePortForward(scope.$index)">
                      <el-icon class="mr-2px">
                        <Delete />
                      </el-icon>
                      {{ t('common.delete') }}
                    </el-button>
                  </template>
                </el-table-column>
                <template #empty>
                  <div class="py-20px text-[var(--el-text-color-secondary)]">
                    暂无端口转发配置，点击下方按钮添加
                  </div>
                </template>
              </el-table>

              <div
                class="p-12px bg-[var(--el-fill-color-extra-light)] border-t border-[var(--el-border-color-lighter)] flex justify-center"
              >
                <el-button type="primary" plain @click="addPortForward">
                  <el-icon class="mr-4px">
                    <Plus />
                  </el-icon>
                  {{ t('easytier.add_port_forward') }}
                </el-button>
              </div>
            </div>
          </el-form-item>
        </el-col>
      </el-row>

      <el-divider direction="horizontal">
        <el-icon class="mr-4px">
          <Key />
        </el-icon>
        {{ t('easytier.aclSection') }}
      </el-divider>
      <el-row>
        <el-col :md="24" :sm="24" :xs="24">
          <el-form-item :label="t('easytier.aclMembers')">
            <el-select
              v-model="aclMembers"
              multiple
              filterable
              allow-create
              default-first-option
              clearable
              :placeholder="t('easytier.aclMembersPlaceholder')"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item :label="t('easytier.aclDeclares')">
            <div
              class="w-full bg-[var(--el-fill-color-blank)] rounded-8px border border-[var(--el-border-color-lighter)] overflow-hidden"
            >
              <el-table
                :data="aclDeclares"
                style="width: 100%"
                :header-cell-style="{
                  background: 'var(--el-fill-color-light)',
                  color: 'var(--el-text-color-primary)'
                }"
              >
                <el-table-column prop="group_name" :label="t('easytier.aclGroupName')" width="220">
                  <template #default="scope">
                    <el-input v-model="scope.row.group_name" clearable />
                  </template>
                </el-table-column>
                <el-table-column prop="group_secret" :label="t('easytier.aclGroupSecret')">
                  <template #default="scope">
                    <el-input
                      v-model="scope.row.group_secret"
                      type="password"
                      :show-password="true"
                      clearable
                    />
                  </template>
                </el-table-column>
                <el-table-column :label="t('common.action')" width="100" align="center">
                  <template #default="scope">
                    <el-button type="danger" link @click="removeAclDeclare(scope.$index)">
                      <el-icon class="mr-2px">
                        <Delete />
                      </el-icon>
                      {{ t('common.delete') }}
                    </el-button>
                  </template>
                </el-table-column>
                <template #empty>
                  <div class="py-20px text-[var(--el-text-color-secondary)]">
                    {{ t('easytier.aclDeclaresEmpty') }}
                  </div>
                </template>
              </el-table>
              <div
                class="p-12px bg-[var(--el-fill-color-extra-light)] border-t border-[var(--el-border-color-lighter)] flex justify-center"
              >
                <el-button type="primary" plain @click="addAclDeclare">
                  <el-icon class="mr-4px">
                    <Plus />
                  </el-icon>
                  {{ t('easytier.aclAddDeclare') }}
                </el-button>
              </div>
              <div class="px-12px py-8px text-12px text-[var(--el-text-color-secondary)]">
                {{ t('easytier.aclDeclaresTip') }}
              </div>
            </div>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row v-for="(chain, ci) in aclChains" :key="ci">
        <el-col :span="24">
          <el-form-item label-width="0">
            <el-card class="w-full" shadow="never">
              <template #header>
                <div class="flex items-center gap-8px flex-wrap">
                  <el-input
                    v-model="chain.name"
                    :placeholder="t('easytier.aclChainName')"
                    style="width: 180px"
                    clearable
                  />
                  <el-select v-model="chain.chain_type" style="width: 110px">
                    <el-option :label="t('easytier.aclChainInbound')" :value="1" />
                    <el-option :label="t('easytier.aclChainOutbound')" :value="2" />
                    <el-option :label="t('easytier.aclChainForward')" :value="3" />
                    <el-option :label="t('easytier.aclUnspecified')" :value="0" />
                  </el-select>
                  <el-select v-model="chain.default_action" style="width: 110px">
                    <el-option :label="t('easytier.aclActionAllow')" :value="1" />
                    <el-option :label="t('easytier.aclActionDeny')" :value="2" />
                  </el-select>
                  <el-switch v-model="chain.enabled" />
                  <el-input
                    v-model="chain.description"
                    :placeholder="t('easytier.aclDescription')"
                    style="flex: 1; min-width: 160px"
                    clearable
                  />
                  <el-button type="danger" link @click="removeAclChain(ci)">
                    <el-icon class="mr-2px">
                      <Delete />
                    </el-icon>
                    {{ t('common.delete') }}
                  </el-button>
                </div>
              </template>
              <el-table
                :data="chain.rules"
                style="width: 100%"
                :header-cell-style="{
                  background: 'var(--el-fill-color-light)',
                  color: 'var(--el-text-color-primary)'
                }"
              >
                <el-table-column prop="name" :label="t('easytier.aclRuleName')" min-width="140">
                  <template #default="scope">
                    <span>{{ scope.row.name || '-' }}</span>
                  </template>
                </el-table-column>
                <el-table-column
                  prop="priority"
                  :label="t('easytier.aclPriority')"
                  width="90"
                  align="center"
                />
                <el-table-column :label="t('easytier.aclAction')" width="90" align="center">
                  <template #default="scope">
                    <el-tag :type="scope.row.action === 2 ? 'danger' : 'success'">
                      {{
                        scope.row.action === 2
                          ? t('easytier.aclActionDeny')
                          : t('easytier.aclActionAllow')
                      }}
                    </el-tag>
                  </template>
                </el-table-column>
                <el-table-column :label="t('easytier.protocol')" width="90" align="center">
                  <template #default="scope">
                    {{ aclProtocolLabel(scope.row.protocol) }}
                  </template>
                </el-table-column>
                <el-table-column :label="t('easytier.aclPorts')" min-width="120">
                  <template #default="scope">
                    <span>{{ (scope.row.ports || []).join(', ') || '-' }}</span>
                  </template>
                </el-table-column>
                <el-table-column :label="t('easytier.aclSourceGroups')" min-width="120">
                  <template #default="scope">
                    <span>{{ (scope.row.source_groups || []).join(', ') || '-' }}</span>
                  </template>
                </el-table-column>
                <el-table-column :label="t('easytier.aclDestGroups')" min-width="120">
                  <template #default="scope">
                    <span>{{ (scope.row.destination_groups || []).join(', ') || '-' }}</span>
                  </template>
                </el-table-column>
                <el-table-column :label="t('easytier.aclEnabled')" width="80" align="center">
                  <template #default="scope">
                    <el-switch v-model="scope.row.enabled" />
                  </template>
                </el-table-column>
                <el-table-column :label="t('common.action')" width="140" align="center">
                  <template #default="scope">
                    <el-button type="primary" link @click="openAclRuleDialog(chain, scope.$index)">
                      {{ t('easytier.aclEdit') }}
                    </el-button>
                    <el-button type="danger" link @click="removeAclRule(chain, scope.$index)">
                      {{ t('common.delete') }}
                    </el-button>
                  </template>
                </el-table-column>
                <template #empty>
                  <div class="py-16px text-[var(--el-text-color-secondary)]">
                    {{ t('easytier.aclRulesEmpty') }}
                  </div>
                </template>
              </el-table>
              <div
                class="p-12px bg-[var(--el-fill-color-extra-light)] border-t border-[var(--el-border-color-lighter)] flex justify-center"
              >
                <el-button type="primary" plain @click="addAclRule(chain)">
                  <el-icon class="mr-4px">
                    <Plus />
                  </el-icon>
                  {{ t('easytier.aclAddRule') }}
                </el-button>
              </div>
            </el-card>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item label-width="0">
            <el-button type="primary" plain @click="addAclChain">
              <el-icon class="mr-4px">
                <Plus />
              </el-icon>
              {{ t('easytier.aclAddChain') }}
            </el-button>
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>

    <el-dialog
      v-model="aclRuleDialogVisible"
      :title="aclRuleEditIndex >= 0 ? t('easytier.aclEditRule') : t('easytier.aclAddRule')"
      width="640px"
      append-to-body
    >
      <el-form :model="aclRuleForm" label-width="150px">
        <el-form-item :label="t('easytier.aclRuleName')">
          <el-input v-model="aclRuleForm.name" clearable />
        </el-form-item>
        <el-form-item :label="t('easytier.aclDescription')">
          <el-input v-model="aclRuleForm.description" clearable />
        </el-form-item>
        <el-form-item :label="t('easytier.aclPriority')">
          <el-input-number v-model="aclRuleForm.priority" :min="0" :max="65535" />
        </el-form-item>
        <el-form-item :label="t('easytier.aclAction')">
          <el-select v-model="aclRuleForm.action" style="width: 200px">
            <el-option :label="t('easytier.aclActionAllow')" :value="1" />
            <el-option :label="t('easytier.aclActionDeny')" :value="2" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('easytier.protocol')">
          <el-select v-model="aclRuleForm.protocol" style="width: 200px">
            <el-option label="TCP" :value="1" />
            <el-option label="UDP" :value="2" />
            <el-option label="ICMP" :value="3" />
            <el-option label="ICMPv6" :value="4" />
            <el-option :label="t('easytier.aclProtocolAny')" :value="5" />
            <el-option :label="t('easytier.aclUnspecified')" :value="0" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('easytier.aclPorts')">
          <el-input v-model="aclRuleForm.portsStr" placeholder="3389, 8000-9000" clearable />
        </el-form-item>
        <el-form-item :label="t('easytier.aclSourcePorts')">
          <el-input v-model="aclRuleForm.sourcePortsStr" clearable />
        </el-form-item>
        <el-form-item :label="t('easytier.aclSourceGroups')">
          <el-input v-model="aclRuleForm.sourceGroupsStr" clearable />
        </el-form-item>
        <el-form-item :label="t('easytier.aclDestGroups')">
          <el-input v-model="aclRuleForm.destGroupsStr" clearable />
        </el-form-item>
        <el-form-item :label="t('easytier.aclSourceIps')">
          <el-input v-model="aclRuleForm.sourceIpsStr" placeholder="10.144.144.2/32" clearable />
        </el-form-item>
        <el-form-item :label="t('easytier.aclDestIps')">
          <el-input v-model="aclRuleForm.destIpsStr" clearable />
        </el-form-item>
        <el-form-item :label="t('easytier.aclRateLimit')">
          <el-input-number v-model="aclRuleForm.rate_limit" :min="0" :step="1024" />
        </el-form-item>
        <el-form-item :label="t('easytier.aclBurstLimit')">
          <el-input-number v-model="aclRuleForm.burst_limit" :min="0" :step="1024" />
        </el-form-item>
        <el-form-item :label="t('easytier.aclStateful')">
          <el-switch v-model="aclRuleForm.stateful" />
        </el-form-item>
        <el-form-item :label="t('easytier.aclEnabled')">
          <el-switch v-model="aclRuleForm.enabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="aclRuleDialogVisible = false">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" @click="saveAclRule">{{ t('common.ok') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { getHostname } from '@/utils/sysUtil'
import { ElMessageBox, FormInstance, FormRules } from 'element-plus'
import { useEasyTierStore } from '@/store/modules/easytier'
import CoreOptions from './CoreOptions.vue'
import CoreOptionLabel from './CoreOptionLabel.vue'
import { getCoreHelp } from '@/utils/configCheckUtil'
import {
  Connection,
  Delete,
  Document,
  InfoFilled,
  Key,
  Operation,
  Plus,
  Refresh,
  Setting
} from '@element-plus/icons-vue'

/**
 * 表单数据类型定义
 */
interface FormData {
  // 允许任意字符串类型的键
  [key: string]: any
}

const { t } = useI18n()
const easyTierStore = useEasyTierStore()
const coreHelp = ref('')
const coreCapabilityLoading = ref(true)
const coreCapabilityError = ref('')
const coreCapabilityReason = computed(() =>
  coreCapabilityLoading.value ? '正在检测内核能力，新增选项暂不可编辑。' : coreCapabilityError.value
)
const supportsLzo = computed(() => /\blzo\b/i.test(coreHelp.value))

/** 每次打开表单只读取一次帮助，各功能分组共享结果；失败可重试且不改已有配置。 */
async function loadCoreCapabilities() {
  coreCapabilityLoading.value = true
  coreCapabilityError.value = ''
  coreHelp.value = ''
  try {
    coreHelp.value = await getCoreHelp()
  } catch (error) {
    coreCapabilityError.value = `无法检测内核能力，相关选项暂不可编辑：${String(error)}`
  } finally {
    coreCapabilityLoading.value = false
  }
}
onMounted(loadCoreCapabilities)
const props = defineProps<{
  formData: FormData
}>()

const emits = defineEmits(['update:formData'])

const localFormData = computed({
  get: () => props.formData,
  set: (value) => {
    emits('update:formData', value)
  }
})

// 嵌套对象的安全访问器，父对象可能被 watcher 置为 undefined
const networkName = computed({
  get: () => localFormData.value.network_identity?.network_name ?? '',
  set: (val) => {
    if (!localFormData.value.network_identity) {
      localFormData.value.network_identity = {}
    }
    localFormData.value.network_identity.network_name = val
  }
})
const networkSecret = computed({
  get: () => localFormData.value.network_identity?.network_secret ?? '',
  set: (val) => {
    if (!localFormData.value.network_identity) {
      localFormData.value.network_identity = {}
    }
    localFormData.value.network_identity.network_secret = val
  }
})
const vpnWireguardListen = computed({
  get: () => localFormData.value.vpn_portal_config?.wireguard_listen ?? '',
  set: (val) => {
    if (!localFormData.value.vpn_portal_config) {
      localFormData.value.vpn_portal_config = { client_cidr: '', wireguard_listen: '' }
    }
    localFormData.value.vpn_portal_config.wireguard_listen = val
  }
})

/** 显式空监听列表表示不监听；关闭开关后恢复内核默认监听。 */
const noListener = computed({
  get: () =>
    Array.isArray(localFormData.value.listeners) && localFormData.value.listeners.length === 0,
  set: (value: boolean) => {
    localFormData.value.listeners = value ? [] : undefined
  }
})

/** 旧门户地址池只在用户编辑时写回，避免初始化污染新版门户结构。 */
const vpnClientCidr = computed({
  get: () => localFormData.value.vpn_portal_config?.client_cidr ?? '',
  set: (value: string) => {
    localFormData.value.vpn_portal_config ??= {}
    localFormData.value.vpn_portal_config.client_cidr = value || undefined
  }
})

/** 保存校验失败后草稿继续显示，空日志对象被清理时仍能重新编辑。 */
const consoleLogLevel = computed({
  get: () => localFormData.value.console_logger?.level ?? '',
  set: (value: string) => {
    localFormData.value.console_logger ??= {}
    localFormData.value.console_logger.level = value || undefined
  }
})

/** 新旧日志大小字段共用编辑值，避免修改 size 后仍被已有 size_mb 覆盖。 */
const fileLogSize = computed({
  get: () => localFormData.value.file_logger?.size_mb ?? localFormData.value.file_logger?.size,
  set: (value: number | undefined) => {
    localFormData.value.file_logger ??= {}
    if (localFormData.value.file_logger.size_mb !== undefined) {
      localFormData.value.file_logger.size_mb = value
      delete localFormData.value.file_logger.size
    } else {
      localFormData.value.file_logger.size = value
    }
  }
})

const formRef = ref<FormInstance>()
const rules = ref<FormRules>({
  hostname: [
    { required: true, trigger: ['blur', 'change'], message: '请输入主机名' },
    {
      pattern: /^[^一-龥]+$/,
      trigger: ['blur', 'change'],
      message: '允许：字母 数字 _ -'
    }
  ],
  instance_name: [{ required: true, trigger: ['blur', 'change'], message: '请输入实例名' }],
  'network_identity.network_name': [
    {
      pattern: /^[^一-龥]+$/,
      trigger: ['blur', 'change'],
      message: '允许：字母 数字 _ -'
    }
  ],
  'network_identity.network_secret': [
    {
      pattern: /^[^一-龥]+$/,
      trigger: ['blur', 'change'],
      message: '允许：字母 数字 符号'
    }
  ]
  // 'file_logger.file': [
  //   { required: true, trigger: ['blur', 'change'], message: '请输入日志文件名' },
  //   {
  //     pattern: /^[^一-龥]+$/,
  //     trigger: ['blur', 'change'],
  //     message: '允许：字母 数字 _ -'
  //   }
  // ]
})
const peersOptions = ref([
  {
    name: '官方服务器',
    address: 'tcp://public.easytier.top:11010',
    version: 'latest'
  }
])
const listenersOptions = reactive([
  {
    label: 'tcp://0.0.0.0:11010',
    value: 'tcp://0.0.0.0:11010'
  },
  {
    label: 'udp://0.0.0.0:11010',
    value: 'udp://0.0.0.0:11010'
  },
  {
    label: 'wg://0.0.0.0:11011',
    value: 'wg://0.0.0.0:11011'
  },
  {
    value: 'ws://0.0.0.0:11011',
    label: 'ws://0.0.0.0:11011'
  },
  {
    value: 'wss://0.0.0.0:11012',
    label: 'wss://0.0.0.0:11012'
  },
  {
    value: 'faketcp://0.0.0.0:11013',
    label: 'faketcp://0.0.0.0:11013'
  },
  {
    value: 'quic://0.0.0.0:11014',
    label: 'quic://0.0.0.0:11014'
  },
  {
    value: 'tcp://[::]:11010',
    label: 'tcp://[::]:11010'
  },
  {
    value: 'udp://[::]:11010',
    label: 'udp://[::]:11010'
  },
  {
    value: 'wg://[::]:11011',
    label: 'wg://[::]:11011'
  },
  {
    value: 'ws://[::]:11011/',
    label: 'ws://[::]:11011/'
  },
  {
    value: 'wss://[::]:11012/',
    label: 'wss://[::]:11012/'
  }
])
const mappedListenersOptions = reactive([
  {
    label: 'tcp://123.123.123.123:11223',
    value: 'tcp://123.123.123.123:11223'
  }
])
const proxy_network_cidrOptions = reactive([
  {
    label: '192.168.0.0/24',
    value: '192.168.0.0/24'
  },
  {
    label: '192.168.1.0/24',
    value: '192.168.1.0/24'
  },
  {
    value: '192.168.2.0/24',
    label: '192.168.2.0/24'
  },
  {
    value: '192.168.5.0/24',
    label: '192.168.5.0/24'
  },
  {
    value: '192.168.6.0/24',
    label: '192.168.6.0/24'
  },
  {
    label: '192.168.31.0/24',
    value: '192.168.31.0/24'
  }
])
const manualRoutes = reactive([
  {
    label: '10.0.0.0/8',
    value: '10.0.0.0/8'
  },
  {
    label: '192.168.0.0/16',
    value: '192.168.0.0/16'
  }
])
const exit_nodesOptions = reactive([
  {
    label: '10.144.144.1',
    value: '10.144.144.1'
  }
])
const file_logger_levelOptions = reactive([
  {
    label: '信息',
    value: 'info'
  },
  {
    label: '警告',
    value: 'warn'
  },
  {
    label: '错误',
    value: 'error'
  },
  {
    value: 'debug',
    label: '调试'
  },
  {
    value: 'off',
    label: '关闭'
  }
])
const flags_default_protocolOptions = reactive([
  {
    label: 'udp',
    value: 'udp'
  },
  {
    label: 'tcp',
    value: 'tcp'
  },
  {
    label: 'ws',
    value: 'ws'
  },
  {
    label: 'wss',
    value: 'wss'
  },
  {
    label: 'faketcp',
    value: 'faketcp'
  },
  {
    label: 'http',
    value: 'http'
  },
  {
    label: 'https',
    value: 'https'
  },
  {
    label: 'quic',
    value: 'quic'
  },
  {
    label: 'txt',
    value: 'txt'
  },
  {
    label: 'srv',
    value: 'srv'
  },
  {
    label: 'wg',
    value: 'wg'
  }
])
const compressionAlgorithmOptions = reactive([
  {
    label: 'none',
    value: 1
  },
  {
    label: 'zstd',
    value: 2
  },
  {
    label: 'lzo（需内核支持）',
    value: 3
  }
])
// STUN 服务器选项
const stunServersOptions = ref<string[]>([])
const stunServersV6Options = reactive(['stun.nextcloud.com:443'])
// 用于显示的 STUN 服务器列表（限制20个）
const displayStunServers = ref<string[]>([])

// 过滤 STUN 服务器
const filterStunServers = (query: string) => {
  if (query) {
    const filtered = stunServersOptions.value.filter((item) =>
      item.toLowerCase().includes(query.toLowerCase())
    )
    displayStunServers.value = filtered.slice(0, 20)
  } else {
    displayStunServers.value = stunServersOptions.value.slice(0, 20)
  }
}

// 监听原始列表变化，同步更新显示列表
watch(stunServersOptions, (newList) => {
  displayStunServers.value = newList.slice(0, 20)
})

// RPC 白名单选项
const rpcWhitelistOptions = reactive(['127.0.0.1', '127.0.0.0/8', '0.0.0.0/0'])
// 加密算法选项
const encryptionAlgorithmOptions = reactive([
  {
    label: 'AES-GCM (默认)',
    value: 'aes-gcm'
  },
  {
    label: 'AES-256-GCM',
    value: 'aes-256-gcm'
  },
  {
    label: 'XOR (最快)',
    value: 'xor'
  },
  {
    label: 'ChaCha20',
    value: 'chacha20'
  }
])
const getStunServers = async () => {
  const data = await easyTierStore.getStunServers()
  if (data && data.length > 0) {
    stunServersOptions.value = data
  }
}

// 刷新 STUN 服务器列表
const stunRefreshing = ref(false)
const handleRefreshStunServers = async () => {
  stunRefreshing.value = true
  try {
    const data = await easyTierStore.refreshStunServers()
    if (data && data.length > 0) {
      stunServersOptions.value = data
    }
  } finally {
    stunRefreshing.value = false
  }
}

// 生成机器ID（UUID v4 格式）
const generateMachineId = () => {
  const uuid = crypto.randomUUID()
  localFormData.value.machine_id = uuid
}

/** 布尔开关兼容已有 CIDR 值，打开表单时不覆盖用户指定的地址段。 */
const dhcpEnabled = computed({
  get: () => !!localFormData.value.dhcp,
  set: (enabled: boolean) => {
    localFormData.value.dhcp = enabled ? localFormData.value.dhcp || true : false
  }
})

const ipv4Disabled = computed(() => !!localFormData.value.dhcp)

// 注释：consoleLoggerVisible 未使用，保留以备将来使用
// const consoleLoggerVisible = computed(() => {
//   return localFormData.value.console_logger
// })

const peers = ref<string[]>([])
const proxyNetwork = ref<string[]>([])

watch(
  () => localFormData.value.hostname,
  (value) => {
    if (value) {
      localFormData.value.instance_name = value
    }
  }
)

watch(
  () => localFormData.value.dhcp,
  (value) => {
    if (value) {
      localFormData.value.ipv4 = undefined
    }
  }
)
watch(
  () => localFormData.value.socks5_proxy,
  (value) => {
    if (value === '') {
      localFormData.value.socks5_proxy = undefined
    }
  }
)
watch(
  () => localFormData.value.external_node,
  (value) => {
    if (value === '') {
      localFormData.value.external_node = undefined
    }
  }
)
watch(
  () => localFormData.value.secure_mode?.local_private_key,
  (value) => {
    if (value === '') {
      localFormData.value.secure_mode.local_private_key = undefined
    }
  }
)
watch(
  () => localFormData.value.secure_mode?.local_public_key,
  (value) => {
    if (value === '') {
      localFormData.value.secure_mode.local_public_key = undefined
    }
  }
)
watch(
  () => localFormData.value.credential,
  (value) => {
    if (value === '') {
      localFormData.value.credential = undefined
    }
  }
)
watch(
  () => localFormData.value.credential_file,
  (value) => {
    if (value === '') {
      localFormData.value.credential_file = undefined
    }
  }
)
watch(
  () => localFormData.value.stun_servers,
  (value) => {
    if (value === '') {
      localFormData.value.stun_servers = undefined
    }
  }
)
watch(
  () => localFormData.value.stun_servers_v6,
  (value) => {
    if (value === '') {
      localFormData.value.stun_servers_v6 = undefined
    }
  }
)
watch(
  () => {
    const ni = localFormData.value.network_identity ?? {}
    return [ni?.network_name, ni?.network_secret] as const
  },
  ([name, secret]) => {
    const ni = localFormData.value.network_identity
    if (!ni) return

    // 两个都为空就整体置空
    if (!ni.network_name && !ni.network_secret) {
      localFormData.value.network_identity = undefined
      return
    }

    // 统一把空字符串转成 undefined
    if (name === '') localFormData.value.network_identity.network_name = undefined
    if (secret === '') localFormData.value.network_identity.network_secret = undefined
  }
)

watch(
  () => localFormData.value.machine_id,
  (value) => {
    if (!value || value === '') {
      localFormData.value.machine_id = undefined
    }
  }
)
watch(
  () => localFormData.value.tcp_whitelist,
  (value) => {
    if (!value || value === '') {
      localFormData.value.tcp_whitelist = undefined
    }
  }
)
watch(
  () => localFormData.value.udp_whitelist,
  (value) => {
    if (!value || value === '') {
      localFormData.value.udp_whitelist = undefined
    }
  }
)
watch(
  () => localFormData.value.ipv6,
  (value) => {
    if (value === '') {
      localFormData.value.ipv6 = undefined
    }
  }
)
watch(
  () => localFormData.value.rpc_portal_whitelist,
  (value) => {
    if (Array.isArray(value) && value.length === 0) {
      localFormData.value.rpc_portal_whitelist = undefined
    }
  }
)
watch(
  () => localFormData.value.flags.dev_name,
  (value) => {
    if (value === '') {
      localFormData.value.flags.dev_name = undefined
    }
  }
)
watch(
  () => localFormData.value.flags.relay_network_whitelist,
  (value) => {
    if (value === '') {
      localFormData.value.flags.relay_network_whitelist = undefined
    }
  }
)
watch(
  () => localFormData.value.flags.socks5,
  (value) => {
    if (value === '') {
      localFormData.value.flags.socks5 = undefined
    }
  }
)
watch(
  () => localFormData.value.flags.tld_dns_zone,
  (value) => {
    if (value === '') {
      localFormData.value.flags.tld_dns_zone = undefined
    }
  }
)
watch(
  () => localFormData.value.flags.ipv6_listener,
  (value) => {
    if (value === '') {
      localFormData.value.flags.ipv6_listener = undefined
    }
  }
)
watch(
  () => localFormData.value.ipv6_public_addr_prefix,
  (value) => {
    if (value === '') {
      localFormData.value.ipv6_public_addr_prefix = undefined
    }
  }
)
watch(
  () => localFormData.value.routes,
  (value) => {
    if (!value || value === '') {
      localFormData.value.routes = undefined
    }
  }
)
watch(
  () => localFormData.value.config_exit_nodes_route,
  (value) => {
    if (value) {
      ElMessageBox.alert(
        '该功能不稳定，可能会导致断网，谨慎使用！如果要使用该功能，必须要修改日志级别为 信息（info），否则会断网，如果断网请立马关闭该功能！如果还是断网则关闭WIFI或拔网线重连。',
        '警告',
        {
          confirmButtonText: '确定',
          type: 'warning'
        }
      )
    }
  }
)
onMounted(async () => {
  if (
    localFormData.value.peer &&
    localFormData.value.peer.length > 0 &&
    localFormData.value.peer[0].uri
  ) {
    peers.value = localFormData.value.peer.map((p) => p.uri)
  }
  if (
    localFormData.value.proxy_network &&
    localFormData.value.proxy_network.length > 0 &&
    localFormData.value.proxy_network[0].cidr
  ) {
    proxyNetwork.value = localFormData.value.proxy_network.map((p) => p.cidr)
  }
  if (!localFormData.value.hostname) {
    localFormData.value.hostname = await getHostname()
  }
  if (!localFormData.value.file_logger.file) {
    localFormData.value.file_logger.file = 'easytier'
  }
  // await getPublicPeers()
  await getStunServers()
})

/** 调整节点列表时保留既有节点的公钥等扩展字段。 */
const peerChange = (value: string[]) => {
  localFormData.value.peer = value.map(
    (v) => localFormData.value.peer?.find((p) => p.uri === v) ?? { uri: v }
  )
}

const compressChange = (value: string) => {
  if (value === 'none') {
    localFormData.value.flags.data_compress_algo = undefined
  }
}
/** 调整子网列表时保留映射地址和访问规则。 */
const proxyNetworkChange = (value: string[]) => {
  localFormData.value.proxy_network = value.map(
    (v) => localFormData.value.proxy_network?.find((p) => p.cidr === v) ?? { cidr: v }
  )
}

const addPortForward = () => {
  if (!localFormData.value.port_forward) {
    localFormData.value.port_forward = []
  }
  localFormData.value.port_forward.push({
    proto: 'tcp',
    bind_addr: '0.0.0.0:12345',
    dst_addr: '10.126.126.1:23456'
  })
}

const removePortForward = (index: number) => {
  localFormData.value.port_forward.splice(index, 1)
}

// ===== ACL 访问控制 =====
const ensureAcl = (): AclV1 => {
  if (!localFormData.value.acl) {
    localFormData.value.acl = { acl_v1: {} }
  }
  if (!localFormData.value.acl.acl_v1) {
    localFormData.value.acl.acl_v1 = {}
  }
  return localFormData.value.acl.acl_v1
}

const aclMembers = computed<string[]>({
  get: () => localFormData.value.acl?.acl_v1?.group?.members ?? [],
  set: (val) => {
    const v1 = ensureAcl()
    if (!v1.group) v1.group = {}
    if (val && val.length > 0) {
      v1.group.members = val
    } else {
      delete v1.group.members
    }
  }
})

const aclDeclares = computed<AclGroupDeclare[]>(
  () => localFormData.value.acl?.acl_v1?.group?.declares ?? []
)

const addAclDeclare = () => {
  const v1 = ensureAcl()
  if (!v1.group) v1.group = {}
  if (!v1.group.declares) v1.group.declares = []
  v1.group.declares.push({ group_name: '', group_secret: '' })
}

const removeAclDeclare = (index: number) => {
  localFormData.value.acl?.acl_v1?.group?.declares?.splice(index, 1)
}

const aclChains = computed<AclChain[]>(() => localFormData.value.acl?.acl_v1?.chains ?? [])

const addAclChain = () => {
  const v1 = ensureAcl()
  if (!v1.chains) v1.chains = []
  v1.chains.push({
    name: '',
    chain_type: 1,
    default_action: 2,
    enabled: true,
    description: '',
    rules: []
  })
}

const removeAclChain = (index: number) => {
  localFormData.value.acl?.acl_v1?.chains?.splice(index, 1)
}

const addAclRule = (chain: AclChain) => {
  if (!chain.rules) chain.rules = []
  chain.rules.push({
    name: '',
    priority: 1000,
    action: 1,
    protocol: 5,
    enabled: true
  })
}

const removeAclRule = (chain: AclChain, index: number) => {
  chain.rules?.splice(index, 1)
}

const aclProtocolLabel = (protocol?: number) => {
  switch (protocol) {
    case 1:
      return 'TCP'
    case 2:
      return 'UDP'
    case 3:
      return 'ICMP'
    case 4:
      return 'ICMPv6'
    case 5:
      return t('easytier.aclProtocolAny')
    default:
      return t('easytier.aclUnspecified')
  }
}

// 规则编辑对话框：数组字段在表单里用逗号分隔字符串编辑
const aclRuleDialogVisible = ref(false)
const aclRuleEditIndex = ref(-1) // -1 表示新增
const aclRuleChain = ref<AclChain | null>(null)
const aclRuleForm = ref<any>({})

const openAclRuleDialog = (chain: AclChain, index: number) => {
  aclRuleChain.value = chain
  aclRuleEditIndex.value = index
  const rule: AclRule = (index >= 0 ? chain.rules?.[index] : undefined) ?? ({} as AclRule)
  aclRuleForm.value = {
    name: rule.name ?? '',
    description: rule.description ?? '',
    priority: rule.priority ?? 1000,
    action: rule.action ?? 1,
    protocol: rule.protocol ?? 5,
    portsStr: (rule.ports ?? []).join(', '),
    sourcePortsStr: (rule.source_ports ?? []).join(', '),
    sourceGroupsStr: (rule.source_groups ?? []).join(', '),
    destGroupsStr: (rule.destination_groups ?? []).join(', '),
    sourceIpsStr: (rule.source_ips ?? []).join(', '),
    destIpsStr: (rule.destination_ips ?? []).join(', '),
    rate_limit: rule.rate_limit ?? 0,
    burst_limit: rule.burst_limit ?? 0,
    stateful: rule.stateful ?? false,
    enabled: rule.enabled ?? true
  }
  aclRuleDialogVisible.value = true
}

const splitList = (value: string): string[] | undefined => {
  const list = (value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  return list.length > 0 ? list : undefined
}

const saveAclRule = () => {
  const chain = aclRuleChain.value
  if (!chain) return
  if (!chain.rules) chain.rules = []
  const form = aclRuleForm.value
  const rule: AclRule = {
    name: form.name,
    priority: form.priority,
    action: form.action,
    protocol: form.protocol,
    enabled: form.enabled,
    rate_limit: form.rate_limit,
    burst_limit: form.burst_limit,
    stateful: form.stateful
  }
  if (form.description) rule.description = form.description
  const ports = splitList(form.portsStr)
  if (ports) rule.ports = ports
  const sourcePorts = splitList(form.sourcePortsStr)
  if (sourcePorts) rule.source_ports = sourcePorts
  const sourceGroups = splitList(form.sourceGroupsStr)
  if (sourceGroups) rule.source_groups = sourceGroups
  const destGroups = splitList(form.destGroupsStr)
  if (destGroups) rule.destination_groups = destGroups
  const sourceIps = splitList(form.sourceIpsStr)
  if (sourceIps) rule.source_ips = sourceIps
  const destIps = splitList(form.destIpsStr)
  if (destIps) rule.destination_ips = destIps

  if (aclRuleEditIndex.value >= 0) {
    chain.rules[aclRuleEditIndex.value] = rule
  } else {
    chain.rules.push(rule)
  }
  aclRuleDialogVisible.value = false
}

const validateForm = () => {
  return formRef.value?.validate()
}

defineExpose({
  validateForm
})
</script>

<style scoped>
.form {
  height: calc(100vh - 250px);
  padding: 10px;
  overflow: hidden auto;
}

/* 修复三列布局换行和对齐问题 */
.action-row {
  display: flex;
  flex-wrap: wrap;
}

.action-row > .el-col {
  flex: 1 1 0;
  min-width: 0;
}

.action-row .el-form-item {
  margin-right: 8px;
}

.stun-select-wrapper {
  display: flex;
  width: 100%;
  gap: 8px;
}

.stun-select-wrapper .stun-select {
  flex: 1;
}

.label-info-icon {
  margin-left: 4px;
  font-size: 14px;
  color: var(--el-text-color-secondary);
  vertical-align: middle;
  cursor: pointer;
}

.label-info-icon:hover {
  color: var(--el-color-primary);
}

/* 带 tooltip 的长 label 按内容宽度显示，避免被全局 label-width 挤断行 */
.relay-all-peer-rpc-item :deep(.el-form-item__label) {
  white-space: nowrap;
}
</style>
