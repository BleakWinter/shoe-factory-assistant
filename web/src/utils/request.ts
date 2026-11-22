import axios, { AxiosError } from "axios";
import type { ApiResponse } from "../types/order";

const request = axios.create({
  // Vite 会把 /api 代理到本地 dev 后端 http://localhost:8081。
  baseURL: "/api",
  // Excel 转 PDF 可能比较慢，超时时间故意放宽。
  timeout: 180_000,
});

request.interceptors.response.use(
  (response) => {
    const body = response.data as ApiResponse<unknown> | unknown;
    if (body && typeof body === "object" && "success" in body) {
      const apiBody = body as ApiResponse<unknown>;
      if (!apiBody.success) {
        return Promise.reject(new Error(apiBody.message || "请求失败"));
      }
      // 后端统一包一层 ApiResponse，这里拆掉外壳，让页面直接拿 data。
      response.data = apiBody.data;
    }
    return response;
  },
  async (error: AxiosError<{ message?: string } | Blob>) => {
    let errorMessage =
      !(error.response?.data instanceof Blob) && error.response?.data?.message || error.message || "网络请求失败";
    if (error.response?.data instanceof Blob) {
      try {
        const body = JSON.parse(await error.response.data.text()) as { message?: string };
        errorMessage = body.message || errorMessage;
      } catch { /* 非 JSON 错误保留网络错误信息。 */ }
    }
    return Promise.reject(new Error(errorMessage));
  },
);

export default request;
