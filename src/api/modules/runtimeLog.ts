import http from "@/api";

export const runtimeLogApi = {
  getRuntimeJournal: (limit = 200, signal?: AbortSignal) => {
    return http.get("/log/runtime/journal", { limit }, { signal });
  },
  /** 按游标查询面板运行日志 */
  getRuntimeLogs: (obj?: any, signal?: AbortSignal) => {
    return http.get("/log/runtime", obj, { signal });
  },
  /** 获取运行日志统计和来源 */
  getRuntimeLogStats: (signal?: AbortSignal) => {
    return http.get("/log/runtime/stats", undefined, { signal });
  },
};
