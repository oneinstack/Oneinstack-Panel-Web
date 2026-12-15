import http from "@/api";

export interface InstallAdvice {
  version: string
  recommended: string
  versions: string[]
  reasonMetric?: string
  reasonThreshold?: number
  channelVersion?: string
  reason: string
  sampledAt: string
  cores: number
  availableMiB: number
  installFreeMiB: number
  buildPeakMiB?: number
  preferredBuildDiskMiB?: number
  buildFreeMiB: number
  dataFreeMiB?: number
  remainingMiB?: number
  fields: Array<{ key: string; unit: string; suggested: number; effective?: number; min: number; max: number }> | null
  warning?: string
  block?: string
}

export const softwareApi = {
	/** 通过现有持久任务重新发现并修复外部组件元数据。 */
	refreshSoftwareDiscovery: (repairWebsites = false, configureLogRotation = false) => http.post('/soft/services/refresh', configureLogRotation
		? { configureLogRotation: true, confirm: 'CONFIGURE LOG ROTATION' }
		: repairWebsites ? { repairWebsites: true, confirm: 'REPAIR WEB RUNTIME' } : {}),
  getSoftwarePhpRuntimes: () => http.get('/soft/php-runtimes'),
  getInstallAdvice: (request: { key: string; version: string; installDir: string; dataDir: string; values: Record<string,string> }) =>
    http.post<{ data: InstallAdvice }>("/soft/install/advice", request, { silentError: true }),
  /** 获取软件列表 */
  getSoftList: (obj: any) => {
    return http.post("/soft/list", obj);
  },
  /** 获取软件分类列表 */
  getSoftCategories: (obj?: { installed?: boolean; isUpdate?: boolean }) => {
    return http.get("/soft/categories", obj);
  },
  /** 创建系统变更操作预览票据 */
  previewOperation: (obj: { operation: string; payload: unknown }) => {
    if (obj.operation === "software.install" || obj.operation === "software.web_switch") {
      return http.post("/operations/preview", obj, { timeout: 180000 });
    }
    return http.post("/operations/preview", obj);
  },
  /** 执行已确认的系统变更操作 */
  executeOperation: (previewId: string) => {
    return http.post(`/operations/${encodeURIComponent(previewId)}/execute`, {
      confirm: true,
    });
  },
  /** 获取 Center 软件商城目录同步状态 */
  getSoftwareCatalogStatus: () => {
    return http.get("/soft/catalog/status");
  },
  /** 立即从 Center 同步软件商城目录 */
  syncSoftwareCatalog: () => {
    return http.post("/soft/catalog/sync");
  },
  /** 安装软件 */
  installSoft: (obj: any) => {
    return http.post("/soft/install", obj);
  },
  /** 卸载软件 */
  removeSoft: (obj: { name: string; version: string }) => {
    return http.post("/soft/remove", obj);
  },
  /** 获取受管组件的 systemd 运行状态 */
  getComponentServices: () => {
    return http.get("/soft/services");
  },
  /** 创建组件服务启动、停止、重启或重载任务 */
  runComponentServiceAction: (
    component: string,
    obj: { action: "start" | "stop" | "restart" | "reload"; version?: string },
  ) => {
    return http.post(`/soft/services/${component}/actions`, obj);
  },
  /** 读取组件的结构化受管配置 */
  getComponentServiceConfiguration: (component: string, version?: string) => {
    return http.get(`/soft/services/${component}/config`, version ? { version } : undefined);
  },
  /** 直接读取受管 ClamAV 服务日志，区别于历史软件任务日志 */
  getComponentServiceLog: (component: string, source: 'clamd' | 'freshclam') => {
    return http.get(`/soft/services/${component}/logs`, { source });
  },
  /** 二次验证后读取当前组件的托管安装凭据 */
  revealComponentServiceCredentials: (
    component: string,
    obj: { panelPassword: string },
  ) => {
    return http.post(
      `/soft/services/${encodeURIComponent(component)}/credentials/reveal`,
      obj,
      { ignoreUnauthorizedLogout: true, silentError: true },
    );
  },
  /** 获取组件配置发布历史 */
  getComponentServiceConfigurationHistory: (
    component: string,
    obj?: { page?: number; pageSize?: number; version?: string },
  ) => {
    return http.get(`/soft/services/${component}/config/history`, obj);
  },
  /** 获取安装日志 */
  getInstallLog: (obj: any) => {
    return http.get("/soft/getlog", obj);
  },
  /** 获取安装任务列表 */
  getSoftwareTasks: (obj?: any) => {
    return http.get("/soft/tasks", obj);
  },
  /** 获取安装任务统计 */
  getSoftwareTaskStats: (obj?: any) => {
    return http.get("/soft/tasks/stats", obj);
  },
  /** 下载软件任务日志 */
  downloadSoftwareTaskLog: (taskId: string) => {
    return http.download(
      `/soft/tasks/${encodeURIComponent(taskId)}/log/download`,
      {
        filename: `oneinstack-software-${taskId}.log`,
        headers: { Accept: "text/plain" },
      },
    );
  },
  /** 获取安装任务快照 */
  getSoftwareTask: (taskId: string) => {
    return http.get(`/soft/tasks/${taskId}`);
  },
  /** 增量读取安装日志 */
  getSoftwareTaskLog: (taskId: string, obj?: any) => {
    return http.get(`/soft/tasks/${taskId}/log`, obj);
  },
  /** 取消安装任务 */
  cancelSoftwareTask: (taskId: string) => {
    return http.post(`/soft/tasks/${taskId}/cancel`, {});
  },
  /** 获取软件运行状态 */
  getSoftRunState: (obj: any) => {
    return http.post("/soft/exploration", obj);
  },
};
